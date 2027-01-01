// Dallamkövetés: a kotta hangjai idővonalon futnak, az éneket hangonként kiértékeli.
// DOM-mentes, Node-ból tesztelhető. Idő: másodperc a részlet elejétől, hangmagasság: törtszámú MIDI.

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

export const FOLLOW_LAT = 0.08 // s: a mérés késése (elemzőablak + simítás), ennyivel korábbra tesszük a mintákat
export const ARRIVE_C = 50 // cent: ezen belül számít „megérkezettnek” a hang
const FAR = 6 // félhang: ennél messzebbi mérés nem ehhez a hanghoz tartozik (oktávhiba, más hang)
const MIN_NEAR = 0.25 // a hang idejének legalább ekkora részében kell a közelében szólnia, különben kimaradtnak számít

/**
 * Egy kottahang kiértékelése a hozzá tartozó mintákból.
 * @param {{t:number, m:number|null}[]} samples  t a hang kezdetétől (s), m mért MIDI vagy null
 * @param {number} target  célhang (MIDI)
 * @param {number} dur     a hang hossza (s)
 * @returns {{cents, spread, voiced, arrive, status}}
 *   cents:   medián eltérés (cent) a hang eleje (beérkezés, legfeljebb 0,2 s / 30%) és vége
 *            (átmenet a következőbe, legfeljebb 0,1 s / 15%) nélkül; null, ha a hang idejének
 *            negyedében sem szólt a közelében semmi
 *   spread:  szórás ugyanott (a mediántól 1 félhangnál messzebbi mérések nélkül)
 *   voiced:  a hang idejének hányad részében szólt (bármilyen) hang
 *   arrive:  hány s után ért először ±50 centen belülre (null, ha soha)
 *   status:  'hit' (tűrésen belül) | 'near' (±50 c) | 'off' | 'miss' (nem szólt)
 */
export function evaluateNote(samples, target, dur, tol = 15) {
  const skip = Math.min(0.2, dur * 0.3)
  const tail = dur - Math.min(0.1, dur * 0.15)
  const near = samples.filter((s) => s.m !== null && Math.abs(s.m - target) < FAR)
  let core = near.filter((s) => s.t >= skip && s.t < tail).map((s) => (s.m - target) * 100)
  if (!core.length) core = near.map((s) => (s.m - target) * 100)
  // ha a hang idejének kevesebb mint negyedében szólt a közelében valami, az csak átúszás a szomszédos hangból
  if (near.length < samples.length * MIN_NEAR) core = []
  const cents = median(core)
  const hit = samples.find((s) => s.m !== null && Math.abs(s.m - target) * 100 <= ARRIVE_C)
  const a = cents === null ? null : Math.abs(cents)
  return {
    cents,
    // stabilitás: a mediántól 1 félhangnál messzebbi (átmeneti) mérések nélkül
    spread: cents === null ? null : std(core.filter((c) => Math.abs(c - cents) <= 100)),
    voiced: samples.length ? samples.filter((s) => s.m !== null).length / samples.length : 0,
    arrive: hit ? hit.t : null,
    status: a === null ? 'miss' : a <= tol ? 'hit' : a <= ARRIVE_C ? 'near' : 'off',
  }
}

/**
 * Dallamkövetés állapotgépe. feed(t, m) minden mérésnél (t: s a részlet elejétől), eseményeket ad:
 *   { type: 'note', i, result }  az i. hang ideje lejárt, kiértékelődött
 *   { type: 'done' }             az utolsó hang is lejárt
 */
export class Follow {
  constructor(notes, { tol = 15, lat = FOLLOW_LAT } = {}) {
    this.notes = notes
    this.tol = tol
    this.lat = lat
    this.k = 0 // az első még ki nem értékelt hang
    this.samples = notes.map(() => [])
    this.res = notes.map(() => null)
    this.done = false
  }

  /** Az adott időpontban szóló vagy (legfeljebb `ahead` s-on belül) következő hang indexe, vagy -1. */
  at(t, ahead = 0.6) {
    for (let i = Math.max(0, this.k - 1); i < this.notes.length; i++) {
      const nt = this.notes[i]
      if (t < nt.t + nt.dur) return t >= nt.t - ahead ? i : -1
    }
    return -1
  }

  feed(t, m) {
    if (this.done) return []
    const tau = t - this.lat
    const ev = []
    while (this.k < this.notes.length && tau >= this.notes[this.k].t + this.notes[this.k].dur) ev.push(this.#close(this.k++))
    if (this.k < this.notes.length) {
      const nt = this.notes[this.k]
      if (tau >= nt.t) this.samples[this.k].push({ t: tau - nt.t, m })
    } else {
      this.done = true
      ev.push({ type: 'done' })
    }
    return ev
  }

  /** Leállítás: a már elkezdett hang még kiértékelődik, ha legalább a fele elhangzott. */
  stop(t) {
    if (this.done) return []
    const ev = []
    const nt = this.notes[this.k]
    if (nt && t - this.lat >= nt.t + nt.dur / 2) ev.push(this.#close(this.k++))
    this.done = true
    return ev
  }

  #close(i) {
    const nt = this.notes[i]
    const result = evaluateNote(this.samples[i], nt.m, nt.dur, this.tol)
    this.res[i] = result
    this.samples[i] = null // memória
    return { type: 'note', i, result }
  }

  /** Kiértékelt hangok (kotta-adatokkal együtt). */
  get results() {
    return this.notes.flatMap((nt, i) => (this.res[i] ? [{ ...nt, i, ...this.res[i] }] : []))
  }
}

/**
 * Összesítés a kiértékelt hangokra.
 * @returns {{ n, sung, hits, near, meanAbs, bias, spread, voiced, byPitch: {m, n, hits, cents, meanAbs}[] }}
 *   bias: átlagos előjeles eltérés (negatív = általában mélyen), byPitch hangmagasság szerint növekvő sorrendben
 */
export function summarizeFollow(results, tol = 15) {
  const sung = results.filter((r) => r.cents !== null)
  const abs = sung.map((r) => Math.abs(r.cents))
  const pitches = [...new Set(sung.map((r) => r.m))].sort((a, b) => a - b)
  return {
    n: results.length,
    sung: sung.length,
    hits: abs.filter((a) => a <= tol).length,
    near: abs.filter((a) => a <= 50).length,
    meanAbs: mean(abs),
    bias: mean(sung.map((r) => r.cents)),
    spread: mean(sung.map((r) => r.spread)),
    voiced: mean(results.map((r) => r.voiced)),
    byPitch: pitches.map((m) => {
      const rs = sung.filter((r) => r.m === m)
      return {
        m,
        n: rs.length,
        hits: rs.filter((r) => Math.abs(r.cents) <= tol).length,
        cents: mean(rs.map((r) => r.cents)),
        meanAbs: mean(rs.map((r) => Math.abs(r.cents))),
      }
    }),
  }
}
