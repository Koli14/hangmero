# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Projekt

Hangmérő: böngészős, élő hangmagasság-mérő énekléshez (mikrofon vagy hangfájl → kottavonalas görbe + centeltérés). Tiszta vanilla JS ES modulok, **nincs build, nincs függőség és nincs linter**. A tervezett fejlesztések a `TODO.md`-ben vannak. A felület, a kommentek és a felhasználói szövegek magyarul vannak; ezt tartsd meg.

## Kódstílus

Egyszeres idézőjel, **pontosvessző nélkül** (ASI), interpolációhoz template literal. Egy sorba egy utasítás kerüljön (pontosvessző nélkül több nem fér el). A felületen tizedesvessző (`fmtS`).

## Futtatás és ellenőrzés

```bash
npm start                    # npx --yes serve -l 5173 .  → http://localhost:5173
python3 -m http.server 5173  # alternatíva
```

- A mikrofon csak secure contextben (localhost / https) érhető el, `file://`-ból nem működik.
- Tesztek: `npm test` (= `node --test`, a `test/*.test.js` fájlok, függőség nélkül). Egy fájl: `node --test test/practice.test.js`, egy teszt: `node --test --test-name-pattern="ugrás"`. A `pitch.js` és a `practice.js` változtatása után futtasd.
  - `test/pitch.test.js`: YIN szintetikus jelekkel (szinusz, felhangdús jel gyenge alaphanggal, zaj), hangnevek oda-vissza.
  - `test/practice.test.js`: a gyakorló állapotgép 60 fps-es szimulált énekléssel (`sing([{ dur, m }, { dur, from, to }])`).
  - `test/score.test.js`: XML-elemző, MusicXML (átkötés, akkord, szólam, transzponálás, tempó, ismétlés/volta), idővonal, `.mxl` (a ZIP-et `node:zlib`-bel rakja össze).
  - `test/follow.test.js`, `test/journal.test.js`: dallamkövetés-kiértékelés és napló.
  - A `score.js`, `follow.js`, `journal.js` változtatása után is futtasd.
- Az `app.js` csak böngészőben fut (Web Audio, canvas, DOM). Mikrofon nélkül is végigvihető: a „Felvétel elemzése” ugyanabba az analyserbe köti a fájlt, így egy szintetikus WAV-val a gyakorló mód is tesztelhető (előbb a fájlt indítsd, aztán a gyakorlást, különben az a mikrofont kéri).

## Architektúra

`pitch.js` (YIN, MIDI/frekvencia konverzió, hangnevek oda-vissza, skálák), `practice.js` (gyakorló mód), `score.js` (MusicXML → kotta → idővonal), `follow.js` (dallamkövetés kiértékelése), `journal.js` (napló), ezek DOM nélkül; `app.js` (Web Audio, elemzési lánc, felvétel, rajzolás, UI), `index.html` (markup + teljes CSS inline, két `<dialog>`: napló és eredménytábla). A DOM-mentes logika ezekbe a modulokba kerüljön, hogy Node-ból tesztelhető legyen.

**Egységek:** belül minden hangmagasság **törtszámú MIDI-szám** (`m`), az eltérés centben `(m - ref) * 100`. A frekvencia ↔ MIDI átváltás mindig az `S.a4` hangolással megy (`freqToMidi(f, S.a4)`). Az idő másodpercben, `performance.now() / 1000` alapon.

**Állapot:** egyetlen globális `S` beállításobjektum (a gyakorlás beállításai is: `seq`, `reps`, `pHold`, `pPlay`; a dallamkövetéséi `f…` előtaggal, köztük `fLoop` (ismétlés); `pBeep` (csengés a `ready` eseménynél); `pFree` (szabad sorrend); `autoRec`) (`DEFAULTS` + `localStorage['hangmero.v2']`). A vezérlők id-je megegyezik az `S` kulcsával, a `bind(id, key, parse, after)` köti össze őket és ment. Ha a tárolt séma inkompatibilisen változik, emeld a `KEY` verzióját. További modulszintű állapot: `target` (célhang MIDI vagy `null`; gyakorlás és dallamkövetés közben a hangsor / kotta vezérli, kattintás és nyilak nem írják felül), `practice`, `follow`, `score`, `rec` (folyó felvétel), `takes`, `replay`, `journal`, `running`/`paused`, `droneOn`, `mutedUntil`. Más localStorage-kulcsok: `hangmero.score` (a betöltött kotta XML-je), `hangmero.journal.v1` (napló).

**Hangút:** mikrofon és fájl egy `input` erősítőbe kötődik, onnan az `AnalyserNode`-ba és (felvételkor) egy `MediaStreamDestination`-be, amit a `MediaRecorder` rögzít. A célhang, a bordun, a metronóm és a vezérdallam közvetlenül a kimenetre megy, nem kerül a felvételbe.

**Egy `requestAnimationFrame` ciklus** (`frame()`): `analyse(now)` → `updateFollow(now)` → `currentView(now)` → `draw(view)` → `updateReadout(view)`. A `view` vagy az élő mérés, vagy visszajátszáskor a felvett görbe (`take.curve`, idő a felvétel elejétől, a `<audio>` `currentTime`-ja szerint); visszajátszás alatt nincs élő elemzés. Szünetben a `now` a `pausedAt`-on áll, az `AudioContext` és a felvevő is fel van függesztve; folytatáskor a `shiftTime` minden élő időpontot (görbe, gyakorlás, kotta, felvétel) eltol a szünet hosszával.

**Elemzési lánc (`analyse`)**, képkockánként:
1. `AnalyserNode` (fftSize 4096) időtartománybeli adata. Mikrofon és fájl ugyanabba az analyserbe kötődik.
2. Ha `now < mutedUntil` (épp szól a célhang), `null` pont kerül be, hogy a hangszóró ne mérődjön.
3. RMS zajkapu (`S.gate` dB) → YIN a `[S.low - 5, S.high + 5]` félhangos tartományban, `S.thr` küszöbbel.
4. Ugrásszűrés: 5 félhangnál nagyobb hirtelen ugrást (jellemzően oktávhibát) csak 5 egymást követő megerősítés után fogad el.
5. Medián az utolsó 5 hangos mérésre → `pts` (kb. 32 s körpuffer, `{t, m}`, `m = null` = csend).
6. `trackHeld`: kitartott hang szegmentálása (legalább 0,35 s és 6 minta; az első 25%, a bemenet/csúszás kimarad, az eredmény medián).
7. `feedPractice` / `feedFollow`: ha fut a gyakorlás vagy a dallamkövetés, a mérés oda is megy (célhang alatt `null`-ként). Felvételkor a pont a `rec.take.curve`-be is bekerül.

**Viszonyítás (`refFor`):** a görbe színe, a jobb oldali kijelző és a kitartott hangok egyaránt ezt használják. A célhang (gyakorlásnál a hangsor bármelyik hangja) csak 1 félhangon belül számít referenciának, azon túl a hangnem legközelebbi hangja. Így egy ugrás után a hang nem „7 félhanggal magasabb” pirosként jelenik meg; a célhangtól való távolság csak a `vsLabel` szövegében látszik.

**Gyakorló mód (`practice.js` → `Practice`):** a `feed(t, m)` eseményeket ad vissza (`ready`, `note`, `rep`, `done`). Egy hang a célhang ablakán belül számít (max. 1,5 félhang, szomszédos hangoknál szűkebb), `hold` ideig kell tartani, és akkor zárul le, ha az énekes elhagyja az ablakot (felugrik) vagy abbahagyja. Rövid (`gap` = 0,15 s) kiesést tolerál. Az `app.js` a `note` esemény után a `target`-et a `practice.current`-re állítja, és a `pPlay` beállítás szerint megszólaltatja a következő hangot (`cue`). Kiértékelés: `evaluateAttempt` (medián, szórás, érkezés, beállás ideje, lecsúszás) és `summarize` (hangonként, trenddel). Szabad sorrendben (`free: true`) a hangok halmaz: a kísérlet ahhoz a hanghoz tartozik, amelyik ablakában szól (a szomszéd felé fél távolság, max. 1,5 félhang), nincs vége és nincs léptetés, a `current` az épp tartott hang; a napló kulcsa `practice:free:…`. A `toJSON()` kimenetéből készül a naplóbejegyzés (`practiceEntry`).

**Dallamkövetés (`score.js` → `follow.js`):** a `parseMusicXML` szólamonként egy dallamot ad (az első szólam (voice), akkordból a felső hang, átkötés a `timeline`-ban összevonva, `<transpose>` figyelembe véve, hangzó hangmagasság). Az ismétlések és volták az `unroll`-ban bomlanak ki (D.C./D.S./coda nem). A `timeline(score, { from, to, bpm, transpose })` másodpercre számol (tempóváltások arányosan); a részlet a `from` ütem első előfordulásától tart, amíg a lejátszás a [from, to] ütemeken belül marad. A `Follow.feed(t, m)` a mintát `FOLLOW_LAT` (0,08 s) késéskompenzációval a kotta szerint szóló hanghoz rendeli; a hang lejártakor `evaluateNote` értékel (medián a hang eleje és vége nélkül, `status`: hit/near/off/miss). Az `app.js` a `follow.t0` (performance-idő) köré ütemezi előretekintéssel a kattanásokat és a vezérdallamot (`scheduleFollow`), a vásznon a „most” vonal a szélesség 65%-ánál van (`NOW_FRAC`).

**Napló (`journal.js`):** `practiceEntry` / `followEntry` (közös `stats`: n, hits, meanAbs, bias, spread; a `detail` a hangonkénti adatok), `dailyTrend` napokra (helyi idő), `exportJournal`/`parseJournal`/`mergeEntries`. Ha a localStorage betelik, a `stripOldest` a legrégebbi bejegyzések részleteit dobja el. Üres (hang nélküli) dallamkövetés nem kerül a naplóba.

**Rajzolás:** `yOf`/`mOf` képez MIDI ↔ canvas y között a `S.low..S.high` tartományra, balra `GUT` szélességű hangnév-sáv. A görbe szakaszainak színe a legközelebbi skálahangtól való eltérés (`colorFor`: `S.tol` / 30 / 50 cent). A `COL` színek a CSS `--good/--warn/--ser/--crit` változókból jönnek induláskor, a canvas többi színe viszont beégetett hex az `index.html` palettájához igazítva, tehát témaváltoztatásnál mindkét helyen kell módosítani.

**Hangkeltés:** `playTone` (célhang, triangle + szinusz felhang, beállítja a `mutedUntil`-t, ha `S.muteWhileTone`) és bordun (`startDrone`, a hangnem alaphangjának legmélyebb előfordulása `S.low`-tól). A bordun újraindul, ha a tartomány, az alaphang vagy az A4 változik.

## Fontos részletek

- A `getUserMedia` hívásban az `echoCancellation`, `noiseSuppression` és `autoGainControl` szándékosan ki van kapcsolva, mert torzítják a hangmagasságot. Ne kapcsold vissza.
- Magyar hangnevek: `B` = A#/B♭, `H` = angol B. A `noteName` a MIDI-oktávkonvenciót követi (60 = C4). A hangnem-választó saját listát használ (`ROOT_HU` / `ROOT_EN`) enharmonikus párokkal.
- A skálák a `pitch.js` `SCALES` objektumában vannak (félhanglépések az alaphangtól); új skála ott vehető fel, a választó automatikusan megjeleníti.
- Billentyűk: Szóköz szünet (visszajátszáskor lejátszás/megállítás), Esc visszajátszás / dallamkövetés / gyakorlás leállítása, illetve célhang törlése, ↑/↓ léptetés a skálahangok között, T célhang, D bordun, N hang kihagyása gyakorlásnál, R felvétel. Shift/Alt+kattintás a canvason megszólaltatja az adott hangot. Nyitott párbeszédablaknál a billentyűk nem élnek. Szöveg- és számmezőben a billentyűk a mezőé, kivéve: Enter a gyakorló / dallam panel mezőjében (újra)indít, Esc kilép a mezőből. Jelölőnégyzet után a billentyűk a globális kezelőhöz mennek (a fókusz lekerül róla). A panelek indításkor nyitva maradnak; a dallamkövetés a metronómot és a vezérdallamot mindig beütemezi, a kapcsolójukat ütemezéskor nézi, így menet közben is váltható.
- Fej nélküli (headless) böngészőben az `AudioContext` órája alig halad, ezért ott a fájlos tesztelés nem működik; az elemzés az `AnalyserNode.prototype.getFloatTimeDomainData` felülírásával (szintetikus jel a `performance.now()` szerint) tesztelhető.
- A `parseNote` magyar névhasználatnál a „B”-t A#-nak, angolnál H-nak veszi; a gyakorló hangsor az aktuális `S.naming` szerint értelmeződik.
