// Napló: a gyakorlások és dallamkövetések eredményei, napi trend, JSON export/import.
// DOM-mentes, Node-ból tesztelhető. A tárolás (localStorage) az app.js dolga.

export const JOURNAL_KEY = 'hangmero.journal.v1'

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null)
const r1 = (x) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 10) / 10)
const r3 = (x) => Math.round(x * 1000) / 1000
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

/** Közös mutatók: kiértékelt hangok száma, tűrésen belüli, átlagos abszolút és előjeles eltérés, átlagos szórás. */
export function entryStats(results, tol = 15) {
  const rs = results.filter((r) => r.cents !== null && r.cents !== undefined)
  const abs = rs.map((r) => Math.abs(r.cents))
  return {
    n: rs.length,
    hits: abs.filter((a) => a <= tol).length,
    meanAbs: r1(mean(abs)),
    bias: r1(mean(rs.map((r) => r.cents))),
    spread: r1(mean(rs.map((r) => r.spread).filter((s) => s !== null && s !== undefined))),
  }
}

/** Gyakorló mód eredménye naplóbejegyzésként. */
export function practiceEntry({ notes, reps, hold, tol, results, free = false }, { title, date = new Date(), partial = false } = {}) {
  return {
    v: 1,
    id: newId(),
    date: date.toISOString(),
    kind: 'practice',
    key: `practice:${free ? 'free:' : ''}${notes.join(',')}`,
    title,
    partial,
    tol,
    stats: entryStats(results, tol),
    detail: {
      notes,
      reps,
      hold,
      free,
      results: results.map((r) => ({
        rep: r.rep,
        idx: r.idx,
        note: r.note,
        dur: r1(r.dur),
        cents: r1(r.cents),
        spread: r1(r.spread),
        onset: r1(r.onset),
        settle: r1(r.settle),
        drift: r1(r.drift),
      })),
    },
  }
}

/** Dallamkövetés eredménye naplóbejegyzésként. A kulcs a dalt, a részletet és a transzponálást azonosítja. */
export function followEntry({ title, from, to, bpm, transpose, tol, results, total }, { date = new Date(), partial = false } = {}) {
  return {
    v: 1,
    id: newId(),
    date: date.toISOString(),
    kind: 'follow',
    key: `follow:${title}:${from}-${to}:${transpose}`,
    title: `${title} (${from}–${to}. ütem${transpose ? `, ${transpose > 0 ? '+' : '−'}${Math.abs(transpose)} félhang` : ''})`,
    partial,
    tol,
    stats: entryStats(results, tol),
    detail: {
      bpm: Math.round(bpm),
      transpose,
      total: total ?? results.length,
      notes: results.map((r) => ({
        i: r.i,
        m: r.m,
        t: r3(r.t),
        dur: r3(r.dur),
        measure: r.measure,
        lyric: r.lyric,
        syl: r.syl,
        cents: r1(r.cents),
        spread: r1(r.spread),
        voiced: Math.round(r.voiced * 100) / 100,
        arrive: r.arrive === null ? null : r3(r.arrive),
        status: r.status,
      })),
    },
  }
}

const pad = (n) => String(n).padStart(2, '0')
/** Helyi idő szerinti nap: 'ÉÉÉÉ-HH-NN'. */
export const dayKey = (iso) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Gyakorlatok (kulcs szerint), a legutóbb gyakorolt elöl. */
export function exercises(entries) {
  const map = new Map()
  for (const e of [...entries].sort((a, b) => b.date.localeCompare(a.date))) {
    const x = map.get(e.key)
    if (x) x.count++
    else map.set(e.key, { key: e.key, title: e.title, kind: e.kind, count: 1 })
  }
  return [...map.values()]
}

/**
 * Napi trend (a hangok számával súlyozva). key nélkül az összes bejegyzésre.
 * @returns {{day, sessions, n, hits, hitRate, meanAbs}[]} napok szerint növekvő sorrendben
 */
export function dailyTrend(entries, key = null) {
  const days = new Map()
  for (const e of entries) {
    if (key && e.key !== key) continue
    if (!e.stats?.n) continue
    const d = dayKey(e.date)
    const x = days.get(d) ?? { day: d, sessions: 0, n: 0, hits: 0, absSum: 0 }
    x.sessions++
    x.n += e.stats.n
    x.hits += e.stats.hits
    x.absSum += (e.stats.meanAbs ?? 0) * e.stats.n
    days.set(d, x)
  }
  return [...days.values()]
    .sort((a, b) => a.day.localeCompare(b.day))
    .map(({ absSum, ...x }) => ({ ...x, hitRate: x.hits / x.n, meanAbs: r1(absSum / x.n) }))
}

/** Két napló egyesítése azonosító szerint, időrendben. */
export function mergeEntries(a, b) {
  const map = new Map()
  for (const e of [...a, ...b]) if (!map.has(e.id)) map.set(e.id, e)
  return [...map.values()].sort((x, y) => x.date.localeCompare(y.date))
}

const valid = (e) =>
  e && typeof e === 'object' && typeof e.id === 'string' && typeof e.date === 'string' && !Number.isNaN(Date.parse(e.date)) &&
  (e.kind === 'practice' || e.kind === 'follow') && typeof e.key === 'string' && e.stats && typeof e.stats.n === 'number'

/** Exportált (vagy tárolt) JSON → bejegyzések. Érvénytelen fájlnál magyar hibaüzenettel dob. */
export function parseJournal(text) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('A fájl nem érvényes JSON.')
  }
  const list = Array.isArray(data) ? data : data?.entries
  if (!Array.isArray(list)) throw new Error('Ez nem Hangmérő-napló (hiányzik az „entries” lista).')
  return list.filter(valid)
}

export const exportJournal = (entries, date = new Date()) =>
  JSON.stringify({ app: 'hangmero', v: 1, exported: date.toISOString(), entries }, null, 1)

/** Helyhiány esetén: a legrégebbi részletes bejegyzésből elhagyja a hangonkénti adatokat (a mutatók maradnak). */
export function stripOldest(entries) {
  const i = entries.findIndex((e) => e.detail)
  if (i < 0) return null
  const out = [...entries]
  const { detail, ...rest } = out[i]
  out[i] = rest
  return out
}
