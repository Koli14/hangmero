import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import { parseXml, parseMusicXML, unroll, timeline, excerptSequence, scoreText, measureRange, syllable } from '../score.js'

// ---------- segédek: MusicXML összerakása ----------

const note = (step, oct, dur, extra = '', voice = 1) => {
  const alter = step[1] === '#' ? 1 : step[1] === 'b' ? -1 : 0
  return `<note><pitch><step>${step[0]}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${oct}</octave></pitch>` +
    `<duration>${dur}</duration>${extra}<voice>${voice}</voice></note>`
}
const rest = (dur) => `<note><rest/><duration>${dur}</duration><voice>1</voice></note>`
const lyric = (text, syl = 'single') => `<lyric number="1"><syllabic>${syl}</syllabic><text>${text}</text></lyric>`
const tieStart = '<tie type="start"/>'
const tieStop = '<tie type="stop"/>'
const tempo = (bpm) => `<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type><sound tempo="${bpm}"/></direction>`
const fwd = '<barline location="left"><repeat direction="forward"/></barline>'
const bwd = (times) => `<barline location="right"><repeat direction="backward"${times ? ` times="${times}"` : ''}/></barline>`
const ending = (nums, type, loc) => `<barline location="${loc}"><ending number="${nums}" type="${type}"/></barline>`

function score(measures, { divisions = 1, attrs = '', parts = '' } = {}) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <work><work-title>Teszt &amp; dal</work-title></work>
  <identification><creator type="composer">Szerző</creator></identification>
  <part-list><score-part id="P1"><part-name>Ének</part-name></score-part>${parts ? '<score-part id="P2"><part-name>Zongora</part-name></score-part>' : ''}</part-list>
  <part id="P1">${measures
    .map((m, i) => `<measure number="${i + 1}">${i === 0 ? `<attributes><divisions>${divisions}</divisions><time><beats>4</beats><beat-type>4</beat-type></time>${attrs}</attributes>` : ''}${m}</measure>`)
    .join('\n')}</part>${parts}
</score-partwise>`
}

// ---------- XML ----------

test('parseXml: entitások, CDATA, megjegyzés, önzáró elem, attribútumok', () => {
  const el = parseXml(`<?xml version="1.0"?><!DOCTYPE x [ <!ENTITY a "b"> ]><!-- fej -->
    <a x="1" y='k&apos;t'><b>&lt;Cisz&gt; &amp; &#233;&#x151;</b><c/><!-- <d> --><e><![CDATA[<nyers>]]></e></a>`)
  assert.equal(el.name, 'a')
  assert.deepEqual(el.attrs, { x: '1', y: "k't" })
  assert.deepEqual(el.children.map((c) => c.name), ['b', 'c', 'e'])
  assert.equal(el.children[0].text, '<Cisz> & éő')
  assert.equal(el.children[2].text, '<nyers>')
  assert.throws(() => parseXml('<a><b></a>'), /váratlan/)
  assert.throws(() => parseXml('<a>'), /lezáratlan/)
})

// ---------- MusicXML ----------

test('parseMusicXML: hangmagasság, módosítójel, átkötés, akkord felső hangja, második szólam kihagyva', () => {
  const s = score([
    note('A', 2, 2, lyric('Al', 'begin')) + note('C#', 3, 1, lyric('szik', 'end')) + note('Bb', 2, 1, '<chord/>') + note('E', 3, 5, tieStart) +
      '<backup><duration>8</duration></backup>' + note('C', 2, 8, '', 2),
    note('E', 3, 2, tieStop) + rest(2) + note('B', 3, 4) + note('G', 3, 4, '<chord/>'),
  ], { divisions: 2 })
  const sc = parseMusicXML(s)
  assert.equal(sc.title, 'Teszt & dal')
  assert.equal(sc.composer, 'Szerző')
  assert.equal(sc.measures.length, 2)
  const [m1, m2] = sc.measures
  // a 2. szólam (C2) nem kerül bele; a C#3 + Bb2 akkordból a felső (C#3) marad
  assert.deepEqual(m1.notes.map((n) => n.m), [45, 49, 52])
  assert.deepEqual(m1.notes.map((n) => n.pos), [0, 1, 1.5])
  assert.equal(m1.len, 4)
  assert.equal(m1.notes[0].lyric, 'Al')
  assert.equal(syllable(m1.notes[0]), 'Al-')
  assert.equal(syllable(m1.notes[1]), 'szik')
  // a H3 + G3 akkordból is a felső hang marad
  assert.deepEqual(m2.notes.map((n) => [n.m, n.pos]), [[52, 0], [59, 2]])
  assert.equal(m2.len, 4)
  assert.equal(sc.bpm, 120) // nincs tempójelzés
})

test('parseMusicXML: tempó, transzponálás, szólamválasztás', () => {
  const p2 = '<part id="P2"><measure number="1"><attributes><divisions>1</divisions></attributes>' + note('C', 4, 4) + '</measure></part>'
  const s = score([tempo(90) + note('A', 3, 4)], { attrs: '<transpose><chromatic>0</chromatic><octave-change>-1</octave-change></transpose>', parts: p2 })
  const sc = parseMusicXML(s)
  assert.equal(sc.bpm, 90)
  assert.deepEqual(sc.parts.map((p) => p.name), ['Ének', 'Zongora'])
  assert.equal(sc.part, 'P1')
  assert.equal(sc.measures[0].notes[0].m, 45) // A3 írott, egy oktávval mélyebben szól
  assert.equal(parseMusicXML(s, 'P2').measures[0].notes[0].m, 60)
  assert.throws(() => parseMusicXML('<score-timewise/>'), /timewise/)
  assert.throws(() => parseMusicXML('<html/>'), /MusicXML/)
})

test('unroll: ismétlés voltákkal, ismétlés a kezdetről, háromszori ismétlés', () => {
  const M = (o = {}) => ({ forward: false, backward: 0, ending: null, endingStop: false, ...o })
  // 1 |: 2 3 |1. 4 :|2. 5 | 6
  assert.deepEqual(unroll([M(), M({ forward: true }), M(), M({ ending: [1], endingStop: true, backward: 2 }), M({ ending: [2], endingStop: true }), M()]),
    [0, 1, 2, 3, 1, 2, 4, 5])
  // 1 2 :| 3 4 :|  (a második ismétlés a 3. ütemtől indul)
  assert.deepEqual(unroll([M(), M({ backward: 2 }), M(), M({ backward: 2 })]), [0, 1, 0, 1, 2, 3, 2, 3])
  // |: 1 :| x3
  assert.deepEqual(unroll([M({ forward: true, backward: 3 }), M()]), [0, 0, 0, 1])
  // 1. 2. volta után jelöletlen ismétlés: a volták utáni ütemtől
  assert.deepEqual(unroll([M({ forward: true }), M({ ending: [1], endingStop: true, backward: 2 }), M({ ending: [2], endingStop: true }), M(), M({ backward: 2 })]),
    [0, 1, 0, 2, 3, 4, 3, 4])
})

test('parseMusicXML: ismétlőjelek és volták a kottából', () => {
  const s = score([
    note('A', 2, 4),
    fwd + note('C', 3, 4),
    ending('1', 'start', 'left') + note('D', 3, 4) + ending('1', 'stop', 'right') + bwd(),
    ending('2', 'start', 'left') + note('E', 3, 4) + ending('2', 'discontinue', 'right'),
  ])
  const sc = parseMusicXML(s)
  assert.deepEqual(sc.order, [0, 1, 2, 1, 3])
  assert.deepEqual(timeline(sc).notes.map((n) => n.m), [45, 48, 50, 48, 52])
})

// ---------- idővonal ----------

test('timeline: másodpercek, átkötés összevonása, ütemvonalak és ütések', () => {
  const s = score([
    tempo(120) + note('A', 2, 1, lyric('a')) + note('A', 2, 1) + note('E', 3, 2, tieStart),
    note('E', 3, 2, tieStop) + rest(2),
  ])
  const tl = timeline(parseMusicXML(s))
  assert.deepEqual(tl.notes.map((n) => [n.m, n.t, n.dur]), [[45, 0, 0.5], [45, 0.5, 0.5], [52, 1, 2]])
  assert.equal(tl.notes[0].lyric, 'a')
  assert.equal(tl.notes[2].measure, 1)
  assert.deepEqual(tl.bars, [{ t: 0, num: 1 }, { t: 2, num: 2 }])
  assert.equal(tl.beats.length, 8)
  assert.deepEqual(tl.beats.filter((b) => b.strong).map((b) => b.t), [0, 2])
  assert.equal(tl.end, 4)
  assert.equal(tl.beatSec, 0.5)
  assert.equal(tl.beatsPerBar, 4)
})

test('timeline: tempóváltás, tempó felülírása arányosan, transzponálás', () => {
  const s = score([tempo(60) + note('A', 2, 4), tempo(120) + note('C', 3, 4), note('D', 3, 2) + tempo(60) + note('E', 3, 2)])
  const sc = parseMusicXML(s)
  const tl = timeline(sc)
  assert.deepEqual(tl.notes.map((n) => [n.t, n.dur]), [[0, 4], [4, 2], [6, 1], [7, 2]])
  const fast = timeline(sc, { bpm: 120, transpose: -2 })
  assert.deepEqual(fast.notes.map((n) => [n.t, n.dur]), [[0, 2], [2, 1], [3, 0.5], [3.5, 1]])
  assert.deepEqual(fast.notes.map((n) => n.m), [43, 46, 48, 50])
  assert.equal(fast.bpm, 120)
  // részlet a 2. ütemtől: az ott érvényes (120-as) tempóval indul
  const part = timeline(sc, { from: 2, to: 3 })
  assert.equal(part.notes[0].t, 0)
  assert.equal(part.notes[0].dur, 2)
  assert.equal(part.bpm, 120)
  assert.equal(part.beatSec, 0.5)
})

test('timeline: részlet ismétléssel, üres részlet', () => {
  const s = score([note('A', 2, 4), fwd + note('C', 3, 4), note('D', 3, 4) + bwd(), note('E', 3, 4)])
  const sc = parseMusicXML(s)
  assert.deepEqual(measureRange(sc), { first: 1, last: 4 })
  // a 2–3. ütem részlete az ismétléssel együtt szól
  assert.deepEqual(timeline(sc, { from: 2, to: 3 }).notes.map((n) => n.measure), [2, 3, 2, 3])
  // az 1–2. ütem: a lejátszás a 3. ütemnél kilép a részletből
  assert.deepEqual(timeline(sc, { from: 1, to: 2 }).notes.map((n) => n.m), [45, 48])
  assert.equal(timeline(sc, { from: 9, to: 12 }).notes.length, 0)
})

test('excerptSequence: az ismétlődő hangok összevonva', () => {
  const ns = [45, 45, 52, 52, 50, 45].map((m) => ({ m }))
  assert.equal(excerptSequence(ns), 'A2 E3 D3 A2')
  assert.equal(excerptSequence([{ m: 47 }, { m: 46 }], 'hu'), 'H2 B2')
  assert.equal(excerptSequence([{ m: 47 }, { m: 46 }], 'en'), 'B2 A#2')
})

// ---------- .mxl ----------

function zip(files) {
  const enc = new TextEncoder()
  const locals = []
  const central = []
  let off = 0
  for (const [name, text, deflate] of files) {
    const nm = enc.encode(name)
    const raw = enc.encode(text)
    const data = deflate ? deflateRawSync(raw) : raw
    const lh = Buffer.alloc(30)
    lh.writeUInt32LE(0x04034b50, 0)
    lh.writeUInt16LE(deflate ? 8 : 0, 8)
    lh.writeUInt32LE(data.length, 18)
    lh.writeUInt32LE(raw.length, 22)
    lh.writeUInt16LE(nm.length, 26)
    const ch = Buffer.alloc(46)
    ch.writeUInt32LE(0x02014b50, 0)
    ch.writeUInt16LE(deflate ? 8 : 0, 10)
    ch.writeUInt32LE(data.length, 20)
    ch.writeUInt32LE(raw.length, 24)
    ch.writeUInt16LE(nm.length, 28)
    ch.writeUInt32LE(off, 42)
    locals.push(lh, nm, data)
    central.push(ch, nm)
    off += 30 + nm.length + data.length
  }
  const cd = Buffer.concat(central)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(files.length, 8)
  eocd.writeUInt16LE(files.length, 10)
  eocd.writeUInt32LE(cd.length, 12)
  eocd.writeUInt32LE(off, 16)
  return new Uint8Array(Buffer.concat([...locals, cd, eocd]))
}

test('scoreText: .mxl (tömörített és tárolt), sima és UTF-16 szöveg', async () => {
  const xml = score([note('A', 2, 4, lyric('Éj'))])
  const container = '<?xml version="1.0"?><container><rootfiles><rootfile full-path="dal/zene.musicxml"/></rootfiles></container>'
  const mxl = zip([['mimetype', 'application/vnd.recordare.musicxml', false], ['META-INF/container.xml', container, true], ['dal/zene.musicxml', xml, true]])
  assert.equal(await scoreText(mxl), xml)
  // container.xml nélkül az első MusicXML-fájl
  assert.equal(await scoreText(zip([['a.xml', xml, false]])), xml)
  assert.equal(await scoreText(new TextEncoder().encode(xml)), xml)
  const u16 = new Uint8Array([0xff, 0xfe, ...new Uint8Array(new Uint16Array([...'<a/>'].map((c) => c.charCodeAt(0))).buffer)])
  assert.equal(await scoreText(u16), '<a/>')
  await assert.rejects(scoreText(new Uint8Array([0x50, 0x4b, 1, 2])), /ZIP/)
})
