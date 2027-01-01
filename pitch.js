// Hangmagasság-felismerés (YIN algoritmus, de Cheveigné & Kawahara 2002)
// Bemenet: Float32Array időjel. Kimenet: { freq, clarity } vagy null, ha nincs tiszta hang.

export class Yin {
  constructor(bufferSize) {
    this.diff = new Float32Array(bufferSize)
  }

  /**
   * @param {Float32Array} buf  időtartománybeli minták
   * @param {number} sampleRate
   * @param {number} minFreq    legmélyebb keresett frekvencia (Hz)
   * @param {number} maxFreq    legmagasabb keresett frekvencia (Hz)
   * @param {number} threshold  YIN küszöb (0.10–0.20 jó énekhez)
   */
  detect(buf, sampleRate, minFreq, maxFreq, threshold = 0.15) {
    const n = buf.length
    let maxTau = Math.min(Math.floor(sampleRate / minFreq), Math.floor(n / 2))
    const minTau = Math.max(2, Math.floor(sampleRate / maxFreq))
    if (maxTau <= minTau + 2) return null
    const w = n - maxTau
    const d = this.diff

    // 1–2. különbségfüggvény
    for (let tau = 1; tau <= maxTau; tau++) {
      let sum = 0
      for (let j = 0; j < w; j++) {
        const delta = buf[j] - buf[j + tau]
        sum += delta * delta
      }
      d[tau] = sum
    }
    // 3. kumulatív átlaggal normált különbség
    d[0] = 1
    let running = 0
    for (let tau = 1; tau <= maxTau; tau++) {
      running += d[tau]
      d[tau] = running > 0 ? (d[tau] * tau) / running : 1
    }
    // 4. első küszöb alatti völgy (a legkisebb periódus, így elkerüli az oktávhibát lefelé)
    let tau = -1
    for (let t = minTau; t <= maxTau; t++) {
      if (d[t] < threshold) {
        while (t + 1 <= maxTau && d[t + 1] < d[t]) t++
        tau = t
        break
      }
    }
    if (tau === -1) {
      // nincs küszöb alatti völgy: a globális minimumot fogadjuk el, ha elég mély
      let best = minTau
      for (let t = minTau + 1; t <= maxTau; t++) if (d[t] < d[best]) best = t
      if (d[best] > Math.min(0.4, threshold * 2)) return null
      tau = best
    }

    // 5. parabolikus interpoláció
    let better = tau
    if (tau > 1 && tau < maxTau) {
      const a = d[tau - 1], b = d[tau], c = d[tau + 1]
      const den = a + c - 2 * b
      if (den !== 0) better = tau + (a - c) / (2 * den)
    }
    const freq = sampleRate / better
    if (freq < minFreq * 0.97 || freq > maxFreq * 1.03) return null
    return { freq, clarity: 1 - d[tau] }
  }
}

export const freqToMidi = (f, a4 = 440) => 69 + 12 * Math.log2(f / a4)
export const midiToFreq = (m, a4 = 440) => a4 * Math.pow(2, (m - 69) / 12)

export const rmsDb = (buf) => {
  let s = 0
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i]
  return 10 * Math.log10(s / buf.length + 1e-12)
}

// Hangnevek
const NAMES = {
  hu: ['C', 'Cisz', 'D', 'Disz', 'E', 'F', 'Fisz', 'G', 'Gisz', 'A', 'B', 'H'],
  en: ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'],
}
export const noteName = (m, naming = 'hu') => {
  const n = Math.round(m)
  return NAMES[naming][((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1)
}

/**
 * Hangnév → MIDI szám. Elfogadja: A2, H2, Cisz3, Esz3, Asz2, F#3, Bb2, Es3.
 * A „B” magyarul A#/B♭ (46 = B2), angolul a H (47 = B2).
 * Érvénytelen bemenetre null.
 */
const PC = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, h: 11 }
export const parseNote = (s, naming = 'hu') => {
  const r = /^([a-h])(isz|is|#|♯|esz|es|sz|s|b|♭)?(-?\d)$/i.exec(String(s).trim())
  if (!r) return null
  const letter = r[1].toLowerCase()
  let pc = letter === 'b' ? (naming === 'hu' ? 10 : 11) : PC[letter]
  const acc = (r[2] || '').toLowerCase()
  if (['isz', 'is', '#', '♯'].includes(acc)) pc += 1
  else if (acc) pc -= 1
  return (Number(r[3]) + 1) * 12 + pc
}

// Skálák (félhangnyi lépések az alaphangtól)
export const SCALES = {
  major: { label: 'dúr', steps: [0, 2, 4, 5, 7, 9, 11] },
  minor: { label: 'moll (természetes)', steps: [0, 2, 3, 5, 7, 8, 10] },
  harmonic: { label: 'moll (harmonikus)', steps: [0, 2, 3, 5, 7, 8, 11] },
  chromatic: { label: 'kromatikus (minden hang)', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
}

export const inScale = (midi, root, scaleKey) => {
  const rel = (((Math.round(midi) - root) % 12) + 12) % 12
  return SCALES[scaleKey].steps.includes(rel)
}

/** A legközelebbi skálahang (MIDI szám) egy mért hangmagassághoz. */
export const nearestScaleNote = (m, root, scaleKey) => {
  const base = Math.round(m)
  let best = base, bestD = Infinity
  for (let k = base - 2; k <= base + 2; k++) {
    if (!inScale(k, root, scaleKey)) continue
    const dd = Math.abs(m - k)
    if (dd < bestD) {
      bestD = dd
      best = k
    }
  }
  return best
}
