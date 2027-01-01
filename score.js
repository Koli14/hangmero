// MusicXML betöltése: saját mini XML-elemző, .mxl kicsomagolás, ismétlések kibontása és
// idővonal (másodpercben) a dallamkövetéshez. DOM-mentes, Node-ból tesztelhető.
// Belül minden hangmagasság MIDI-szám, a ritmus negyedekben, az idő másodpercben.

import { noteName } from './pitch.js'

// ---------- XML ----------

const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }
const decodeEnt = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
    return ENT[e] ?? all
  })

/**
 * Egyszerű XML-elemző: { name, attrs, children, text } fát ad vissza (a gyökérelemet).
 * Kezeli: deklaráció, DOCTYPE, megjegyzés, CDATA, entitások, önzáró elemek. Névtereket nem.
 */
export function parseXml(src) {
  const root = { name: '#doc', attrs: {}, children: [], text: '' }
  const stack = [root]
  let i = 0
  const n = src.length
  const fail = (msg) => {
    throw new Error(`Hibás XML (${msg}, ${i}. karakter)`)
  }
  while (i < n) {
    const lt = src.indexOf('<', i)
    const top = stack[stack.length - 1]
    if (lt === -1 || lt > i) {
      const txt = src.slice(i, lt === -1 ? n : lt)
      if (stack.length > 1) top.text += decodeEnt(txt)
      if (lt === -1) break
      i = lt
    }
    if (src.startsWith('<!--', i)) {
      const e = src.indexOf('-->', i + 4)
      if (e === -1) fail('lezáratlan megjegyzés')
      i = e + 3
    } else if (src.startsWith('<![CDATA[', i)) {
      const e = src.indexOf(']]>', i + 9)
      if (e === -1) fail('lezáratlan CDATA')
      top.text += src.slice(i + 9, e)
      i = e + 3
    } else if (src.startsWith('<?', i)) {
      const e = src.indexOf('?>', i + 2)
      if (e === -1) fail('lezáratlan feldolgozási utasítás')
      i = e + 2
    } else if (src.startsWith('<!', i)) {
      // DOCTYPE, esetleg belső [ ... ] résszel
      let depth = 0
      let j = i + 2
      for (; j < n; j++) {
        if (src[j] === '[') depth++
        else if (src[j] === ']') depth--
        else if (src[j] === '>' && depth <= 0) break
      }
      i = j + 1
    } else if (src[i + 1] === '/') {
      const e = src.indexOf('>', i)
      if (e === -1) fail('lezáratlan záró címke')
      const name = src.slice(i + 2, e).trim()
      if (stack.length < 2 || top.name !== name) fail(`váratlan </${name}>`)
      stack.pop()
      i = e + 1
    } else {
      const m = /^<([^\s/>]+)/.exec(src.slice(i, i + 200))
      if (!m) fail('érvénytelen címke')
      const el = { name: m[1], attrs: {}, children: [], text: '' }
      let j = i + m[0].length
      const attrRe = /\s*([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')|\s*(\/?)>/y
      for (;;) {
        attrRe.lastIndex = j
        const a = attrRe.exec(src)
        if (!a) fail(`hibás attribútum a <${el.name}> elemben`)
        j = attrRe.lastIndex
        if (a[1] === undefined) {
          top.children.push(el)
          if (!a[5]) stack.push(el)
          break
        }
        el.attrs[a[1]] = decodeEnt(a[3] ?? a[4])
      }
      i = j
    }
  }
  if (stack.length > 1) fail(`lezáratlan <${stack[stack.length - 1].name}>`)
  const el = root.children[0]
  if (!el) fail('nincs gyökérelem')
  return el
}

const kid = (el, name) => el?.children.find((c) => c.name === name)
const kids = (el, name) => el?.children.filter((c) => c.name === name) ?? []
const txt = (el, name) => {
  const k = kid(el, name)
  return k ? k.text.trim() : undefined
}
const num = (el, name, def = 0) => {
  const v = Number(txt(el, name))
  return Number.isFinite(v) && txt(el, name) !== undefined ? v : def
}

// ---------- .mxl (tömörített MusicXML) ----------

const u16 = (b, o) => b[o] | (b[o + 1] << 8)
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0

async function inflateRaw(data) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** ZIP-archívum fájljai: Map(név → async () => Uint8Array). */
export function readZip(bytes) {
  let eocd = -1
  for (let o = bytes.length - 22; o >= Math.max(0, bytes.length - 65557); o--) {
    if (u32(bytes, o) === 0x06054b50) {
      eocd = o
      break
    }
  }
  if (eocd < 0) throw new Error('Sérült .mxl fájl (nem ZIP-archívum).')
  const count = u16(bytes, eocd + 10)
  let p = u32(bytes, eocd + 16)
  const files = new Map()
  const dec = new TextDecoder()
  for (let k = 0; k < count; k++) {
    if (u32(bytes, p) !== 0x02014b50) throw new Error('Sérült .mxl fájl (tartalomjegyzék).')
    const method = u16(bytes, p + 10)
    const csize = u32(bytes, p + 20)
    const nlen = u16(bytes, p + 28)
    const xlen = u16(bytes, p + 30)
    const clen = u16(bytes, p + 32)
    const local = u32(bytes, p + 42)
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nlen))
    const start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28)
    const data = bytes.subarray(start, start + csize)
    files.set(name, async () => {
      if (method === 0) return data
      if (method === 8) return inflateRaw(data)
      throw new Error(`Ismeretlen tömörítés az .mxl fájlban (${method}).`)
    })
    p += 46 + nlen + xlen + clen
  }
  return files
}

/** Bájtok → szöveg (UTF-8 vagy BOM szerint UTF-16). */
export function decodeText(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  return new TextDecoder().decode(bytes)
}

/** Betöltött fájl bájtjai (.musicxml, .xml vagy .mxl) → MusicXML szöveg. */
export async function scoreText(bytes) {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return decodeText(bytes)
  const files = readZip(bytes)
  let path
  const container = files.get('META-INF/container.xml')
  if (container) {
    const c = parseXml(decodeText(await container()))
    const rf = kid(kid(c, 'rootfiles'), 'rootfile')
    path = rf?.attrs['full-path']
  }
  if (!path || !files.has(path)) path = [...files.keys()].find((f) => !f.startsWith('META-INF/') && /\.(musicxml|xml)$/i.test(f))
  if (!path) throw new Error('Az .mxl fájlban nincs MusicXML.')
  return decodeText(await files.get(path)())
}

// ---------- MusicXML ----------

const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const UNIT = { whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25, '32nd': 0.125 }

const pitchOf = (p) => (num(p, 'octave') + 1) * 12 + STEP[txt(p, 'step')?.toUpperCase()] + num(p, 'alter')

/**
 * MusicXML (partwise) → kotta.
 * @returns {{ title, composer, parts: {id, name}[], part, bpm, measures, order }}
 *   measures: [{ num, len, beats, beatType, tempos: [{pos, bpm}], notes: [{pos, dur, m, lyric, syl, tieStart, tieStop}] }]
 *     (pos, dur, len negyedekben; m hangzó MIDI-hang; a dallam a szólam első szólamából (voice), akkordnál a felső hang)
 *   order: a lejátszás sorrendje (measures-indexek), az ismétlések és voltaköz kibontva
 */
export function parseMusicXML(src, partId) {
  const doc = parseXml(src)
  if (doc.name === 'score-timewise') throw new Error('Az időrendi (timewise) MusicXML nem támogatott, mentsd partwise formában.')
  if (doc.name !== 'score-partwise') throw new Error('Ez nem MusicXML kotta.')
  const parts = kids(kid(doc, 'part-list'), 'score-part').map((p) => ({
    id: p.attrs.id,
    name: txt(p, 'part-name') || p.attrs.id,
  }))
  const partEls = kids(doc, 'part')
  if (!partEls.length) throw new Error('A kottában nincs szólam.')
  for (const p of partEls) if (!parts.some((x) => x.id === p.attrs.id)) parts.push({ id: p.attrs.id, name: p.attrs.id })
  // alapból az első olyan szólam, amelyben van hang
  const hasNotes = (p) => p.children.some((ms) => kids(ms, 'note').some((nt) => kid(nt, 'pitch')))
  const partEl = partEls.find((p) => p.attrs.id === partId) ?? partEls.find(hasNotes) ?? partEls[0]

  const work = kid(doc, 'work')
  const ident = kid(doc, 'identification')
  const credits = kids(doc, 'credit').flatMap((c) => kids(c, 'credit-words')).map((w) => w.text.trim()).filter(Boolean)
  const title = txt(work, 'work-title') || txt(doc, 'movement-title') || credits[0] || ''
  const creators = kids(ident, 'creator')
  const composer = (creators.find((c) => c.attrs.type === 'composer') ?? creators[0])?.text.trim() || ''

  let divisions = 1
  let beats = 4
  let beatType = 4
  let transpose = 0
  let voice = null
  const measures = []
  let lastNum = 0
  let firstBpm = null

  for (const ms of kids(partEl, 'measure')) {
    const parsed = parseInt(ms.attrs.number, 10)
    const mnum = Number.isFinite(parsed) ? parsed : lastNum + 1
    lastNum = mnum
    const meas = { num: mnum, len: 0, beats, beatType, tempos: [], notes: [], forward: false, backward: 0, ending: null, endingStop: false }
    let pos = 0
    let maxPos = 0
    let prevStart = 0
    const tempoAt = (bpm) => {
      if (!(bpm > 0)) return
      meas.tempos = meas.tempos.filter((t) => Math.abs(t.pos - pos) > 1e-9)
      meas.tempos.push({ pos, bpm })
      firstBpm ??= bpm
    }
    for (const c of ms.children) {
      if (c.name === 'attributes') {
        if (kid(c, 'divisions')) divisions = num(c, 'divisions', 1) || 1
        const time = kid(c, 'time')
        if (time && kid(time, 'beats')) {
          beats = num(time, 'beats', 4) || 4
          beatType = num(time, 'beat-type', 4) || 4
          meas.beats = beats
          meas.beatType = beatType
        }
        const tr = kid(c, 'transpose')
        if (tr) transpose = num(tr, 'chromatic') + 12 * num(tr, 'octave-change')
      } else if (c.name === 'direction' || c.name === 'sound') {
        const snd = c.name === 'sound' ? c : kid(c, 'sound')
        if (snd?.attrs.tempo) tempoAt(Number(snd.attrs.tempo))
        else if (c.name === 'direction') {
          const met = kids(c, 'direction-type').map((d) => kid(d, 'metronome')).find(Boolean)
          const unit = UNIT[txt(met, 'beat-unit')]
          if (met && unit && kid(met, 'per-minute')) {
            const dots = kids(met, 'beat-unit-dot').length
            tempoAt(num(met, 'per-minute') * unit * (2 - 0.5 ** dots))
          }
        }
      } else if (c.name === 'backup') pos -= num(c, 'duration') / divisions
      else if (c.name === 'forward') {
        pos += num(c, 'duration') / divisions
        maxPos = Math.max(maxPos, pos)
      } else if (c.name === 'barline') {
        const rep = kid(c, 'repeat')
        if (rep?.attrs.direction === 'forward') meas.forward = true
        if (rep?.attrs.direction === 'backward') meas.backward = Number(rep.attrs.times) || 2
        const end = kid(c, 'ending')
        if (end) {
          if (end.attrs.type === 'start') meas.ending = String(end.attrs.number || '1').split(/[\s,]+/).map(Number).filter(Boolean)
          else meas.endingStop = true
        }
      } else if (c.name === 'note') {
        if (kid(c, 'grace') || kid(c, 'cue')) continue
        const dur = num(c, 'duration') / divisions
        const isChord = !!kid(c, 'chord')
        const start = isChord ? prevStart : pos
        if (!isChord) {
          prevStart = pos
          pos += dur
          maxPos = Math.max(maxPos, pos)
        }
        const p = kid(c, 'pitch')
        if (!p) continue
        const v = txt(c, 'voice') ?? '1'
        voice ??= v
        if (v !== voice) continue
        const m = pitchOf(p) + transpose
        const ties = kids(c, 'tie').map((t) => t.attrs.type)
        const lyr = kids(c, 'lyric').find((l) => (l.attrs.number ?? '1') === '1') ?? kid(c, 'lyric')
        const note = {
          pos: start,
          dur,
          m,
          lyric: lyr ? kids(lyr, 'text').map((t) => t.text).join('') : '',
          syl: lyr ? txt(lyr, 'syllabic') || 'single' : '',
          tieStart: ties.includes('start'),
          tieStop: ties.includes('stop'),
        }
        const last = meas.notes[meas.notes.length - 1]
        if (isChord && last && Math.abs(last.pos - start) < 1e-9) {
          if (m > last.m) Object.assign(last, { m, tieStart: note.tieStart, tieStop: note.tieStop })
        } else meas.notes.push(note)
      }
    }
    meas.len = Math.max(maxPos, meas.notes.length ? 0 : (beats * 4) / beatType)
    measures.push(meas)
  }
  if (!measures.length) throw new Error('A szólamban nincs ütem.')
  return {
    title,
    composer,
    parts,
    part: partEl.attrs.id,
    bpm: firstBpm ?? 120,
    measures,
    order: unroll(measures),
  }
}

/** Ismétlőjelek és voltaközök kibontása: a lejátszott ütemek indexei. (D.C., D.S., coda nélkül.) */
export function unroll(measures) {
  const out = []
  const count = new Map()
  let i = 0
  let pass = 1
  let start = 0
  let jumped = false
  while (i < measures.length && out.length < measures.length * 20) {
    const ms = measures[i]
    if (ms.forward) {
      if (!jumped) pass = 1
      start = i
    }
    jumped = false
    if (ms.ending && !ms.ending.includes(pass)) {
      // ez a volta most nem szól: ugrás a végére
      let j = i
      while (j < measures.length - 1 && !measures[j].endingStop) j++
      i = j + 1
      continue
    }
    out.push(i)
    if (ms.backward) {
      const c = (count.get(i) ?? 0) + 1
      count.set(i, c)
      if (c < ms.backward) {
        pass++
        i = start
        jumped = true
        continue
      }
      start = i + 1
      pass = 1
    } else if (ms.endingStop) {
      // az utolsó volta vége: innen indul a következő (jelöletlen) ismétlés
      start = i + 1
      pass = 1
    }
    i++
  }
  return out
}

/** Az első és utolsó ütemszám a kottában. */
export const measureRange = (score) => {
  const nums = score.measures.map((ms) => ms.num)
  return { first: Math.min(...nums), last: Math.max(...nums) }
}

/**
 * Lejátszási idővonal egy részlethez.
 * A részlet a `from` ütem első előfordulásától tart, amíg a lejátszás a [from, to] ütemszámokon belül marad
 * (így a részlet belsejében lévő ismétlés is szól).
 * @param {{from?:number, to?:number, bpm?:number, transpose?:number}} opt  bpm: a kotta első tempójának felülírása
 *   (a későbbi tempóváltások arányosan követik)
 * @returns {{ notes: {t, dur, m, lyric, syl, measure}[], bars: {t, num}[], beats: {t, strong}[],
 *   end, beatSec, beatsPerBar, bpm }}
 */
export function timeline(score, { from, to, bpm, transpose = 0 } = {}) {
  const { first, last } = measureRange(score)
  const lo = from ?? first
  const hi = to ?? last
  const order = score.order
  let k = order.findIndex((i) => score.measures[i].num >= lo && score.measures[i].num <= hi)
  const sel = []
  if (k >= 0) {
    while (k < order.length && score.measures[order[k]].num >= lo && score.measures[order[k]].num <= hi) sel.push(order[k++])
  }
  // a részlet elején érvényes tempó (a korábbi ütemek tempójelzései is számítanak)
  let cur = score.bpm
  for (const i of order.slice(0, Math.max(0, order.indexOf(sel[0])))) {
    for (const tp of score.measures[i].tempos) cur = tp.bpm
  }
  const factor = bpm > 0 ? bpm / score.bpm : 1
  const notes = []
  const bars = []
  const beats = []
  let t = 0
  let startBpm = null
  for (const i of sel) {
    const ms = score.measures[i]
    const tempos = [...ms.tempos].sort((a, b) => a.pos - b.pos)
    // negyed-pozíció a ütemen belül → másodperc
    const segs = []
    let segPos = 0
    let segT = t
    let segBpm = cur
    for (const tp of tempos) {
      if (tp.pos > segPos) {
        segT += ((tp.pos - segPos) * 60) / (segBpm * factor)
        segPos = tp.pos
      }
      segBpm = tp.bpm
      segs.push({ pos: segPos, t: segT, bpm: segBpm })
    }
    if (!segs.length || segs[0].pos > 0) segs.unshift({ pos: 0, t, bpm: cur })
    const at = (pos) => {
      let s = segs[0]
      for (const x of segs) if (x.pos <= pos + 1e-9) s = x
      return s.t + ((pos - s.pos) * 60) / (s.bpm * factor)
    }
    startBpm ??= segs[0].bpm * factor
    bars.push({ t, num: ms.num })
    const unit = 4 / ms.beatType
    for (let b = 0; b * unit < ms.len - 1e-9; b++) beats.push({ t: at(b * unit), strong: b === 0 })
    for (const nt of ms.notes) {
      const start = at(nt.pos)
      const end = at(nt.pos + nt.dur)
      const prev = notes[notes.length - 1]
      // átkötés: összevonás az előző hanggal
      if (nt.tieStop && prev?.tieStart && prev.m === nt.m + transpose && Math.abs(prev.t + prev.dur - start) < 1e-6) {
        prev.dur = end - prev.t
        prev.tieStart = nt.tieStart
        continue
      }
      notes.push({ t: start, dur: end - start, m: nt.m + transpose, lyric: nt.lyric, syl: nt.syl, measure: ms.num, tieStart: nt.tieStart })
    }
    t = at(ms.len)
    cur = segs[segs.length - 1].bpm
  }
  for (const nt of notes) delete nt.tieStart
  const first0 = sel.length ? score.measures[sel[0]] : score.measures[0]
  const bpm0 = startBpm ?? score.bpm * factor
  return {
    notes,
    bars,
    beats,
    end: t,
    beatSec: (60 / bpm0) * (4 / first0.beatType),
    beatsPerBar: first0.beats,
    bpm: bpm0,
  }
}

/** A részlet hangjai gyakorló hangsorként: az egymás után ismétlődő hangok összevonva. */
export function excerptSequence(notes, naming = 'hu') {
  const out = []
  for (const nt of notes) if (out[out.length - 1] !== nt.m) out.push(nt.m)
  return out.map((m) => noteName(m, naming)).join(' ')
}

/** Szótag megjelenítése kötőjellel, ha a szó folytatódik. */
export const syllable = (nt) => (nt.syl === 'begin' || nt.syl === 'middle' ? `${nt.lyric}-` : nt.lyric)
