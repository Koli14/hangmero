// Gyakorló mód: hangsor egymás utáni célhangokkal, kitartás-felismerés és kiértékelés.
// DOM-mentes, Node-ból tesztelhető. A hangmagasság mindenhol törtszámú MIDI.

import { parseNote, noteName } from './pitch.js'

/** "A2 E3" → { notes: [45, 52] } vagy { notes: [], error } */
export function parseSequence(text, naming = 'hu') {
  const tokens = String(text).split(/[\s,;]+/).filter(Boolean)
  if (!tokens.length) return { notes: [], error: 'Adj meg legalább egy hangot (pl. A2 E3).' }
  const notes = []
  for (const tok of tokens) {
    const m = parseNote(tok, naming)
    if (m === null) return { notes: [], error: `Ismeretlen hang: „${tok}”` }
    notes.push(m)
  }
  return { notes }
}

const median = (a) => {
  if (!a.length) return null
  const s = [...a].sort((x, y) => x - y)
  const k = s.length >> 1
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2
}
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null)
const std = (a) => {
  const m = mean(a)
  return a.length ? Math.sqrt(mean(a.map((x) => (x - m) ** 2))) : null
}

export const ONSET_WIN = 0.15 // s: ennyi idő számít „érkezésnek”

/**
 * Egy kitartott hang kiértékelése.
 * @param {{t:number, c:number}[]} samples  idő (s) és eltérés (cent) a célhangtól
 * @param {number} tol  tűrés (cent)
 * @returns {{dur, cents, spread, onset, settle, drift}}
 *   cents:  medián eltérés az első 25% (bemenet) nélkül
 *   spread: szórás ugyanott (stabilitás)
 *   onset:  medián eltérés az első 0,15 s-ban (honnan érkezik a hang)
 *   settle: mennyi idő múlva ért először a tűrésen belülre (null, ha soha)
 *   drift:  utolsó harmad mediánja − középső harmad mediánja (negatív = lecsúszott)
 */
export function evaluateAttempt(samples, tol = 15) {
  const t0 = samples[0].t
  const dur = samples[samples.length - 1].t - t0
  const rel = samples.map((s) => ({ t: s.t - t0, c: s.c }))
  const pick = (from, to = Infinity) => rel.filter((s) => s.t >= from && s.t < to).map((s) => s.c)
  const stable = pick(dur * 0.25)
  const hit = rel.find((s) => Math.abs(s.c) <= tol)
  const mid = pick(dur / 3, (dur * 2) / 3)
  const end = pick((dur * 2) / 3)
  return {
    dur,
    cents: median(stable),
    spread: std(stable),
    onset: median(pick(0, ONSET_WIN + 1e-9)),
    settle: hit ? hit.t : null,
    drift: mid.length && end.length ? median(end) - median(mid) : 0,
  }
}

/**
 * Gyakorlás állapotgépe. A feed(t, m) hívást minden mérésnél meg kell hívni
 * (m = null, ha nincs hang), és események listáját adja vissza:
 *   { type: 'ready' }            az aktuális hang elég hosszan ki volt tartva
 *   { type: 'note', result }     egy hang lezárult és kiértékelődött
 *   { type: 'rep', rep }         új ismétlés kezdődik
 *   { type: 'done' }             minden ismétlés kész
 *
 * Egy hang akkor számít, ha a célhang „ablakán” belül van (max. 1,5 félhang, de a
 * sor szomszédos hangjainál szűkebb, hogy az előző hang kitartása ne számítson bele).
 * A kitartás akkor zárul le, ha legalább `hold` ideig tartott, és az énekes elhagyta
 * az ablakot (felugrott a következő hangra) vagy abbahagyta. Kihagyás (skip) után, ha az
 * előző hang a következő ablakába esik, előbb szünetnek kell jönnie.
 *
 * Szabad sorrendben (`free: true`) a hangok halmazt alkotnak: bármelyiket, bármikor
 * lehet énekelni, a kísérlet ahhoz a hanghoz tartozik, amelyiknek az ablakában szól
 * (ablak: a legközelebbi másik hang felé a távolság fele, max. 1,5 félhang). Másik hang
 * ablakába lépve az előző kitartás lezárul (ha elég hosszú volt). Nincs vége: az
 * ismétlésszám nem számít, a `done` sosem lesz igaz, a `current` az épp tartott hang (vagy null).
 */
export class Practice {
  constructor({ notes, reps = 8, hold = 1, tol = 15, gap = 0.15, free = false }) {
    if (free) notes = [...new Set(notes)]
    this.free = free
    this.notes = notes
    this.reps = reps
    this.hold = hold
    this.tol = tol
    this.gap = gap
    this.rep = 0
    this.idx = 0
    this.done = false
    this.results = []
    this.att = null
    this.needBreak = false
    this.breakT = null
    const n = notes.length
    if (free) {
      this.win = notes.map((m) => {
        const gaps = notes.filter((o) => o !== m).map((o) => Math.abs(o - m))
        return gaps.length ? Math.min(1.5, Math.min(...gaps) / 2) : 1.5
      })
      return
    }
    this.win = notes.map((m, i) => {
      const gaps = [notes[(i - 1 + n) % n], notes[(i + 1) % n]]
        .map((o) => Math.abs(o - m))
        .filter((d) => d > 0.5)
      return gaps.length ? Math.min(1.5, Math.max(0.5, Math.min(...gaps) - 0.5)) : 1.5
    })
  }

  get current() {
    if (this.free) return this.att ? this.notes[this.att.idx] : null
    return this.notes[this.idx]
  }

  /** Az aktuális kísérlet állapota a kijelzéshez: null vagy { held, ready } */
  get progress() {
    const a = this.att
    return a ? { held: a.last - a.start, ready: a.ready } : null
  }

  feed(t, m) {
    if (this.free) return this.#feedFree(t, m)
    if (this.done) return []
    const e = this.current
    const inWin = m !== null && Math.abs(m - e) < this.win[this.idx]

    if (this.needBreak) {
      if (inWin) this.breakT = null
      else if (this.breakT === null) this.breakT = t
      if (this.breakT === null || t - this.breakT < this.gap) return []
      this.needBreak = false
    }

    const a = this.att
    if (inWin) {
      const c = (m - e) * 100
      if (!a) {
        this.att = { start: t, last: t, samples: [{ t, c }], ready: false }
        return []
      }
      a.last = t
      a.samples.push({ t, c })
      if (!a.ready && t - a.start >= this.hold) {
        a.ready = true
        return [{ type: 'ready' }]
      }
      return []
    }

    if (!a) return []
    // kész kísérlet: hangos jel az ablakon kívül = továbblépett; csend = befejezte
    if (a.ready && (m !== null || t - a.last > this.gap)) return this.#complete(a, t, m)
    if (!a.ready && t - a.last > this.gap) this.att = null // túl rövid volt, elölről
    return []
  }

  /** A hang indexe, amelyiknek az ablakában m szól (a legközelebbi), vagy -1. */
  #windowOf(m) {
    let j = -1
    let best = Infinity
    if (m === null) return j
    this.notes.forEach((n, i) => {
      const d = Math.abs(m - n)
      if (d < this.win[i] && d < best) {
        best = d
        j = i
      }
    })
    return j
  }

  #feedFree(t, m) {
    const j = this.#windowOf(m)
    const a = this.att
    if (j >= 0 && (!a || a.idx === j)) {
      const c = (m - this.notes[j]) * 100
      if (!a) {
        this.att = { idx: j, start: t, last: t, samples: [{ t, c }], ready: false }
        return []
      }
      a.last = t
      a.samples.push({ t, c })
      if (!a.ready && t - a.start >= this.hold) {
        a.ready = true
        return [{ type: 'ready' }]
      }
      return []
    }
    if (!a) return []
    if (j >= 0) {
      // másik hangra lépett: az előző lezárul (vagy elvész, ha rövid volt), az új azonnal indul
      const ev = a.ready ? this.#completeFree(a) : []
      this.att = null
      return [...ev, ...this.#feedFree(t, m)]
    }
    if (a.ready && (m !== null || t - a.last > this.gap)) return this.#completeFree(a)
    if (!a.ready && t - a.last > this.gap) this.att = null
    return []
  }

  #completeFree(a) {
    this.att = null
    const result = {
      rep: this.results.filter((r) => r.idx === a.idx).length,
      idx: a.idx,
      note: this.notes[a.idx],
      ...evaluateAttempt(a.samples, this.tol),
    }
    this.results.push(result)
    return [{ type: 'note', result }]
  }

  /** Időeltolás (szünet után): a folyamatban lévő kísérlet ugyanott folytatódik. */
  shift(d) {
    const a = this.att
    if (a) {
      a.start += d
      a.last += d
      for (const s of a.samples) s.t += d
    }
    if (this.breakT !== null) this.breakT += d
  }

  /** Az aktuális hang kihagyása kiértékelés nélkül. */
  skip() {
    if (this.done) return []
    this.att = null
    if (this.free) return []
    return this.#advance()
  }

  #complete(a, t, m) {
    this.att = null
    const result = {
      rep: this.rep,
      idx: this.idx,
      note: this.current,
      ...evaluateAttempt(a.samples, this.tol),
    }
    this.results.push(result)
    const ev = [{ type: 'note', result }, ...this.#advance()]
    // a lezárás oka (csend vagy elmozdulás) már maga a szünet, ugyanazon hang ismétlésénél is
    this.needBreak = false
    // a lezáró mérés már a következő hang kezdete lehet
    if (!this.done) ev.push(...this.feed(t, m))
    return ev
  }

  #advance() {
    const prev = this.current
    this.idx++
    const ev = []
    if (this.idx === this.notes.length) {
      this.idx = 0
      this.rep++
      if (this.rep === this.reps) {
        this.done = true
        return [{ type: 'done' }]
      }
      ev.push({ type: 'rep', rep: this.rep })
    }
    this.needBreak = Math.abs(this.current - prev) < this.win[this.idx]
    this.breakT = null
    return ev
  }

  toJSON() {
    return {
      notes: this.notes,
      reps: this.reps,
      hold: this.hold,
      tol: this.tol,
      free: this.free,
      results: this.results,
    }
  }
}

/**
 * Hangonkénti összesítés (a sorbeli pozíció szerint).
 * trend: a második fél átlagos abszolút eltérése − az első félé (negatív = javult), legalább 4 kísérletnél.
 */
export function summarize(results, notes, tol = 15) {
  return notes.map((note, idx) => {
    const rs = results.filter((r) => r.idx === idx)
    const cs = rs.map((r) => r.cents)
    const abs = cs.map(Math.abs)
    const h = abs.length >> 1
    return {
      idx,
      note,
      n: rs.length,
      cents: mean(cs),
      hits: abs.filter((c) => c <= tol).length,
      spread: mean(rs.map((r) => r.spread)),
      onset: mean(rs.map((r) => r.onset)),
      drift: mean(rs.map((r) => r.drift)),
      trend: rs.length >= 4 ? mean(abs.slice(abs.length - h)) - mean(abs.slice(0, h)) : null,
    }
  })
}

export const sequenceLabel = (notes, naming = 'hu') => notes.map((m) => noteName(m, naming)).join(' ')
