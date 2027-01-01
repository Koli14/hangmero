import { Yin, freqToMidi, midiToFreq, rmsDb, noteName, SCALES, inScale, nearestScaleNote } from './pitch.js'
import { Practice, parseSequence, summarize, sequenceLabel } from './practice.js'
import { parseMusicXML, scoreText, timeline, measureRange, excerptSequence, syllable } from './score.js'
import { Follow, summarizeFollow } from './follow.js'
import {
  JOURNAL_KEY, practiceEntry, followEntry, dailyTrend, exercises, mergeEntries, parseJournal, exportJournal, stripOldest,
} from './journal.js'

// ---------- beállítások ----------
const DEFAULTS = {
  low: 40, high: 60, // E2 – C4 (férfihang)
  root: 9, scale: 'minor', // a-moll
  win: 10, gate: -55, thr: 0.2, a4: 440,
  naming: 'hu', tol: 15, droneVol: 0.12, muteWhileTone: true,
  seq: 'A2 E3', reps: 8, pHold: 1, pPlay: 'first', pBeep: true, pFree: false, // gyakorló mód
  fPart: '', fFrom: 1, fTo: 1, fBpm: 0, fTrans: 0, fCount: 1, fClick: false, fGuide: false, fLoop: false, // dallamkövetés
  autoRec: true, // gyakorlás és dallamkövetés rögzítése
}
const KEY = 'hangmero.v2'
const SCORE_KEY = 'hangmero.score'
const S = { ...DEFAULTS }
try {
  Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}'))
} catch {
  // nincs tároló
}
const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(S))
  } catch {
    // mindegy
  }
}

const $ = (id) => document.getElementById(id)
const ROOT_HU = ['C', 'Cisz/Desz', 'D', 'Disz/Esz', 'E', 'F', 'Fisz', 'G', 'Gisz/Asz', 'A', 'B', 'H']
const ROOT_EN = ['C', 'C#/Db', 'D', 'D#/Eb', 'E', 'F', 'F#', 'G', 'G#/Ab', 'A', 'A#/Bb', 'B']
const nm = (m) => noteName(m, S.naming)
const perfNow = () => performance.now() / 1000
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

// ---------- vezérlők feltöltése ----------
function fillControls() {
  const opts = []
  for (let m = 28; m <= 96; m++) opts.push(`<option value="${m}">${nm(m)}</option>`)
  $('low').innerHTML = opts.join('')
  $('high').innerHTML = opts.join('')
  $('low').value = S.low
  $('high').value = S.high
  const rn = S.naming === 'hu' ? ROOT_HU : ROOT_EN
  $('root').innerHTML = rn.map((n, i) => `<option value="${i}">${n}</option>`).join('')
  $('root').value = S.root
  $('scale').innerHTML = Object.entries(SCALES)
    .map(([k, v]) => `<option value="${k}">${v.label}</option>`)
    .join('')
  $('scale').value = S.scale
  $('win').value = S.win
  $('winV').textContent = S.win
  $('gate').value = S.gate
  $('gateV').textContent = S.gate
  $('thr').value = S.thr
  $('thrV').textContent = S.thr.toFixed(2)
  $('a4').value = S.a4
  $('naming').value = S.naming
  $('tol').value = S.tol
  $('droneVol').value = S.droneVol
  $('muteWhileTone').checked = S.muteWhileTone
  $('autoRec').checked = S.autoRec
  $('seq').value = S.seq
  $('reps').value = S.reps
  $('pHold').value = S.pHold
  $('pPlay').value = S.pPlay
  $('pBeep').checked = S.pBeep
  $('pFree').checked = S.pFree
  freeControls()
  for (const k of ['fFrom', 'fTo', 'fBpm', 'fTrans', 'fCount']) $(k).value = S[k]
  $('fClick').checked = S.fClick
  $('fGuide').checked = S.fGuide
  $('fLoop').checked = S.fLoop
}
fillControls()

function bind(id, key, parse = Number, after) {
  $(id).addEventListener('input', () => {
    const el = $(id)
    S[key] = el.type === 'checkbox' ? el.checked : parse(el.value)
    if (after) after()
    save()
  })
}
const fixRange = (changed) => {
  if (S.high - S.low < 3) {
    if (changed === 'low') S.high = Math.min(96, S.low + 3)
    else S.low = Math.max(28, S.high - 3)
    $('low').value = S.low
    $('high').value = S.high
  }
  if (!sessionActive() && target !== null && (target < S.low || target > S.high)) target = null
  if (droneOn) startDrone()
}
bind('low', 'low', Number, () => fixRange('low'))
bind('high', 'high', Number, () => fixRange('high'))
bind('root', 'root', Number, () => {
  if (droneOn) startDrone()
})
bind('scale', 'scale', String)
bind('win', 'win', Number, () => ($('winV').textContent = S.win))
bind('gate', 'gate', Number, () => ($('gateV').textContent = S.gate))
bind('thr', 'thr', Number, () => ($('thrV').textContent = S.thr.toFixed(2)))
bind('a4', 'a4', Number, () => {
  if (droneOn) startDrone()
})
bind('naming', 'naming', String, () => {
  fillControls()
  renderPractice()
  renderScoreInfo()
})
bind('tol', 'tol', Number)
bind('droneVol', 'droneVol', Number, () => {
  if (droneGain) droneGain.gain.value = S.droneVol
})
bind('muteWhileTone', 'muteWhileTone')
bind('autoRec', 'autoRec')
bind('seq', 'seq', String)
bind('reps', 'reps', Number)
bind('pHold', 'pHold', Number)
bind('pPlay', 'pPlay', String)
bind('pBeep', 'pBeep')
bind('pFree', 'pFree', Boolean, freeControls)
bind('fFrom', 'fFrom', Number, () => renderScoreInfo())
bind('fTo', 'fTo', Number, () => renderScoreInfo())
bind('fBpm', 'fBpm', Number, () => renderScoreInfo())
bind('fTrans', 'fTrans', Number, () => renderScoreInfo())
bind('fCount', 'fCount', Number)
bind('fClick', 'fClick')
bind('fGuide', 'fGuide')
bind('fLoop', 'fLoop', Boolean, () => {
  if (!S.fLoop) clearTimeout(loopTimer)
})
bind('fPart', 'fPart', String, () => loadScore(scoreXml, scoreName, true))

/** Szabad sorrendnél az ismétlésszám és a megszólaltatás nem számít. */
function freeControls() {
  for (const id of ['reps', 'pPlay']) {
    $(id).disabled = S.pFree
    $(id).closest('label').classList.toggle('off', S.pFree)
  }
}

/** Egyszerre csak egy felső panel legyen nyitva. */
function togglePanel(id) {
  const open = !$(id).classList.contains('open')
  for (const p of ['settings', 'practicePanel', 'followPanel']) $(p).classList.toggle('open', open && p === id)
}
$('setBtn').addEventListener('click', () => togglePanel('settings'))
$('practiceBtn').addEventListener('click', () => togglePanel('practicePanel'))
$('followBtn').addEventListener('click', () => togglePanel('followPanel'))

// ---------- hang ----------
let ctx = null
let analyser = null
let input = null // ide kötődik a mikrofon és a fájl; innen megy az elemzőbe és a felvevőbe
let buf = null
let yin = null
let micStream = null
let micSrc = null
let fileSrc = null
let running = false
let paused = false
let pausedAt = 0
let mutedUntil = 0
let target = null
const status = (t) => ($('status').textContent = t)

function ensureCtx() {
  if (!ctx) {
    ctx = new AudioContext()
    analyser = ctx.createAnalyser()
    analyser.fftSize = 4096
    input = ctx.createGain()
    input.connect(analyser)
    buf = new Float32Array(analyser.fftSize)
    yin = new Yin(analyser.fftSize)
  }
  return ctx
}

/** @returns {Promise<boolean>} sikerült-e */
async function startMic() {
  if (!window.isSecureContext) {
    status('A mikrofon csak https-en vagy localhostról működik. Indítsd el a mellékelt szerverrel.')
    return false
  }
  ensureCtx()
  await ctx.resume()
  stopFile()
  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    })
  } catch (e) {
    status(
      e.name === 'NotAllowedError'
        ? 'A böngésző nem kapott engedélyt a mikrofonhoz. Engedélyezd a címsor melletti ikonnál.'
        : `Nem sikerült elérni a mikrofont: ${e.message}`,
    )
    return false
  }
  stopFile() // az engedélykérés alatt elindított fájl ne keveredjen a mikrofonnal
  micSrc = ctx.createMediaStreamSource(micStream)
  micSrc.connect(input)
  running = true
  paused = false
  $('micBtn').textContent = 'Mikrofon leállítása'
  $('micBtn').classList.remove('primary')
  $('pauseBtn').disabled = false
  $('pauseBtn').textContent = 'Szünet'
  const label = micStream.getAudioTracks()[0]?.label || 'mikrofon'
  status(`Figyelek: ${label}`)
  return true
}

function stopMic() {
  if (micSrc) micSrc.disconnect()
  if (micStream) micStream.getTracks().forEach((t) => t.stop())
  micSrc = null
  micStream = null
  running = !!fileSrc
  $('micBtn').textContent = 'Mikrofon indítása'
  $('micBtn').classList.add('primary')
  if (!fileSrc) {
    stopRec()
    $('pauseBtn').disabled = true
    status('Mikrofon leállítva.')
  }
}

$('micBtn').addEventListener('click', () => (micStream ? stopMic() : startMic()))

$('fileBtn').addEventListener('click', () => $('fileIn').click())
$('fileIn').addEventListener('change', async () => {
  const f = $('fileIn').files[0]
  if (!f) return
  ensureCtx()
  await ctx.resume()
  stopReplay()
  stopMic()
  stopFile()
  status(`Betöltés: ${f.name}…`)
  let audio
  try {
    audio = await ctx.decodeAudioData(await f.arrayBuffer())
  } catch {
    status('Ezt a formátumot a böngésző nem tudja lejátszani. Próbáld wav-ként vagy mp3-ként.')
    return
  }
  fileSrc = ctx.createBufferSource()
  fileSrc.buffer = audio
  fileSrc.connect(input)
  fileSrc.connect(ctx.destination)
  fileSrc.onended = () => {
    if (fileSrc) {
      fileSrc = null
      running = !!micStream
      status(`Vége: ${f.name}`)
    }
  }
  fileSrc.start()
  running = true
  paused = false
  $('pauseBtn').disabled = false
  status(`Lejátszás és elemzés: ${f.name} (${audio.duration.toFixed(0)} s)`)
  $('fileIn').value = ''
})
function stopFile() {
  if (!fileSrc) return
  const s = fileSrc
  fileSrc = null
  running = !!micStream
  try {
    s.stop()
  } catch {
    // már állt
  }
  s.disconnect()
}

function togglePause() {
  if (!running) return
  paused = !paused
  if (paused) {
    pausedAt = perfNow()
    ctx.suspend()
    if (rec?.recorder.state === 'recording') rec.recorder.pause()
  } else {
    ctx.resume()
    shiftTime(perfNow() - pausedAt)
    if (rec?.recorder.state === 'paused') rec.recorder.resume()
  }
  $('pauseBtn').textContent = paused ? 'Folytatás' : 'Szünet'
}
$('pauseBtn').addEventListener('click', togglePause)

/** Szünet után minden élő időpont eltolódik, így a görbe, a gyakorlás és a kotta ott folytatódik, ahol megállt. */
function shiftTime(d) {
  for (const p of pts) p.t += d
  lastOutT += d
  if (mutedUntil > pausedAt) mutedUntil += d
  if (seg) {
    seg.start += d
    seg.last += d
  }
  if (practice) practice.shift(d)
  if (follow) follow.t0 += d
  if (rec) rec.t0 += d
}

/** Egy hang (triangle + oktáv-felhang) a megadott AudioContext-időpontban. */
function voice(midi, t0, dur, level, dest) {
  const f = midiToFreq(midi, S.a4)
  const g = ctx.createGain()
  const lp = ctx.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 2500
  const o1 = ctx.createOscillator()
  const o2 = ctx.createOscillator()
  o1.type = 'triangle'
  o1.frequency.value = f
  o2.type = 'sine'
  o2.frequency.value = f * 2
  const g2 = ctx.createGain()
  g2.gain.value = 0.25
  o1.connect(lp)
  o2.connect(g2).connect(lp)
  lp.connect(g).connect(dest)
  g.gain.setValueAtTime(0, t0)
  g.gain.linearRampToValueAtTime(level, t0 + 0.02)
  g.gain.setTargetAtTime(level * 0.63, t0 + 0.05, 0.3)
  g.gain.setTargetAtTime(0, t0 + dur, 0.08)
  o1.start(t0)
  o2.start(t0)
  o1.stop(t0 + dur + 0.6)
  o2.stop(t0 + dur + 0.6)
}

/** Metronóm-kattanás (a hangsúlyos magasabb). */
function click(t0, strong, dest) {
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  o.type = 'square'
  o.frequency.value = strong ? 1760 : 1320
  g.gain.setValueAtTime(strong ? 0.22 : 0.13, t0)
  g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.04)
  o.connect(g).connect(dest)
  o.start(t0)
  o.stop(t0 + 0.05)
}

/** Halk, magas jelzés (a mérési tartományon jóval kívül, így nem zavarja a hangmagasság-mérést). */
function ping() {
  ensureCtx()
  const t0 = ctx.currentTime
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  o.type = 'sine'
  o.frequency.value = 1568
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(0.12, t0 + 0.01)
  g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.25)
  o.connect(g).connect(ctx.destination)
  o.start(t0)
  o.stop(t0 + 0.3)
}

// célhang megszólaltatása
function playTone(midi) {
  ensureCtx()
  ctx.resume()
  const dur = 1.6
  voice(midi, ctx.currentTime, dur, 0.35, ctx.destination)
  if (S.muteWhileTone) mutedUntil = perfNow() + dur + 0.35
}
$('toneBtn').addEventListener('click', () => playTone(target ?? droneNote()))

// bordun: a hangnem alaphangja, a tartomány legmélyebb előfordulása
let droneOn = false
let droneOsc = []
let droneGain = null
const droneNote = () => {
  let n = S.low
  while (((n - S.root) % 12 + 12) % 12) n++
  return n
}
function startDrone() {
  stopDrone(true)
  ensureCtx()
  ctx.resume()
  const f = midiToFreq(droneNote(), S.a4)
  droneGain = ctx.createGain()
  droneGain.gain.value = S.droneVol
  const lp = ctx.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 1200
  const a = ctx.createOscillator()
  a.type = 'sawtooth'
  a.frequency.value = f
  const b = ctx.createOscillator()
  b.type = 'sine'
  b.frequency.value = f * 2
  const bg = ctx.createGain()
  bg.gain.value = 0.5
  a.connect(lp)
  b.connect(bg).connect(lp)
  lp.connect(droneGain).connect(ctx.destination)
  a.start()
  b.start()
  droneOsc = [a, b]
  droneOn = true
  $('droneBtn').classList.add('on')
  $('droneBtn').textContent = `Bordun: ${nm(droneNote())}`
}
function stopDrone(keepState = false) {
  droneOsc.forEach((o) => {
    try {
      o.stop()
    } catch {
      // már állt
    }
  })
  droneOsc = []
  if (!keepState) {
    droneOn = false
    $('droneBtn').classList.remove('on')
    $('droneBtn').textContent = 'Bordun'
  }
}
$('droneBtn').addEventListener('click', () => (droneOn ? stopDrone() : startDrone()))

// ---------- elemzés ----------
const pts = [] // {t, m} m=null ha nincs hang
const recent = [] // utolsó nyers értékek simításhoz
let lastOut = null
let lastOutT = 0
let octCand = 0
const held = []
let seg = null // aktuális kitartott hang

function analyse(now) {
  analyser.getFloatTimeDomainData(buf)
  if (now < mutedUntil) {
    pushPoint(now, null)
    feedPractice(now, null)
    feedFollow(now, null)
    return
  }
  const db = rmsDb(buf)
  let m = null
  if (db > S.gate) {
    const r = yin.detect(buf, ctx.sampleRate, midiToFreq(S.low - 5, S.a4), midiToFreq(S.high + 5, S.a4), S.thr)
    if (r) m = freqToMidi(r.freq, S.a4)
  }
  // ugrásszűrés: kvartnál nagyobb hirtelen ugrást (tipikusan oktávhibát) csak akkor fogadunk el,
  // ha 5 egymás utáni mérés megerősíti
  if (m !== null && lastOut !== null && now - lastOutT < 0.15) {
    if (Math.abs(m - lastOut) > 5) {
      if (++octCand < 5) m = null
      else {
        octCand = 0
        recent.length = 0
      }
    } else octCand = 0
  }
  // medián-simítás az utolsó 5 hangos mérésre (kiszűri az egy-két képkockás tüskéket)
  if (m !== null) {
    recent.push(m)
    if (recent.length > 5) recent.shift()
    const s = [...recent].sort((a, b) => a - b)
    m = s[Math.floor(s.length / 2)]
    lastOut = m
    lastOutT = now
  } else if (now - lastOutT > 0.08) recent.length = 0
  pushPoint(now, m)
  trackHeld(now, m)
  feedPractice(now, m)
  feedFollow(now, m)
}

function pushPoint(now, m) {
  pts.push({ t: now, m })
  while (pts.length && pts[0].t < now - 32) pts.shift()
  if (rec) rec.take.curve.push({ t: now - rec.t0, m })
}

/** Az élő méréshez tartozó viszonyítási hangok (lásd refFor). */
function liveRefs() {
  if (practiceActive()) return practice.notes
  if (followActive()) return follow.refs
  return target !== null ? [target] : []
}

/**
 * Mihez viszonyítunk egy mért hangot: a célhanghoz (gyakorlásnál a hangsor, dallamkövetésnél a részlet
 * bármelyik hangjához), ha 1 félhangon belül van, egyébként a hangnem legközelebbi hangjához.
 * Így egy ugrás után az új hang nem „7 félhanggal magasabb”, hanem a saját hangjához mérődik.
 */
function refFor(m, refs = liveRefs()) {
  let best = null
  let bestD = 1
  for (const n of refs) {
    const d = Math.abs(m - n)
    if (d < bestD) {
      bestD = d
      best = n
    }
  }
  return best ?? nearestScaleNote(m, S.root, S.scale)
}

function trackHeld(now, m) {
  const ref = m === null ? null : refFor(m)
  if (seg && (ref === null ? now - seg.last > 0.12 : ref !== seg.note && now - seg.last > 0.1)) {
    finishSeg()
  }
  if (ref === null) return
  if (!seg || seg.note !== ref) {
    if (!seg) seg = { note: ref, start: now, last: now, vals: [] }
    else return
  }
  seg.last = now
  seg.vals.push((m - ref) * 100)
}
function finishSeg() {
  const s = seg
  seg = null
  const dur = s.last - s.start
  if (dur < 0.35 || s.vals.length < 6) return
  const v = s.vals.slice(Math.floor(s.vals.length * 0.25)).sort((a, b) => a - b) // eleje (bemenet) nélkül
  const med = v[Math.floor(v.length / 2)]
  held.unshift({ note: s.note, cents: med, dur })
  if (held.length > 10) held.pop()
  $('held').innerHTML = held
    .map(
      (h) =>
        `<li><span>${nm(h.note)} · ${fmtS(h.dur)} s</span><span style="color:${colorFor(h.cents)}">${fmtC(h.cents)}</span></li>`,
    )
    .join('')
}

const fmtC = (c) => (c === null || c === undefined ? '–' : `${c > 0.5 ? '+' : c < -0.5 ? '−' : '±'}${Math.abs(Math.round(c))} c`)
const fmtS = (s) => s.toFixed(1).replace('.', ',')
const fmtPct = (x) => `${Math.round(x * 100)}%`
const COL = (() => {
  const cs = getComputedStyle(document.documentElement)
  return Object.fromEntries(['good', 'warn', 'ser', 'crit'].map((k) => [k, cs.getPropertyValue(`--${k}`).trim()]))
})()
function colorFor(c) {
  const a = Math.abs(c)
  return a <= S.tol ? COL.good : a <= 30 ? COL.warn : a <= 50 ? COL.ser : COL.crit
}

/** A megjelenített tartomány kibővítése, hogy a hangok beleférjenek. */
function fitRange(notes) {
  const lo = Math.min(...notes)
  const hi = Math.max(...notes)
  if (lo >= S.low && hi <= S.high) return
  S.low = Math.max(28, Math.min(S.low, lo - 2))
  S.high = Math.min(96, Math.max(S.high, hi + 2))
  $('low').value = S.low
  $('high').value = S.high
  save()
  if (droneOn) startDrone()
}

const sessionActive = () => practiceActive() || followActive()

// ---------- gyakorló mód ----------
let practice = null

function practiceActive() {
  return practice !== null && !practice.done
}

async function startPractice() {
  const { notes, error } = parseSequence(S.seq, S.naming)
  const outside = notes.some((n) => n < 28 || n > 96)
  if (error || outside) {
    $('pErr').textContent = error ?? `A hangoknak ${nm(28)} és ${nm(96)} közé kell esniük.`
    return
  }
  $('pErr').textContent = ''
  const reps = Math.min(50, Math.max(1, Math.round(S.reps) || DEFAULTS.reps))
  const hold = Math.min(5, Math.max(0.3, S.pHold || DEFAULTS.pHold))
  stopReplay()
  closeFollow()
  if (practice) stopPractice(false)
  fitRange(notes)
  practice = new Practice({ notes, reps, hold, tol: S.tol, free: S.pFree })
  practice.title = sequenceLabel(practice.notes, S.naming) + (S.pFree ? ' (szabad sorrend)' : '')
  practice.date = new Date()
  target = practice.current
  renderPractice(
    S.pFree
      ? `Énekeld bármelyiket (${sequenceLabel(practice.notes, S.naming)}), tetszőleges sorrendben és ideig. Befejezés: Esc.`
      : 'Énekeld az első hangot, és tartsd ki.',
  )
  if (!running) await startMic()
  if (!running) renderPractice('Indítsd el a mikrofont (vagy tölts be egy felvételt), és kezdheted.')
  else {
    autoRec('practice', practice.title)
    if (micStream) cue()
  }
}

/** Eredmény a naplóba (egyszer), ha volt kiértékelt hang. */
function savePractice() {
  const p = practice
  if (!p || p.saved || !p.results.length) return
  p.saved = true
  p.entry = practiceEntry(p.toJSON(), { title: p.title, date: p.date, partial: !p.done && !p.free })
  addEntry(p.entry)
}

function stopPractice(withReport = true) {
  savePractice()
  endAutoRec()
  // szabad sorrendnek nincs vége magától: leállításkor jön az eredménytábla
  const report = withReport && practice?.free ? practice.entry : null
  practice = null
  target = null
  renderPractice()
  if (report) showReport(report)
}

/** Megszólaltatja az aktuális hangot, ha a beállítás szerint kell. */
function cue(delay = 0) {
  if (!practiceActive() || practice.free) return
  const n = practice.current
  const play = S.pPlay === 'all' || (S.pPlay === 'first' && practice.idx === 0)
  if (!play) return
  setTimeout(() => {
    if (practiceActive() && practice.current === n) playTone(n)
  }, delay)
}

function feedPractice(now, m) {
  if (!practiceActive()) return
  let msg
  for (const ev of practice.feed(now, m)) {
    if (ev.type === 'ready') {
      if (S.pBeep) ping() // csukott szemmel is tudd, hogy elég volt
      if (practice.free) {
        renderPractice(`Megvan ✓ ${nm(practice.current)}`)
        continue
      }
      const next = practice.notes[practice.idx + 1]
      renderPractice(next === undefined ? 'Megvan ✓ Abbahagyhatod.' : `Megvan ✓ Jöhet: ${nm(next)}`)
    } else if (ev.type === 'note') msg = describe(ev.result)
  }
  if (msg !== undefined) afterAdvance(msg)
  else if (practice.free) target = practice.current // szabad sorrendben a célhang az épp tartott hang
}

function skipNote() {
  if (!practiceActive()) return
  practice.skip()
  afterAdvance('Kihagyva.')
}

function afterAdvance(msg) {
  target = practiceActive() ? practice.current : null
  if (practice.done) {
    savePractice()
    endAutoRec()
  }
  renderPractice(msg)
  cue(400)
}

function describe(r) {
  const settle = r.settle === null ? 'nem ért a tűrésbe' : `${fmtS(r.settle)} s alatt a tűrésben`
  return `${nm(r.note)}: ${fmtC(r.cents)} · érkezés ${fmtC(r.onset)}, ${settle} · lecsúszás ${fmtC(r.drift)}`
}

function renderPractice(msg) {
  $('pBox').hidden = !practice
  if (!practice) return
  const p = practice
  $('pNow').textContent = p.free
    ? `Szabad sorrend · ${p.results.length} kitartott hang`
    : p.done
      ? `Kész: ${p.reps} ismétlés`
      : `${p.rep + 1}/${p.reps}. ismétlés · ${p.idx + 1}/${p.notes.length}. hang: ${nm(p.current)}`
  if (msg !== undefined) $('pMsg').textContent = msg
  $('pSkip').hidden = p.done || p.free
  $('pStop').textContent = p.done ? 'Bezárás' : 'Leállítás'
  $('pReport').hidden = !p.entry
  if (p.done) $('pBar').style.width = '0'
  const dup = new Set(p.notes).size < p.notes.length
  $('pSum').innerHTML = summarize(p.results, p.notes, p.tol)
    .filter((s) => s.n)
    .map((s) => {
      const label = nm(s.note) + (dup ? ` (${s.idx + 1}.)` : '')
      return (
        `<li><div class="row"><b>${label}</b><span style="color:${colorFor(s.cents)}">${fmtC(s.cents)}</span></div>` +
        `<div class="sub">zöld ${s.hits}/${s.n} · szórás ${Math.round(s.spread)} c · érkezés ${fmtC(s.onset)} · lecsúszás ${fmtC(s.drift)}${trendText(s.trend)}</div></li>`
      )
    })
    .join('')
}

const trendText = (tr) =>
  tr === null ? '' : ` · ${tr < -2 ? `javult ${Math.round(-tr)} c-t` : tr > 2 ? `romlott ${Math.round(tr)} c-t` : 'nem változott'}`

function updatePracticeProgress() {
  if (!practiceActive()) return
  const pr = practice.progress
  const f = pr ? Math.min(1, pr.held / practice.hold) : 0
  $('pBar').style.width = `${f * 100}%`
  $('pBar').classList.toggle('full', f >= 1)
}

$('pStart').addEventListener('click', startPractice)
$('pSkip').addEventListener('click', skipNote)
$('pStop').addEventListener('click', stopPractice)
$('pReport').addEventListener('click', () => practice?.entry && showReport(practice.entry))

// ---------- kotta és dallamkövetés ----------
let score = null
let scoreXml = ''
let scoreName = ''
let follow = null // { tl, ev, t0, refs, gain, events, next, title, from, to, date, finished, entry }

const followActive = () => follow !== null && !follow.finished

function loadScore(xml, name, keepRange = false) {
  const sc = parseMusicXML(xml, S.fPart || undefined)
  score = sc
  scoreXml = xml
  scoreName = name
  if (!keepRange) {
    const { last } = measureRange(sc)
    const firstSung = sc.order.map((i) => sc.measures[i]).find((ms) => ms.notes.length)
    S.fFrom = firstSung ? firstSung.num : measureRange(sc).first
    S.fTo = last
    S.fBpm = Math.round(sc.bpm)
    S.fPart = sc.part
    for (const k of ['fFrom', 'fTo', 'fBpm']) $(k).value = S[k]
    save()
  }
  renderScoreInfo()
}

function storeScore() {
  try {
    localStorage.setItem(SCORE_KEY, JSON.stringify({ name: scoreName, xml: scoreXml }))
  } catch {
    // túl nagy kotta: csak erre a munkamenetre marad meg
  }
}

/** A beállított részlet idővonala (vagy null, ha nincs kotta). */
function buildTimeline() {
  if (!score) return null
  const from = Math.min(S.fFrom, S.fTo)
  const to = Math.max(S.fFrom, S.fTo)
  return timeline(score, { from, to, bpm: S.fBpm > 0 ? S.fBpm : undefined, transpose: Math.round(S.fTrans) || 0 })
}

const scoreTitle = () => score?.title || scoreName.replace(/\.(musicxml|xml|mxl)$/i, '')

function renderScoreInfo() {
  if (!score) {
    $('scoreInfo').textContent = 'Nincs betöltött kotta (MusicXML: .musicxml, .xml vagy .mxl).'
    $('partL').hidden = true
    return
  }
  $('partL').hidden = score.parts.length < 2
  $('fPart').innerHTML = score.parts.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')
  $('fPart').value = score.part
  const { first, last } = measureRange(score)
  $('fFrom').min = $('fTo').min = first
  $('fFrom').max = $('fTo').max = last
  const tl = buildTimeline()
  const ms = tl.notes.map((n) => n.m)
  const range = ms.length ? ` · ${nm(Math.min(...ms))}–${nm(Math.max(...ms))}` : ''
  const who = score.composer ? ` – ${score.composer}` : ''
  $('scoreInfo').textContent =
    `${scoreTitle()}${who} · ${first}–${last}. ütem · a részletben ${tl.notes.length} hang${range} · ${fmtTime(tl.end)}`
}

const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

$('scoreBtn').addEventListener('click', () => $('scoreIn').click())
$('scoreIn').addEventListener('change', async () => {
  const f = $('scoreIn').files[0]
  $('scoreIn').value = ''
  if (!f) return
  $('fErr').textContent = ''
  try {
    const xml = await scoreText(new Uint8Array(await f.arrayBuffer()))
    S.fPart = ''
    loadScore(xml, f.name)
    storeScore()
  } catch (e) {
    $('fErr').textContent = `Nem sikerült betölteni: ${e.message}`
  }
})

let loopTimer = 0 // ismétlésnél a következő kör indítása
let nextRound = 1 // ismétlésnél hányadik kör jön

async function startFollow() {
  clearTimeout(loopTimer)
  const err = (t) => ($('fErr').textContent = t)
  err('')
  if (!score) return err('Előbb tölts be egy kottát (MusicXML).')
  const tl = buildTimeline()
  if (!tl.notes.length) return err('A kiválasztott ütemekben nincs énekelhető hang.')
  if (tl.notes.some((n) => n.m < 28 || n.m > 96)) return err('A részlet kilóg a kezelt hangterjedelemből; transzponáld.')
  stopReplay()
  if (practice) stopPractice(false)
  const prev = follow?.roundMsg ?? ''
  closeFollow()
  fitRange(tl.notes.map((n) => n.m))
  if (!running) await startMic()
  if (!running) return err('Indítsd el a mikrofont (vagy tölts be egy felvételt), és kezdheted.')
  ensureCtx()
  await ctx.resume()
  const bars = Math.max(0, Math.round(S.fCount) || 0)
  const countIn = bars * tl.beatsPerBar * tl.beatSec
  const events = []
  for (let k = 0; k < bars * tl.beatsPerBar; k++) {
    events.push({ t: -countIn + k * tl.beatSec, strong: k % tl.beatsPerBar === 0 })
  }
  // a metronóm és a vezérdallam mindig beütemeződik, a kapcsolójuk menet közben is érvényes (scheduleFollow)
  for (const b of tl.beats) events.push({ t: b.t, strong: b.strong, opt: 'fClick' })
  for (const n of tl.notes) events.push({ t: n.t, m: n.m, dur: n.dur, opt: 'fGuide' })
  events.sort((a, b) => a.t - b.t)
  const gain = ctx.createGain()
  gain.connect(ctx.destination)
  const from = Math.min(S.fFrom, S.fTo)
  const to = Math.max(S.fFrom, S.fTo)
  follow = {
    tl,
    ev: new Follow(tl.notes, { tol: S.tol }),
    t0: perfNow() + 0.3 + countIn,
    refs: [...new Set(tl.notes.map((n) => n.m))],
    gain,
    events,
    next: 0,
    title: scoreTitle(),
    from,
    to,
    transpose: Math.round(S.fTrans) || 0,
    date: new Date(),
    finished: false,
    entry: null,
    shown: '',
    round: nextRound,
    roundMsg: '',
  }
  nextRound = 1
  target = null
  autoRec('follow', `${follow.title} (${from}–${to}. ütem)`)
  const hint = countIn > 0 ? 'Figyeld a beszámolást.' : ''
  renderFollow(prev ? `Előző kör: ${prev}. ${hint}` : hint)
}

/** Kattanások és vezérdallam ütemezése kis előretekintéssel (így a szünet is működik). */
function scheduleFollow(now) {
  const f = follow
  const ahead = now + 0.25
  while (f.next < f.events.length && f.t0 + f.events[f.next].t < ahead) {
    const e = f.events[f.next++]
    const at = ctx.currentTime + (f.t0 + e.t - now)
    if (at < ctx.currentTime - 0.03) continue
    const when = Math.max(at, ctx.currentTime)
    if (e.opt && !S[e.opt]) continue
    if (e.m === undefined) click(when, e.strong, f.gain)
    else voice(e.m, when, Math.max(0.08, e.dur * 0.92), 0.2, f.gain)
  }
}

function feedFollow(now, m) {
  if (!followActive()) return
  for (const ev of follow.ev.feed(now - follow.t0, m)) {
    if (ev.type === 'note') {
      const n = follow.tl.notes[ev.i]
      const r = ev.result
      const word = n.lyric ? ` „${syllable(n)}”` : ''
      renderFollow(`${nm(n.m)}${word}: ${r.status === 'miss' ? 'nem szólt' : fmtC(r.cents)}`)
    } else if (ev.type === 'done') finishFollow(false)
  }
}

/** Vége (vagy leállítás): kiértékelés, napló, felvétel lezárása, eredménytábla. */
function finishFollow(early) {
  const f = follow
  if (!f || f.finished) return
  if (early) f.ev.stop(perfNow() - f.t0)
  f.finished = true
  f.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.03)
  setTimeout(() => f.gain.disconnect(), 400)
  target = null
  const results = f.ev.results
  // ha semmi sem szólt (pl. nem ment a mikrofon), nem kerül a naplóba
  if (results.some((r) => r.cents !== null)) {
    f.entry = followEntry(
      { title: f.title, from: f.from, to: f.to, bpm: f.tl.bpm, transpose: f.transpose, tol: S.tol, results, total: f.tl.notes.length },
      { date: f.date, partial: early && results.length < f.tl.notes.length },
    )
    addEntry(f.entry)
  }
  endAutoRec()
  if (f.entry) {
    const st = f.entry.stats
    const pct = st.n ? ` (${fmtPct(st.hits / st.n)})` : ''
    const abs = st.meanAbs !== null && st.meanAbs !== undefined ? `, átl. ${Math.round(st.meanAbs)} c` : ''
    f.roundMsg = `${st.hits}/${st.n} találat${pct}${abs}`
  }
  if (!early && S.fLoop) {
    // ismétlés: nincs eredményablak, a következő kör az aktuális beállításokkal indul
    renderFollow(`${f.round}. kör${f.roundMsg ? `: ${f.roundMsg}` : ''}. A következő kör indul…`)
    loopTimer = setTimeout(() => {
      if (follow !== f || paused) return
      nextRound = f.round + 1
      startFollow()
    }, 1200)
    return
  }
  renderFollow(f.entry ? `Kész: ${f.roundMsg}. Az eredménytábla az „Eredmény” gombbal újra megnyitható.` : 'Leállítva, nem hallottam éneket.')
  if (f.entry && !early) showReport(f.entry)
}

/** A dallamkövetés bezárása (ha még fut, előbb leállítja). */
function closeFollow() {
  clearTimeout(loopTimer)
  if (!follow) return
  finishFollow(true)
  follow = null
  renderFollow()
}

function renderFollow(msg) {
  $('fBox').hidden = !follow
  if (!follow) {
    $('fStart').textContent = 'Indítás'
    return
  }
  const f = follow
  const rs = f.ev.results
  const sum = summarizeFollow(rs, S.tol)
  $('fTitle').textContent = `${f.title} · ${f.from}–${f.to}. ütem`
  $('fStat').textContent = rs.length
    ? `${rs.length}/${f.tl.notes.length} hang · találat ${sum.hits} (${fmtPct(sum.hits / rs.length)})` +
      (sum.sung ? ` · átl. eltérés ${Math.round(sum.meanAbs)} c` : '')
    : `${f.tl.notes.length} hang · ♩ = ${Math.round(f.tl.bpm)}`
  if (msg !== undefined) $('fMsg').textContent = msg
  $('fStop').textContent = f.finished ? 'Bezárás' : 'Leállítás'
  $('fStart').textContent = f.finished ? 'Indítás' : 'Újrakezdés'
  $('fReport').hidden = !f.entry
  if (f.finished) {
    $('fNow').textContent = 'Kész'
    $('fBar').style.width = '0'
  }
}

/** Képkockánként: ütemezés, aktuális célhang, beszámolás / ütemszám, haladásjelző. */
function updateFollow(now) {
  if (!followActive()) return
  const f = follow
  if (!paused) scheduleFollow(now)
  const tt = now - f.t0
  const i = f.ev.at(tt)
  target = i < 0 ? null : f.tl.notes[i].m
  let label
  if (tt < 0) label = `Beszámolás: ${Math.ceil(-tt / f.tl.beatSec)}`
  else {
    let num = f.tl.bars[0]?.num
    for (const b of f.tl.bars) if (b.t <= tt) num = b.num
    label = `${num}. ütem`
  }
  if (label !== f.shown) {
    $('fNow').textContent = label
    f.shown = label
  }
  $('fBar').style.width = `${Math.max(0, Math.min(1, tt / f.tl.end)) * 100}%`
}

$('fStart').addEventListener('click', startFollow)
$('fAgain').addEventListener('click', startFollow)
$('fStop').addEventListener('click', () => {
  clearTimeout(loopTimer)
  followActive() ? finishFollow(true) : closeFollow()
})
$('fReport').addEventListener('click', () => follow?.entry && showReport(follow.entry))
$('fToPractice').addEventListener('click', () => {
  const tl = buildTimeline()
  if (!tl?.notes.length) {
    $('fErr').textContent = score ? 'A kiválasztott ütemekben nincs hang.' : 'Előbb tölts be egy kottát (MusicXML).'
    return
  }
  S.seq = excerptSequence(tl.notes, S.naming)
  $('seq').value = S.seq
  save()
  togglePanel('practicePanel')
  $('seq').focus()
})

// ---------- felvétel és visszajátszás ----------
let rec = null // { recorder, chunks, t0, take, auto, lastTarget }
let recDest = null
let replay = null // { take }
const takes = []

const REC_TYPES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm']

/** A folyamatban lévő gyakorlás vagy dallamkövetés adatai a felvételhez (a visszajátszott képhez). */
function attachSession(r) {
  if (followActive()) {
    r.take.follow = { notes: follow.tl.notes, bars: follow.tl.bars, res: follow.ev.res, off: follow.t0 - r.t0 }
  }
  if (practiceActive()) r.take.practiceNotes = practice.notes
}

async function startRec(kind = 'free', title = 'Szabad éneklés', auto = false) {
  if (rec) return false
  if (typeof MediaRecorder === 'undefined') {
    status('Ez a böngésző nem tud hangot rögzíteni (MediaRecorder).')
    return false
  }
  if (!running) await startMic()
  if (!running) return false
  ensureCtx()
  if (!recDest) {
    recDest = ctx.createMediaStreamDestination()
    input.connect(recDest)
  }
  const mime = REC_TYPES.find((t) => MediaRecorder.isTypeSupported(t))
  const recorder = new MediaRecorder(recDest.stream, mime ? { mimeType: mime } : undefined)
  const take = { id: Date.now(), kind, title, date: new Date(), curve: [], targets: [], follow: null, practiceNotes: null, dur: 0 }
  const r = { recorder, chunks: [], t0: perfNow(), take, auto, lastTarget: undefined }
  recorder.ondataavailable = (e) => {
    if (e.data.size) r.chunks.push(e.data)
  }
  recorder.onstop = () => {
    take.blob = new Blob(r.chunks, { type: recorder.mimeType || mime || 'audio/webm' })
    take.url = URL.createObjectURL(take.blob)
    takes.unshift(take)
    while (takes.length > 20) URL.revokeObjectURL(takes.pop().url)
    renderTakes()
  }
  recorder.start(1000)
  if (paused) recorder.pause()
  rec = r
  attachSession(r)
  renderRecBtn()
  return true
}

function stopRec() {
  if (!rec) return
  const r = rec
  rec = null
  r.take.dur = (paused ? pausedAt : perfNow()) - r.t0
  if (r.recorder.state !== 'inactive') r.recorder.stop()
  renderRecBtn()
}

/** Gyakorlás / dallamkövetés automatikus rögzítése (ha be van kapcsolva és nem fut már felvétel). */
function autoRec(kind, title) {
  if (S.autoRec && !rec) startRec(kind, title, true)
  else if (rec) attachSession(rec)
}
function endAutoRec() {
  if (rec?.auto) stopRec()
}

let recShown = ''
function renderRecBtn(now = perfNow()) {
  const label = rec ? `⏹ Felvétel ${fmtTime(Math.max(0, (paused ? pausedAt : now) - rec.t0))}` : '⏺ Felvétel'
  if (label === recShown) return
  recShown = label
  $('recBtn').textContent = label
  $('recBtn').classList.toggle('rec', !!rec)
}
$('recBtn').addEventListener('click', () => (rec ? stopRec() : startRec()))

const fileStamp = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}-` +
  `${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`
const extOf = (type) => (type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : 'webm')
const timeOf = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

function renderTakes() {
  $('takesBox').hidden = !takes.length
  $('takes').innerHTML = takes
    .map((tk) => {
      const playing = replay?.take === tk
      return (
        `<li class="${playing ? 'on' : ''}"><div class="row"><b title="${esc(tk.title)}">${esc(tk.title)}</b><span>${timeOf(tk.date)} · ${fmtTime(tk.dur)}</span></div>` +
        `<div class="grp"><button data-play="${tk.id}"${tk.blob.size ? '' : ' disabled title="Üres felvétel"'}>${playing ? 'Élő kép' : '▶ Lejátszás'}</button>` +
        `<a class="btn" download="hangmero-${fileStamp(tk.date)}.${extOf(tk.blob.type)}" href="${tk.url}">Letöltés</a>` +
        `<button data-del="${tk.id}" title="Felvétel törlése">✕</button></div></li>`
      )
    })
    .join('')
}
$('takes').addEventListener('click', (e) => {
  const b = e.target.closest('button')
  if (!b) return
  const tk = takes.find((x) => String(x.id) === (b.dataset.play ?? b.dataset.del))
  if (!tk) return
  if (b.dataset.del) {
    if (replay?.take === tk) stopReplay()
    URL.revokeObjectURL(tk.url)
    takes.splice(takes.indexOf(tk), 1)
    renderTakes()
  } else if (replay?.take === tk) stopReplay()
  else playTake(tk)
})

function playTake(tk) {
  if (sessionActive()) {
    status('Visszajátszás előtt állítsd le a gyakorlást vagy a dallamkövetést.')
    return
  }
  if (rec) stopRec()
  replay = { take: tk }
  const a = $('player')
  a.src = tk.url
  a.hidden = false
  a.play().catch(() => status('Ezt a felvételt a böngésző nem tudja lejátszani.'))
  $('replayNote').hidden = false
  renderTakes()
}

function stopReplay() {
  if (!replay) return
  replay = null
  const a = $('player')
  a.pause()
  a.hidden = true
  $('replayNote').hidden = true
  renderTakes()
}

// ---------- napló ----------
let journal = []
try {
  journal = parseJournal(localStorage.getItem(JOURNAL_KEY) || '[]')
} catch {
  journal = []
}

/** Mentés; ha betelt a tárhely, a legrégebbi bejegyzések hangonkénti részletei törlődnek. */
function saveJournal() {
  let list = journal
  for (;;) {
    try {
      localStorage.setItem(JOURNAL_KEY, JSON.stringify(list))
      journal = list
      return true
    } catch {
      list = stripOldest(list)
      if (!list) {
        status('A naplót nem sikerült menteni (betelt a tárhely). Exportáld JSON-ba, és törölj régi bejegyzéseket.')
        return false
      }
    }
  }
}
function addEntry(e) {
  journal.push(e)
  saveJournal()
  if ($('logDlg').open) renderLog()
}

const fmtDate = (iso) => {
  const d = new Date(iso)
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}. ${timeOf(d)}`
}
const KIND = { practice: 'Gyakorlás', follow: 'Dallam' }

function renderLog() {
  const sel = $('logKey')
  const keep = sel.value
  const ex = exercises(journal)
  sel.innerHTML =
    `<option value="">Mind (${journal.length})</option>` +
    ex.map((x) => `<option value="${esc(x.key)}">${KIND[x.kind]}: ${esc(x.title)} (${x.count})</option>`).join('')
  sel.value = ex.some((x) => x.key === keep) ? keep : ''
  const key = sel.value || null
  const list = journal.filter((e) => !key || e.key === key).sort((a, b) => b.date.localeCompare(a.date))
  const days = dailyTrend(journal, key)
  $('logEmpty').hidden = journal.length > 0
  $('logBody').hidden = !journal.length
  charts = [
    { cv: $('chartAbs'), days, val: (d) => d.meanAbs, fmt: (v) => `${Math.round(v)} c`, min: 0, max: null },
    { cv: $('chartHit'), days, val: (d) => d.hitRate * 100, fmt: (v) => `${Math.round(v)}%`, min: 0, max: 100 },
  ]
  for (const c of charts) drawChart(c)
  $('logRows').innerHTML = list
    .map((e) => {
      const s = e.stats
      return (
        `<tr><td>${fmtDate(e.date)}</td><td>${KIND[e.kind]}</td><td>${esc(e.title)}${e.partial ? ' <span class="mute">(félbehagyva)</span>' : ''}</td>` +
        `<td class="num">${s.n}</td><td class="num">${s.n ? `${s.hits} (${fmtPct(s.hits / s.n)})` : '–'}</td>` +
        `<td class="num">${s.meanAbs === null ? '–' : `${Math.round(s.meanAbs)} c`}</td><td class="num">${fmtC(s.bias)}</td>` +
        `<td class="act"><button data-show="${e.id}">Részletek</button><button data-del="${e.id}" title="Bejegyzés törlése">✕</button></td></tr>`
      )
    })
    .join('')
}

$('logBtn').addEventListener('click', () => {
  $('logDlg').showModal()
  renderLog()
})
$('logKey').addEventListener('change', renderLog)
$('logRows').addEventListener('click', (e) => {
  const b = e.target.closest('button')
  if (!b) return
  const entry = journal.find((x) => x.id === (b.dataset.show ?? b.dataset.del))
  if (!entry) return
  if (b.dataset.show) showReport(entry)
  else {
    journal = journal.filter((x) => x !== entry)
    saveJournal()
    renderLog()
  }
})
$('logExport').addEventListener('click', () => {
  const blob = new Blob([exportJournal(journal)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `hangmero-naplo-${fileStamp(new Date())}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
})
$('logImportBtn').addEventListener('click', () => $('logImport').click())
$('logImport').addEventListener('change', async () => {
  const f = $('logImport').files[0]
  $('logImport').value = ''
  if (!f) return
  try {
    const incoming = parseJournal(await f.text())
    const before = journal.length
    journal = mergeEntries(journal, incoming)
    saveJournal()
    $('logMsg').textContent = `Importálva: ${journal.length - before} új bejegyzés (${incoming.length} a fájlban).`
  } catch (e) {
    $('logMsg').textContent = e.message
  }
  renderLog()
})
$('logClear').addEventListener('click', () => {
  if (!journal.length || !confirm('Biztosan törlöd a teljes naplót? Előtte érdemes exportálni.')) return
  journal = []
  saveJournal()
  renderLog()
})
for (const b of document.querySelectorAll('[data-close]')) b.addEventListener('click', () => b.closest('dialog').close())

// napi trend: két külön kis grafikon (eltérés és találati arány), egy-egy tengellyel
let charts = []
function drawChart(c, hover = -1) {
  const { cv, days, val, fmt } = c
  const dpr = window.devicePixelRatio || 1
  const w = cv.clientWidth
  const h = cv.clientHeight
  cv.width = Math.round(w * dpr)
  cv.height = Math.round(h * dpr)
  const x2d = cv.getContext('2d')
  x2d.setTransform(dpr, 0, 0, dpr, 0, 0)
  x2d.clearRect(0, 0, w, h)
  const L = 40
  const R = 14
  const T = 10
  const B = 22
  const vals = days.map(val)
  const top = c.max ?? Math.max(10, Math.ceil((Math.max(...vals, 0) * 1.15) / 10) * 10)
  const dayN = days.map((d) => Date.parse(`${d.day}T12:00:00`) / 864e5)
  const d0 = dayN[0]
  const span = Math.max(1, dayN[dayN.length - 1] - d0)
  const xOf = (i) => (days.length === 1 ? (L + w - R) / 2 : L + ((dayN[i] - d0) / span) * (w - L - R))
  const yOf = (v) => T + (1 - (v - c.min) / (top - c.min)) * (h - T - B)
  x2d.font = '11px system-ui'
  x2d.textBaseline = 'middle'
  x2d.textAlign = 'right'
  for (let k = 0; k <= 4; k++) {
    const v = c.min + ((top - c.min) * k) / 4
    const y = Math.round(yOf(v)) + 0.5
    x2d.strokeStyle = '#262b35'
    x2d.lineWidth = 1
    x2d.beginPath()
    x2d.moveTo(L, y)
    x2d.lineTo(w - R, y)
    x2d.stroke()
    x2d.fillStyle = '#8a91a0'
    x2d.fillText(fmt(v), L - 6, y)
  }
  if (!days.length) {
    x2d.textAlign = 'center'
    x2d.fillText('Még nincs adat', (L + w - R) / 2, h / 2)
    c.pts = []
    return
  }
  x2d.textAlign = 'center'
  x2d.textBaseline = 'alphabetic'
  const dl = (i) => days[i].day.slice(5).replace('-', '.') + '.'
  x2d.fillText(dl(0), Math.max(L + 16, xOf(0)), h - 6)
  if (days.length > 1) x2d.fillText(dl(days.length - 1), Math.min(w - R - 16, xOf(days.length - 1)), h - 6)
  c.pts = days.map((d, i) => ({ x: xOf(i), y: yOf(vals[i]) }))
  if (hover >= 0) {
    x2d.strokeStyle = '#4b5263'
    x2d.beginPath()
    x2d.moveTo(c.pts[hover].x, T)
    x2d.lineTo(c.pts[hover].x, h - B)
    x2d.stroke()
  }
  x2d.strokeStyle = '#60a5fa'
  x2d.lineWidth = 2
  x2d.lineJoin = 'round'
  x2d.beginPath()
  c.pts.forEach((p, i) => (i ? x2d.lineTo(p.x, p.y) : x2d.moveTo(p.x, p.y)))
  x2d.stroke()
  for (const [i, p] of c.pts.entries()) {
    x2d.fillStyle = '#171a21'
    x2d.beginPath()
    x2d.arc(p.x, p.y, i === hover ? 7 : 6, 0, Math.PI * 2)
    x2d.fill()
    x2d.fillStyle = '#60a5fa'
    x2d.beginPath()
    x2d.arc(p.x, p.y, i === hover ? 5 : 4, 0, Math.PI * 2)
    x2d.fill()
  }
}
function chartHover(e) {
  const c = charts.find((x) => x.cv === e.currentTarget)
  if (!c?.pts?.length) return
  const r = c.cv.getBoundingClientRect()
  const mx = e.clientX - r.left
  let i = 0
  for (let k = 1; k < c.pts.length; k++) if (Math.abs(c.pts[k].x - mx) < Math.abs(c.pts[i].x - mx)) i = k
  drawChart(c, i)
  const d = c.days[i]
  const tip = $('chartTip')
  tip.innerHTML =
    `<b>${d.day.replaceAll('-', '.')}.</b><br>${c.fmt(c.val(d))} · ${d.sessions} alkalom, ${d.n} hang` +
    `<br>találat ${fmtPct(d.hitRate)}, átl. eltérés ${Math.round(d.meanAbs)} c`
  tip.hidden = false
  const dr = $('logDlg').getBoundingClientRect()
  tip.style.left = `${r.left - dr.left + c.pts[i].x + 12}px`
  tip.style.top = `${r.top - dr.top + $('logDlg').scrollTop + c.pts[i].y - 10}px`
}
for (const id of ['chartAbs', 'chartHit']) {
  $(id).addEventListener('mousemove', chartHover)
  $(id).addEventListener('mouseleave', () => {
    $('chartTip').hidden = true
    const c = charts.find((x) => x.cv === $(id))
    if (c) drawChart(c)
  })
}

// ---------- eredménytábla ----------
function tile(label, value, sub = '') {
  return `<div class="tile"><span>${label}</span><b>${value}</b>${sub ? `<span>${sub}</span>` : ''}</div>`
}
const biasText = (b) => (b === null ? '' : b < -5 ? 'általában mélyen' : b > 5 ? 'általában magasan' : 'nincs irány')

function showReport(entry) {
  const s = entry.stats
  const d = entry.detail
  $('repTitle').textContent = `${KIND[entry.kind]}: ${entry.title}`
  let meta = fmtDate(entry.date)
  if (entry.partial) meta += ' · félbehagyva'
  if (d && entry.kind === 'follow') meta += ` · ♩ = ${d.bpm} · ${s.n}/${d.total} hang kiértékelve`
  if (d && entry.kind === 'practice') meta += d.free ? ` · szabad sorrend, ${fmtS(d.hold)} s kitartás` : ` · ${d.reps} ismétlés, ${fmtS(d.hold)} s kitartás`
  $('repMeta').textContent = `${meta} · tűrés ±${entry.tol} c`
  const tiles = [
    tile('Tűrésen belül', s.n ? fmtPct(s.hits / s.n) : '–', `${s.hits}/${s.n} hang`),
    tile('Átlagos eltérés', s.meanAbs === null ? '–' : `${Math.round(s.meanAbs)} c`, 'abszolút érték'),
    tile('Tendencia', fmtC(s.bias), biasText(s.bias)),
    tile('Szórás', s.spread === null ? '–' : `${Math.round(s.spread)} c`, 'hangon belül, átlag'),
  ]
  let body = ''
  if (!d) body = '<p class="hint">A hangonkénti adatok helyhiány miatt törlődtek, csak az összesítés maradt meg.</p>'
  else if (entry.kind === 'follow') {
    const sum = summarizeFollow(d.notes, entry.tol)
    tiles.push(tile('Kimaradt', `${s.n ? d.notes.length - sum.sung : 0}`, 'nem szólt hang'), tile('Hangos arány', fmtPct(sum.voiced ?? 0), 'a hangok idejéből'))
    body =
      '<h3>Hangmagasságonként</h3><div class="scroll short"><table class="data"><thead><tr><th>Hang</th><th class="num">Db</th><th class="num">Találat</th><th class="num">Átlag</th><th class="num">Átl. abs.</th></tr></thead><tbody>' +
      sum.byPitch
        .map((p) => `<tr><td>${nm(p.m)}</td><td class="num">${p.n}</td><td class="num">${p.hits}</td><td class="num" style="color:${colorFor(p.cents)}">${fmtC(p.cents)}</td><td class="num">${Math.round(p.meanAbs)} c</td></tr>`)
        .join('') +
      '</tbody></table></div><h3>Hangonként</h3><div class="scroll"><table class="data"><thead><tr><th class="num">#</th><th class="num">Ütem</th><th>Szöveg</th><th>Hang</th><th class="num">Eltérés</th><th class="num">Szórás</th><th class="num">Beérkezés</th><th class="num">Hangos</th></tr></thead><tbody>' +
      d.notes
        .map((n, k) => {
          const c = n.cents === null ? '<span class="mute">nem szólt</span>' : `<span style="color:${colorFor(n.cents)}">${fmtC(n.cents)}</span>`
          return `<tr><td class="num">${(n.i ?? k) + 1}</td><td class="num">${n.measure}</td><td>${esc(syllable(n))}</td><td>${nm(n.m)}</td>` +
            `<td class="num">${c}</td><td class="num">${n.spread === null ? '–' : `${Math.round(n.spread)} c`}</td>` +
            `<td class="num">${n.arrive === null ? '–' : `${fmtS(n.arrive)} s`}</td><td class="num">${fmtPct(n.voiced)}</td></tr>`
        })
        .join('') +
      '</tbody></table></div>' +
      '<p class="hint">Eltérés: medián a hang eleje (beérkezés) nélkül. Beérkezés: a hang kezdetétől mennyi idő múlva kerültél ±50 centen belülre.</p>'
  } else {
    const dup = new Set(d.notes).size < d.notes.length
    body =
      '<h3>Hangonként</h3><div class="scroll"><table class="data"><thead><tr><th>Hang</th><th class="num">Kísérlet</th><th class="num">Zöld</th><th class="num">Átlag</th><th class="num">Szórás</th><th class="num">Érkezés</th><th class="num">Lecsúszás</th><th>Trend</th></tr></thead><tbody>' +
      summarize(d.results, d.notes, entry.tol)
        .filter((x) => x.n)
        .map((x) => `<tr><td>${nm(x.note)}${dup ? ` (${x.idx + 1}.)` : ''}</td><td class="num">${x.n}</td><td class="num">${x.hits}</td>` +
          `<td class="num" style="color:${colorFor(x.cents)}">${fmtC(x.cents)}</td><td class="num">${Math.round(x.spread)} c</td>` +
          `<td class="num">${fmtC(x.onset)}</td><td class="num">${fmtC(x.drift)}</td><td>${trendText(x.trend).slice(3) || '–'}</td></tr>`)
        .join('') +
      '</tbody></table></div>'
  }
  $('repTiles').innerHTML = tiles.join('')
  $('repBody').innerHTML = body
  if (!$('repDlg').open) $('repDlg').showModal()
}

// ---------- kirajzolás ----------
const cv = $('plot')
const g = cv.getContext('2d')
let W = 0
let H = 0
let DPR = 1
const GUT = 58
const BOT = 22
const TOP = 8
const NOW_FRAC = 0.65 // dallamkövetésnél itt a „most” vonal, jobbra a kotta következő hangjai
new ResizeObserver(() => {
  DPR = window.devicePixelRatio || 1
  W = cv.clientWidth
  H = cv.clientHeight
  cv.width = Math.round(W * DPR)
  cv.height = Math.round(H * DPR)
}).observe(cv)

const yOf = (m) => TOP + ((S.high + 0.5 - m) / (S.high - S.low + 1)) * (H - TOP - BOT)
const mOf = (y) => S.high + 0.5 - ((y - TOP) / (H - TOP - BOT)) * (S.high - S.low + 1)

/** Utolsó index, amelynek ideje ≤ t (-1, ha nincs ilyen). */
function idxAt(arr, t) {
  let lo = 0
  let hi = arr.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (arr[mid].t <= t) {
      ans = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return ans
}

/** Mit rajzolunk: az élő mérést vagy egy felvétel visszajátszását. */
function currentView(now) {
  if (replay) {
    const tk = replay.take
    const t = $('player').currentTime
    const ti = idxAt(tk.targets, t)
    const tgt = ti < 0 ? null : tk.targets[ti].m
    let score = null
    if (tk.follow) {
      const f = tk.follow
      const fi = f.notes.findIndex((n) => t - f.off < n.t + n.dur)
      score = { ...f, cur: fi >= 0 && t - f.off >= f.notes[fi].t - 0.6 ? fi : -1 }
    }
    const refs = tk.practiceNotes ?? (tk.follow ? [...new Set(tk.follow.notes.map((n) => n.m))] : tgt !== null ? [tgt] : [])
    const sc = score && score.cur >= 0 ? score.notes[score.cur].m : tgt
    return { now: t, pts: tk.curve, target: sc, refs, faint: tk.practiceNotes ?? [], score, replay: true }
  }
  const score = follow
    ? { notes: follow.tl.notes, bars: follow.tl.bars, res: follow.ev.res, off: follow.t0, cur: followActive() ? follow.ev.at(now - follow.t0) : -1 }
    : null
  return { now, pts, target, refs: liveRefs(), faint: practiceActive() ? practice.notes : [], score, replay: false }
}

function draw(v) {
  const now = v.now
  g.setTransform(DPR, 0, 0, DPR, 0, 0)
  g.fillStyle = '#0f1115'
  g.fillRect(0, 0, W, H)
  const rowH = (H - TOP - BOT) / (S.high - S.low + 1)
  const plotW = W - GUT
  const xNow = GUT + plotW * (v.score ? NOW_FRAC : 1)
  const pxs = plotW / S.win
  const xOf = (t) => xNow - (now - t) * pxs
  const tMin = now - (xNow - GUT) / pxs
  const tMax = now + (W - xNow) / pxs

  // időrács: dallamkövetésnél ütemvonalak ütemszámmal, egyébként másodpercek
  g.font = '11px system-ui'
  g.textAlign = 'center'
  g.textBaseline = 'alphabetic'
  if (v.score) {
    for (const b of v.score.bars) {
      const t = v.score.off + b.t
      if (t < tMin - 1 || t > tMax) continue
      const x = Math.round(xOf(t))
      g.fillStyle = '#1c2029'
      g.fillRect(x, TOP, 1, H - TOP - BOT)
      g.fillStyle = '#5b6271'
      if (x > GUT + 8) g.fillText(`${b.num}.`, x + 10, H - 6)
    }
  } else {
    for (let s = 0; s <= S.win; s += S.win > 15 ? 5 : 1) {
      const x = GUT + plotW - (s / S.win) * plotW
      g.fillStyle = '#161a21'
      g.fillRect(x, TOP, 1, H - TOP - BOT)
      if (s > 0 && s < S.win && (S.win <= 15 ? s % 2 === 0 : true)) {
        g.fillStyle = '#5b6271'
        g.fillText(`−${s} s`, x, H - 6)
      }
    }
  }

  // célhang-sávok: gyakorlásnál a hangsor többi hangja halványan, az aktuális erősen
  const band = (n) => {
    const y1 = yOf(n + S.tol / 100)
    const y2 = yOf(n - S.tol / 100)
    g.fillRect(GUT, y1, plotW, y2 - y1)
  }
  if (!v.score) {
    g.fillStyle = 'rgba(96,165,250,.07)'
    for (const n of new Set(v.faint)) if (n !== v.target) band(n)
    if (v.target !== null) {
      g.fillStyle = 'rgba(96,165,250,.16)'
      band(v.target)
    }
  }

  // hangvonalak és nevek
  g.textAlign = 'right'
  g.textBaseline = 'middle'
  for (let n = S.low; n <= S.high; n++) {
    const y = Math.round(yOf(n)) + 0.5
    const sc = inScale(n, S.root, S.scale)
    const isRoot = ((n - S.root) % 12 + 12) % 12 === 0
    const isT = n === v.target
    g.strokeStyle = isT ? '#60a5fa' : isRoot ? '#5a6378' : sc ? '#323846' : '#1c2028'
    g.lineWidth = isT ? 2 : isRoot ? 1.5 : 1
    g.setLineDash(sc || isT ? [] : [3, 4])
    g.beginPath()
    g.moveTo(GUT, y)
    g.lineTo(W, y)
    g.stroke()
    if (sc || isT || rowH >= 13) {
      g.fillStyle = isT ? '#93c5fd' : sc ? (isRoot ? '#e8eaef' : '#b8beca') : '#5b6271'
      g.font = `${isRoot || isT ? 650 : 500} ${Math.min(13, Math.max(10, rowH * 0.8))}px system-ui`
      g.fillText(nm(n), GUT - 8, y)
    }
  }
  g.setLineDash([])

  // a kotta hangjai célsávként, alattuk a szöveg; a lejárt hangok az eredményük színében
  if (v.score) {
    const sc = v.score
    const hh = Math.max(3, Math.min(rowH * 0.32, 9))
    g.font = '11px system-ui'
    g.textAlign = 'left'
    g.textBaseline = 'top'
    for (const [i, n] of sc.notes.entries()) {
      const t1 = sc.off + n.t
      const t2 = t1 + n.dur
      if (t2 < tMin || t1 > tMax) continue
      if (n.m < S.low - 0.5 || n.m > S.high + 0.5) continue
      const x1 = Math.max(GUT, xOf(t1))
      const x2 = Math.max(x1 + 2, xOf(t2) - 2)
      const y = yOf(n.m)
      const r = sc.res[i]
      if (r) g.fillStyle = r.status === 'miss' ? 'rgba(138,145,160,.35)' : colorFor(r.cents)
      else g.fillStyle = i === sc.cur ? 'rgba(96,165,250,.75)' : 'rgba(96,165,250,.38)'
      g.globalAlpha = r && r.status !== 'miss' ? 0.55 : 1
      g.beginPath()
      g.roundRect(x1, y - hh, x2 - x1, hh * 2, Math.min(4, hh))
      g.fill()
      g.globalAlpha = 1
      if (n.lyric && xOf(t1) >= GUT) {
        g.fillStyle = i === sc.cur ? '#e8eaef' : '#8a91a0'
        g.fillText(syllable(n), xOf(t1), y + hh + 3)
      }
    }
    // „most” vonal
    g.fillStyle = 'rgba(232,234,239,.35)'
    g.fillRect(Math.round(xNow), TOP, 1, H - TOP - BOT)
  }

  // hangmagasság-görbe
  g.lineWidth = 3
  g.lineCap = 'round'
  const P = v.pts
  const iEnd = idxAt(P, now)
  for (let i = Math.max(1, idxAt(P, tMin - 0.2)); i <= iEnd; i++) {
    const a = P[i - 1]
    const b = P[i]
    if (a.m === null || b.m === null || b.t - a.t > 0.1) continue
    if (b.m < S.low - 0.5 || b.m > S.high + 0.5) continue
    g.strokeStyle = colorFor((b.m - refFor(b.m, v.refs)) * 100)
    g.beginPath()
    g.moveTo(xOf(a.t), yOf(a.m))
    g.lineTo(xOf(b.t), yOf(b.m))
    g.stroke()
  }
  // aktuális pont
  const last = P[iEnd]
  if (last && last.m !== null && now - last.t < 0.2) {
    const y = Math.min(H - BOT, Math.max(TOP, yOf(last.m)))
    g.fillStyle = '#fff'
    g.beginPath()
    g.arc(Math.min(xNow, GUT + plotW - 3), y, 5, 0, Math.PI * 2)
    g.fill()
  }
  g.fillStyle = '#0f1115'
  g.fillRect(0, H - BOT + 1, GUT, BOT)
}

function updateReadout(v) {
  const last = v.pts[idxAt(v.pts, v.now)]
  const live = last && last.m !== null && v.now - last.t < 0.25
  if (!live) {
    $('note').textContent = v.target !== null ? nm(v.target) : '–'
    $('note').style.color = v.target !== null ? '#93c5fd' : ''
    $('cents').innerHTML = '&nbsp;'
    $('vsLabel').textContent = v.target !== null ? 'célhang' : v.replay ? 'visszajátszás' : running ? 'nem hallok tiszta hangot' : ''
    $('needle').style.opacity = 0.25
    return
  }
  const m = last.m
  const ref = refFor(m, v.refs)
  const c = (m - ref) * 100
  const col = colorFor(c)
  $('note').textContent = nm(ref)
  $('note').style.color = col
  $('cents').textContent = fmtC(c) + (Math.abs(c) <= S.tol ? ' ✓' : '')
  $('cents').style.color = col
  let vs = 'legközelebbi hang a hangnemben'
  if (v.target !== null) {
    const st = Math.max(1, Math.round(Math.abs(m - v.target)))
    vs = ref === v.target ? `célhang: ${nm(v.target)}` : `célhang: ${nm(v.target)} · ${st} félhanggal ${m < v.target ? 'alatta' : 'fölötte'} vagy`
  }
  $('vsLabel').textContent = vs
  $('needle').style.opacity = 1
  $('needle').style.left = `${50 + Math.max(-50, Math.min(50, c))}%`
}

function frame() {
  const now = paused ? pausedAt : perfNow()
  if (running && !paused && analyser && !replay) analyse(now)
  else if (followActive() && !paused) feedFollow(now, null) // nincs bemenet: a hangok kimaradtnak számítanak
  updateFollow(now)
  if (rec && rec.lastTarget !== target) {
    rec.take.targets.push({ t: now - rec.t0, m: target })
    rec.lastTarget = target
  }
  if (rec) renderRecBtn(now)
  const v = currentView(now)
  if (W > 0) draw(v)
  updateReadout(v)
  updatePracticeProgress()
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)

// ---------- egér és billentyűzet ----------
cv.addEventListener('click', (e) => {
  const r = cv.getBoundingClientRect()
  const n = Math.round(mOf(e.clientY - r.top))
  if (n < S.low || n > S.high) return
  if (e.shiftKey || e.altKey) {
    playTone(n)
    return
  }
  if (sessionActive() || replay) return // gyakorlás és dallamkövetés közben a hangsor / kotta adja a célhangot
  target = target === n ? null : n
})
/** Mezőben gépelés közben a billentyűk a mezőé; Enter indít (újraindít), Esc kilép a mezőből. */
function fieldKey(e, el) {
  if (e.key === 'Escape') {
    el.blur()
    return true
  }
  if (e.key !== 'Enter' || el.tagName !== 'INPUT') return false
  if (el.closest('#followPanel')) startFollow()
  else if (el.closest('#practicePanel')) startPractice()
  else return false
  e.preventDefault()
  return true
}

addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return
  const el = document.activeElement
  if (el?.type === 'checkbox') el.blur() // kapcsoló után is éljenek a billentyűk (Szóköz = szünet, nem a kapcsoló)
  else if (['INPUT', 'SELECT', 'TEXTAREA'].includes(el?.tagName)) {
    fieldKey(e, el)
    return
  }
  if (e.metaKey || e.ctrlKey) return
  if (e.key === ' ') {
    e.preventDefault()
    if (replay) {
      const a = $('player')
      a.paused ? a.play() : a.pause()
    } else togglePause()
  } else if (e.key === 'Escape') {
    if (replay) stopReplay()
    else if (follow) {
      clearTimeout(loopTimer)
      followActive() ? finishFollow(true) : closeFollow()
    }
    else if (practice) stopPractice()
    else target = null
  } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    if (sessionActive() || replay) return
    e.preventDefault()
    const dir = e.key === 'ArrowUp' ? 1 : -1
    let n = target ?? (dir > 0 ? S.low - 1 : S.high + 1)
    do {
      n += dir
    } while (n >= S.low && n <= S.high && !inScale(n, S.root, S.scale))
    if (n >= S.low && n <= S.high) target = n
  } else if (e.key === 't' || e.key === 'T') playTone(target ?? droneNote())
  else if (e.key === 'd' || e.key === 'D') droneOn ? stopDrone() : startDrone()
  else if (e.key === 'n' || e.key === 'N') skipNote()
  else if (e.key === 'r' || e.key === 'R') rec ? stopRec() : startRec()
})

// ---------- indulás ----------
try {
  const stored = JSON.parse(localStorage.getItem(SCORE_KEY) || 'null')
  if (stored?.xml) loadScore(stored.xml, stored.name || '', true)
} catch {
  // sérült tárolt kotta: figyelmen kívül
}
renderScoreInfo()
renderRecBtn()

if (!window.isSecureContext) status('Indítsd localhostról (lásd README), különben a mikrofon nem érhető el.')
