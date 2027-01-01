import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  entryStats, practiceEntry, followEntry, dayKey, exercises, dailyTrend, mergeEntries, parseJournal, exportJournal, stripOldest,
} from '../journal.js'

const at = (y, mo, d, h = 12) => new Date(y, mo - 1, d, h)

test('entryStats', () => {
  const s = entryStats([{ cents: 10, spread: 4 }, { cents: -30, spread: 8 }, { cents: null, spread: null }], 15)
  assert.deepEqual(s, { n: 2, hits: 1, meanAbs: 20, bias: -10, spread: 6 })
  assert.deepEqual(entryStats([]), { n: 0, hits: 0, meanAbs: null, bias: null, spread: null })
})

test('practiceEntry és followEntry: kulcs, cím, kerekítés', () => {
  const p = practiceEntry(
    { notes: [45, 52], reps: 2, hold: 1, tol: 15, results: [{ rep: 0, idx: 0, note: 45, dur: 1.234, cents: 5.06, spread: 2, onset: -40, settle: 0.1, drift: -3 }] },
    { title: 'A2 E3', date: at(2026, 12, 20) },
  )
  assert.equal(p.kind, 'practice')
  assert.equal(p.key, 'practice:45,52')
  assert.equal(p.detail.results[0].cents, 5.1)
  assert.equal(p.stats.hits, 1)
  const f = followEntry({
    title: 'Éjszaka', from: 5, to: 12, bpm: 117.6, transpose: -2, tol: 15, total: 3,
    results: [{ i: 0, m: 45, t: 0, dur: 0.5, measure: 5, lyric: 'Al', syl: 'begin', cents: -12.34, spread: 3, voiced: 0.987, arrive: 0.05, status: 'hit' }],
  })
  assert.equal(f.key, 'follow:Éjszaka:5-12:-2')
  assert.equal(f.title, 'Éjszaka (5–12. ütem, −2 félhang)')
  assert.equal(f.detail.bpm, 118)
  assert.equal(f.detail.total, 3)
  assert.equal(f.detail.notes[0].cents, -12.3)
  assert.equal(f.detail.notes[0].voiced, 0.99)
  assert.notEqual(p.id, f.id)
})

test('dailyTrend: napok szerint, a hangok számával súlyozva; gyakorlatok listája', () => {
  const e = (date, key, n, hits, meanAbs) => ({ id: `${key}${date}`, date: date.toISOString(), kind: 'practice', key, title: key, stats: { n, hits, meanAbs } })
  const entries = [
    e(at(2026, 12, 19, 9), 'a', 10, 5, 20),
    e(at(2026, 12, 19, 18), 'a', 30, 27, 8),
    e(at(2026, 12, 20), 'b', 4, 4, 5),
    e(at(2026, 12, 21), 'a', 0, 0, null), // üres: kimarad
  ]
  const all = dailyTrend(entries)
  assert.deepEqual(all.map((d) => d.day), ['2026-12-19', '2026-12-20'])
  assert.equal(all[0].sessions, 2)
  assert.equal(all[0].meanAbs, 11)
  assert.equal(all[0].hitRate, 0.8)
  assert.deepEqual(dailyTrend(entries, 'b').map((d) => d.day), ['2026-12-20'])
  assert.equal(dayKey(at(2026, 1, 2, 0).toISOString()), '2026-01-02')
  assert.deepEqual(exercises(entries).map((x) => [x.key, x.count]), [['a', 3], ['b', 1]])
})

test('export → import, egyesítés, hibás fájl', () => {
  const p = practiceEntry({ notes: [45], reps: 1, hold: 1, tol: 15, results: [] }, { title: 'A2', date: at(2026, 12, 21) })
  const q = practiceEntry({ notes: [52], reps: 1, hold: 1, tol: 15, results: [] }, { title: 'E3', date: at(2026, 12, 20) })
  const back = parseJournal(exportJournal([p]))
  assert.deepEqual(back, [p])
  assert.deepEqual(parseJournal(JSON.stringify([p, { id: 'rossz' }])), [p])
  assert.deepEqual(mergeEntries([p], [q, p]).map((x) => x.id), [q.id, p.id])
  assert.throws(() => parseJournal('nem json'), /JSON/)
  assert.throws(() => parseJournal('{"x":1}'), /entries/)
})

test('stripOldest: a legrégebbi részletes bejegyzésből elhagyja a részleteket', () => {
  const list = [{ id: 'a', stats: {} }, { id: 'b', stats: {}, detail: { x: 1 } }, { id: 'c', stats: {}, detail: { y: 2 } }]
  const out = stripOldest(list)
  assert.equal(out[1].detail, undefined)
  assert.deepEqual(out[2].detail, { y: 2 })
  assert.ok(list[1].detail) // az eredeti nem változik
  assert.equal(stripOldest([{ id: 'a' }]), null)
})

test('practiceEntry: a szabad sorrend külön gyakorlat', () => {
  const base = { notes: [48, 52, 50], reps: 8, hold: 1, tol: 15, results: [] }
  assert.equal(practiceEntry(base, { title: 'x' }).key, 'practice:48,52,50')
  const free = practiceEntry({ ...base, free: true }, { title: 'x' })
  assert.equal(free.key, 'practice:free:48,52,50')
  assert.equal(free.detail.free, true)
})
