import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseSequence, evaluateAttempt, Practice, summarize } from '../practice.js'

const FPS = 60
const dt = 1 / FPS

/** Énekes szimulátor: szakaszok listája [{ dur, m }] vagy [{ dur, from, to }] (csúszás); m = null csend. */
function sing(parts, t0 = 0) {
  const out = []
  let t = t0
  for (const p of parts) {
    const n = Math.round(p.dur * FPS)
    for (let i = 0; i < n; i++) {
      const m = 'm' in p ? p.m : p.from + ((p.to - p.from) * i) / Math.max(1, n - 1)
      out.push([t, m])
      t += dt
    }
  }
  return out
}

function run(practice, frames) {
  const events = []
  for (const [t, m] of frames) events.push(...practice.feed(t, m))
  return events
}

test('parseSequence', () => {
  assert.deepEqual(parseSequence('A2 E3'), { notes: [45, 52] })
  assert.deepEqual(parseSequence('  A2,E3 ;H2 ').notes, [45, 52, 47])
  assert.deepEqual(parseSequence('B2 H2', 'hu').notes, [46, 47])
  assert.deepEqual(parseSequence('B2', 'en').notes, [47])
  assert.match(parseSequence('A2 X3').error, /X3/)
  assert.ok(parseSequence('   ').error)
})

test('evaluateAttempt: alulról becsúszó, majd lecsúszó hang', () => {
  // 0,2 s alatt −80 c-ről 0-ra, 0,6 s 0-n, majd 0,4 s alatt −30-ra
  const s = []
  for (let i = 0; i < 72; i++) {
    const t = i * dt
    const c = t < 0.2 ? -80 + (t / 0.2) * 80 : t < 0.8 ? 0 : -((t - 0.8) / 0.4) * 30
    s.push({ t, c })
  }
  const r = evaluateAttempt(s, 15)
  assert.ok(r.onset < -40, `onset ${r.onset}`)
  assert.ok(r.settle > 0.1 && r.settle < 0.2, `settle ${r.settle}`)
  assert.ok(r.drift < -10, `drift ${r.drift}`)
  assert.ok(Math.abs(r.cents) < 10, `cents ${r.cents}`)
})

test('evaluateAttempt: stabil, kissé mély hang', () => {
  const s = Array.from({ length: 60 }, (_, i) => ({ t: i * dt, c: -20 + (i % 2 ? 2 : -2) }))
  const r = evaluateAttempt(s, 15)
  assert.ok(Math.abs(r.cents + 20) <= 2)
  assert.ok(r.spread <= 2.1)
  assert.equal(r.settle, null)
  assert.ok(Math.abs(r.drift) <= 4)
})

test('Practice: A2 → E3 ugrás szünet nélkül, 2 ismétlés', () => {
  const p = new Practice({ notes: [45, 52], reps: 2, hold: 1, tol: 15 })
  assert.equal(p.current, 45)
  const rep = [
    { dur: 0.3, m: null },
    { dur: 1.2, m: 45.05 },          // A2 +5 c
    { dur: 0.05, from: 45.2, to: 51.4 }, // gyors ugrás
    { dur: 1.2, m: 51.8 },           // E3 −20 c (lent marad)
    { dur: 0.4, m: null },
  ]
  const ev = run(p, [...sing(rep), ...sing(rep, 10)])
  const types = ev.map((e) => e.type)
  assert.equal(types.filter((x) => x === 'note').length, 4)
  assert.equal(types.filter((x) => x === 'ready').length, 4)
  assert.deepEqual(types.filter((x) => x === 'rep' || x === 'done'), ['rep', 'done'])
  assert.ok(p.done)
  const [a, e] = p.results
  assert.equal(a.note, 45)
  assert.equal(e.note, 52)
  assert.ok(Math.abs(a.cents - 5) < 1, `A cents ${a.cents}`)
  assert.ok(Math.abs(e.cents + 20) < 1, `E cents ${e.cents}`)
  // E: az ugrás alulról érkezett
  assert.ok(e.onset < -20, `E onset ${e.onset}`)
})

test('Practice: amíg az A-t tartom, az nem számít bele az E-be', () => {
  const p = new Practice({ notes: [45, 52], reps: 1, hold: 1 })
  run(p, sing([{ dur: 2.5, m: 45 }]))   // hosszan kitartott A
  assert.equal(p.current, 45)            // még nem lépett tovább (nem hagyta el)
  run(p, sing([{ dur: 0.5, m: null }], 2.5))
  assert.equal(p.current, 52)
  assert.equal(p.results.length, 1)
  assert.ok(p.results[0].dur > 2)
})

test('Practice: túl rövid kitartás nem számít, rövid kiesést tolerál', () => {
  const p = new Practice({ notes: [45, 52], reps: 1, hold: 1 })
  run(p, sing([{ dur: 0.6, m: 45 }, { dur: 0.4, m: null }]))  // túl rövid
  assert.equal(p.results.length, 0)
  assert.equal(p.progress, null)
  // 1,2 s A, közepén 0,08 s kieséssel (YIN-hiba) → egy kísérlet
  const ev = run(p, sing([{ dur: 0.6, m: 45 }, { dur: 0.08, m: null }, { dur: 0.6, m: 45 }, { dur: 0.3, m: null }], 1))
  assert.deepEqual(ev.map((e) => e.type), ['ready', 'note'])
  assert.equal(p.current, 52)
})

test('Practice: ugyanaz a hang kétszer egymás után szünetet kér', () => {
  const p = new Practice({ notes: [45, 45], reps: 1, hold: 1 })
  run(p, sing([{ dur: 1.2, m: 45 }, { dur: 0.1, m: null }]))
  assert.equal(p.results.length, 0) // a 0,1 s kiesés még nem zárja le
  run(p, sing([{ dur: 0.5, m: 45 }], 1.3))  // ugyanaz a hang folytatódik: nem indul új kísérlet
  run(p, sing([{ dur: 0.3, m: null }], 1.8))
  assert.equal(p.results.length, 1)
  assert.equal(p.current, 45)
  assert.equal(p.progress, null)
  run(p, sing([{ dur: 1.2, m: 45 }, { dur: 0.3, m: null }], 2.1))
  assert.ok(p.done)
  assert.equal(p.results.length, 2)
})

test('Practice: szomszédos félhangoknál szűkebb ablak', () => {
  const p = new Practice({ notes: [45, 46], reps: 1, hold: 1 })
  assert.deepEqual(p.win, [0.5, 0.5])
  // az A kitartása nem indít kísérletet a B-re
  run(p, sing([{ dur: 1.2, m: 45 }]))
  run(p, sing([{ dur: 1.2, m: 46 }, { dur: 0.3, m: null }], 1.2))
  assert.ok(p.done)
  assert.ok(Math.abs(p.results[1].cents) < 1)
})

test('Practice: kihagyás után ugyanazon a hangon szünet kell', () => {
  const p = new Practice({ notes: [45, 45.2], reps: 1, hold: 1 })
  run(p, sing([{ dur: 0.5, m: 45 }]))
  p.skip()
  run(p, sing([{ dur: 1.5, m: 45 }], 0.5)) // tovább tartott hang nem számít
  assert.equal(p.progress, null)
  run(p, sing([{ dur: 0.3, m: null }, { dur: 1.2, m: 45.2 }, { dur: 0.3, m: null }], 2))
  assert.ok(p.done)
  assert.equal(p.results.length, 1)
})

test('Practice: skip', () => {
  const p = new Practice({ notes: [45, 52], reps: 1 })
  p.skip()
  assert.equal(p.current, 52)
  assert.deepEqual(p.skip().map((e) => e.type), ['done'])
  assert.equal(p.results.length, 0)
})

test('summarize: átlag, találat és trend', () => {
  const results = [-40, -30, -10, -5].map((c, rep) => ({ rep, idx: 1, note: 52, cents: c, spread: 5, onset: -60, drift: -8 }))
  const [a, e] = summarize(results, [45, 52], 15)
  assert.equal(a.n, 0)
  assert.equal(e.n, 4)
  assert.equal(e.cents, -21.25)
  assert.equal(e.hits, 2)
  assert.equal(e.trend, 7.5 - 35) // javult
})

test('Practice: shift (szünet) után a kitartás ugyanott folytatódik', () => {
  const p = new Practice({ notes: [45, 52], reps: 1, hold: 1 })
  run(p, sing([{ dur: 0.6, m: 45 }]))
  p.shift(5) // 5 s szünet
  const ev = run(p, sing([{ dur: 0.6, m: 45 }, { dur: 0.3, m: null }], 5.6))
  assert.deepEqual(ev.map((e) => e.type), ['ready', 'note'])
  assert.ok(Math.abs(p.results[0].dur - 1.18) < 0.03, `dur ${p.results[0].dur}`)
})

test('Practice szabad sorrend: bármelyik hang, bármilyen sorrendben, csúszással váltva', () => {
  // C3 = 48, D3 = 50, E3 = 52
  const p = new Practice({ notes: [48, 52, 50, 52], hold: 0.5, tol: 15, free: true })
  assert.deepEqual(p.notes, [48, 52, 50])
  assert.equal(p.current, null)
  const ev = run(
    p,
    sing([
      { dur: 0.8, m: 52.1 }, // E3, kissé magas
      { dur: 0.6, m: 50 }, // közvetlenül D3-ra lép
      { dur: 0.3, m: null },
      { dur: 0.2, m: 48 }, // túl rövid C: nem számít
      { dur: 0.7, m: 52 }, // megint E3
      { dur: 0.3, m: 46.6 }, // egyik ablakban sincs (B2 alatt): lezárja
      { dur: 0.3, m: null },
    ]),
  )
  const notes = ev.filter((e) => e.type === 'note').map((e) => e.result)
  assert.deepEqual(
    notes.map((r) => [r.note, r.idx, r.rep]),
    [
      [52, 1, 0],
      [50, 2, 0],
      [52, 1, 1],
    ],
  )
  assert.ok(Math.abs(notes[0].cents - 10) < 1, `cents ${notes[0].cents}`)
  assert.equal(ev.filter((e) => e.type === 'ready').length, 3)
  assert.equal(p.done, false)
  assert.equal(p.toJSON().free, true)
})

test('Practice szabad sorrend: ablak a szomszéd felé fele távolság, max. 1,5 félhang', () => {
  const p = new Practice({ notes: [48, 49, 55], free: true })
  assert.deepEqual(p.win, [0.5, 0.5, 1.5])
  run(p, sing([{ dur: 0.2, m: 48.6 }]))
  assert.equal(p.current, 49)
})
