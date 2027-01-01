import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Follow, evaluateNote, summarizeFollow, FOLLOW_LAT } from '../follow.js'

const FPS = 60

/** Énekes: függvény az időből (s) a mért hangmagasságra; a mérés FOLLOW_LAT késéssel érkezik. */
function sing(follow, f, until, lat = FOLLOW_LAT) {
  const ev = []
  for (let k = 0; k / FPS < until; k++) {
    const t = k / FPS
    ev.push(...follow.feed(t, f(t - lat)))
  }
  return ev
}

const NOTES = [
  { t: 0, dur: 0.5, m: 45, lyric: 'Al', syl: 'begin', measure: 1 },
  { t: 0.5, dur: 0.25, m: 45, lyric: 'szik', syl: 'end', measure: 1 },
  { t: 1, dur: 1, m: 52, lyric: 'a', syl: 'single', measure: 1 },
  { t: 2, dur: 1, m: 50, lyric: 'szív', syl: 'single', measure: 2 },
]

test('evaluateNote: bemenet nélküli medián, beérkezés, kimaradt hang', () => {
  // 0,15 s csúszás −100 c-ről, utána +10 c
  const s = Array.from({ length: 60 }, (_, k) => {
    const t = k / 60
    return { t, m: 52 + (t < 0.15 ? -1 + t / 0.15 : 0.1) }
  })
  const r = evaluateNote(s, 52, 1)
  assert.ok(Math.abs(r.cents - 10) < 0.5, `cents ${r.cents}`)
  assert.ok(r.spread < 1)
  assert.ok(r.arrive > 0.05 && r.arrive < 0.1, `arrive ${r.arrive}`)
  assert.equal(r.voiced, 1)
  assert.equal(r.status, 'hit')
  const miss = evaluateNote(s.map((x) => ({ ...x, m: null })), 52, 1)
  assert.equal(miss.cents, null)
  assert.equal(miss.status, 'miss')
  assert.equal(miss.voiced, 0)
  // oktávhiba és távoli hang nem számít bele
  const far = evaluateNote(s.map((x, k) => ({ ...x, m: k % 3 ? 52.3 : 64 })), 52, 1)
  assert.ok(Math.abs(far.cents - 30) < 0.5)
  assert.equal(far.status, 'near')
  // az előző hang 0,1 s-os átúszása egy kimaradt hang elejére nem számít éneklésnek
  const leak = evaluateNote(s.map((x) => ({ ...x, m: x.t < 0.1 ? 51 : null })), 52, 1)
  assert.equal(leak.status, 'miss')
  // a hang végi átmenet (a következő hang felé) nem rontja az eltérést és a szórást
  const glide = evaluateNote(s.map((x) => ({ ...x, m: x.t > 0.92 ? 52 + (x.t - 0.92) * 40 : 52 })), 52, 1)
  assert.ok(Math.abs(glide.cents) < 0.5)
  assert.ok(glide.spread < 1, `spread ${glide.spread}`)
})

test('Follow: hangonkénti kiértékelés a kotta ideje szerint, késéskompenzációval', () => {
  const f = new Follow(NOTES, { tol: 15 })
  // kottahű éneklés, a D3 20 centtel mélyen, a második A2 helyén szünet
  const voice = (t) => {
    if (t < 0) return null
    if (t < 0.5) return 45.05
    if (t < 1) return null
    if (t < 2) return 52
    if (t < 3) return 49.8
    return null
  }
  const ev = sing(f, voice, 3.5)
  const notes = ev.filter((e) => e.type === 'note')
  assert.deepEqual(notes.map((e) => e.i), [0, 1, 2, 3])
  assert.equal(ev[ev.length - 1].type, 'done')
  assert.ok(f.done)
  const [a, a2, e, d] = f.results
  assert.ok(Math.abs(a.cents - 5) < 0.5, `A ${a.cents}`)
  assert.equal(a.status, 'hit')
  assert.equal(a2.status, 'miss')
  assert.equal(e.status, 'hit')
  assert.ok(Math.abs(d.cents + 20) < 0.5, `D ${d.cents}`)
  assert.equal(d.status, 'near')
  assert.equal(d.lyric, 'szív')
  assert.equal(d.measure, 2)
})

test('Follow: at() a szóló vagy következő hangot adja', () => {
  const f = new Follow(NOTES)
  assert.equal(f.at(-1), -1)
  assert.equal(f.at(-0.3), 0)
  assert.equal(f.at(0.6), 1)
  assert.equal(f.at(0.8), 2) // szünetben a következő
  assert.equal(f.at(2.5), 3)
  assert.equal(f.at(3.5), -1)
})

test('Follow: leállítás félúton', () => {
  const f = new Follow(NOTES)
  sing(f, () => 45, 1.7)
  const ev = f.stop(1.7)
  assert.deepEqual(ev.map((e) => e.i), [2]) // az E3 több mint félig elhangzott
  assert.equal(f.results.length, 3)
  assert.deepEqual(f.feed(2, 45), [])
  assert.deepEqual(new Follow(NOTES).stop(0.2), [])
})

test('summarizeFollow: találat, tendencia, hangmagasság szerint', () => {
  const rs = [
    { m: 45, cents: 5, spread: 4, voiced: 1 },
    { m: 45, cents: -25, spread: 6, voiced: 0.9 },
    { m: 52, cents: -10, spread: 2, voiced: 1 },
    { m: 50, cents: null, spread: null, voiced: 0 },
  ]
  const s = summarizeFollow(rs, 15)
  assert.equal(s.n, 4)
  assert.equal(s.sung, 3)
  assert.equal(s.hits, 2)
  assert.equal(s.near, 3)
  assert.ok(Math.abs(s.meanAbs - 40 / 3) < 1e-9)
  assert.ok(Math.abs(s.bias + 10) < 1e-9)
  assert.ok(Math.abs(s.voiced - 0.725) < 1e-9)
  assert.deepEqual(s.byPitch.map((p) => [p.m, p.n, p.hits, p.cents]), [[45, 2, 1, -10], [52, 1, 1, -10]])
})
