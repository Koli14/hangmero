import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  Yin, freqToMidi, midiToFreq, rmsDb, noteName, parseNote, inScale, nearestScaleNote,
} from '../pitch.js'

const SR = 48000
const N = 4096

// determinisztikus álvéletlen (mulberry32), hogy a zajos teszt ne legyen ingadozó
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const sine = (f, amp = 0.5, n = N) =>
  new Float32Array(n).map((_, i) => amp * Math.sin((2 * Math.PI * f * i) / SR))

// énekhang-szerű jel: gyenge alaphang, erős felhangok
const voiced = (f, harmonics = [0.3, 1, 0.8, 0.6, 0.4, 0.25], n = N) =>
  new Float32Array(n).map((_, i) =>
    harmonics.reduce((s, a, k) => s + a * 0.15 * Math.sin((2 * Math.PI * f * (k + 1) * i) / SR + k), 0))

const cents = (f, ref) => 1200 * Math.log2(f / ref)
const detect = (buf, lo = 60, hi = 1100, thr = 0.2) => new Yin(N).detect(buf, SR, lo, hi, thr)

test('YIN: tiszta szinusz a teljes énekhang-tartományban ±2 centen belül', () => {
  for (const f of [82.41, 110, 146.83, 164.81, 261.63, 440, 880]) {
    const r = detect(sine(f))
    assert.ok(r, `nincs eredmény: ${f} Hz`)
    assert.ok(Math.abs(cents(r.freq, f)) < 2, `${f} Hz → ${r.freq.toFixed(2)} Hz`)
    assert.ok(r.clarity > 0.9)
  }
})

test('YIN: felhangdús jel gyenge alaphanggal sem ad oktávhibát', () => {
  for (const f of [98, 110, 164.81, 220]) {
    const r = detect(voiced(f))
    assert.ok(r, `nincs eredmény: ${f} Hz`)
    assert.ok(Math.abs(cents(r.freq, f)) < 5, `${f} Hz → ${r.freq.toFixed(2)} Hz`)
  }
})

test('YIN: kis elhangolás (−20 cent) mérhető', () => {
  const f = midiToFreq(52 - 0.2) // E3 − 20 c
  const r = detect(voiced(f))
  assert.ok(Math.abs((freqToMidi(r.freq) - 52) * 100 + 20) < 3)
})

test('YIN: csend és fehér zaj → nincs hang', () => {
  assert.equal(detect(new Float32Array(N)), null)
  const rnd = rng(42)
  assert.equal(detect(new Float32Array(N).map(() => rnd() * 2 - 1)), null)
})

test('YIN: a keresési tartomány alatti hang → null', () => {
  assert.equal(detect(sine(50), 70, 300), null)
})

test('freqToMidi / midiToFreq, A4 hangolással', () => {
  assert.equal(freqToMidi(440), 69)
  assert.equal(freqToMidi(442, 442), 69)
  assert.ok(Math.abs(midiToFreq(45) - 110) < 1e-9)
  assert.ok(Math.abs(freqToMidi(midiToFreq(52.37, 442), 442) - 52.37) < 1e-9)
})

test('rmsDb', () => {
  assert.ok(Math.abs(rmsDb(sine(440, 1)) - -3.01) < 0.05)
  assert.ok(rmsDb(new Float32Array(N)) < -100)
})

test('noteName: magyar és angol nevek', () => {
  assert.equal(noteName(45), 'A2')
  assert.equal(noteName(47), 'H2')
  assert.equal(noteName(46), 'B2')
  assert.equal(noteName(47, 'en'), 'B2')
  assert.equal(noteName(49), 'Cisz3')
  assert.equal(noteName(60), 'C4')
})

test('parseNote: magyar, angol és módosítójeles alakok', () => {
  const hu = { A2: 45, E3: 52, H2: 47, B2: 46, Cisz3: 49, Desz3: 49, Esz3: 51, Es3: 51, Asz2: 44, Fisz3: 54, 'F#3': 54, c4: 60 }
  for (const [s, m] of Object.entries(hu)) assert.equal(parseNote(s), m, s)
  assert.equal(parseNote('B2', 'en'), 47)
  assert.equal(parseNote('Bb2', 'en'), 46)
  assert.equal(parseNote('A#2', 'en'), 46)
  for (const bad of ['', 'X2', 'A', 'Ai2', '2A', 'A22']) assert.equal(parseNote(bad), null, bad)
})

test('parseNote ∘ noteName = identitás a teljes tartományban', () => {
  for (const naming of ['hu', 'en'])
    for (let m = 28; m <= 96; m++) assert.equal(parseNote(noteName(m, naming), naming), m)
})

test('skálák: inScale és nearestScaleNote (a-moll)', () => {
  assert.ok(inScale(45, 9, 'minor'))   // A
  assert.ok(inScale(52, 9, 'minor'))   // E
  assert.ok(!inScale(49, 9, 'minor'))  // Cisz
  assert.equal(nearestScaleNote(51.6, 9, 'minor'), 52) // Disz-hez közel, de E a skálahang
  assert.equal(nearestScaleNote(49.4, 9, 'minor'), 50) // Cisz fölött: D közelebb, mint C
  assert.equal(nearestScaleNote(48.6, 9, 'minor'), 48) // C
})
