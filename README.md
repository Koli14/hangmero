# Hangmérő

Élő hangmagasság-mérő énekléshez. A mikrofonod jelét valós időben, kottavonalakra rajzolja ki, és megmutatja, hány centtel tér el a hangod a hangnem legközelebbi hangjától vagy a kiválasztott célhangtól.

## Indítás

A böngésző csak localhostról (vagy https-ről) engedi a mikrofont, ezért ne `file://`-ból nyisd meg.

```bash
npm start            # = npx --yes serve -l 5173 .
# vagy
python3 -m http.server 5173
```

Aztán: http://localhost:5173, és nyomd meg a „Mikrofon indítása” gombot.

## Használat

- **Mély / Magas:** a megjelenített hangterjedelem.
- **Hangnem:** a skálahangok vonalai erősebbek, az alaphangé a legerősebb. A görbe színe a legközelebbi skálahangtól való eltérést mutatja (zöld ±15 cent, sárga ±30, narancs ±50, piros afölött).
- **Célhang:** kattints egy vonalra vagy hangnévre. A jobb oldali mérő ahhoz viszonyít. A ↑/↓ billentyűk a skálahangok között léptetnek.
- **Célhang ▶ / T:** megszólaltatja a célhangot. Közben a mérés szünetel, hogy a hangszóró ne zavarjon be (a Beállításokban kikapcsolható). Shift+kattintás egy vonalon: azt a hangot szólaltatja meg.
- **Bordun / D:** folyamatos alaphang a hangnem alaphangján. Fülhallgatóval használd.
- **Kitartott hangok:** minden legalább 0,35 másodpercig tartott hangnál kiírja az átlagos eltérést. A hang eleje (bemenet, csúszás) nem számít bele.
- **Gyakorlás:** hangsor (pl. `A2 E3`), amit a program egymás után célhangnak állít. Ha egy hangot legalább a megadott ideig (alapból 1 s) kitartasz, majd továbbugrasz vagy abbahagyod, kiértékeli, és a következő hang lesz a célhang. Megszólaltathatja csak az első hangot (ugrás hangadás nélkül), mindegyiket, vagy egyiket sem. **Szabad sorrend:** a hangsor hangjait (pl. `C3 E3 D3`) bármilyen sorrendben és ütemben énekelheted; minden kitartott hang a hozzá legközelebbi hanghoz mérődik, a végén (Leállítás / <kbd>Esc</kbd>) hangonkénti eredménytábla jön, és a napló külön gyakorlatként vezeti. A „Jelzés, ha megvan” halk csengéssel jelzi, ha a hangot elég ideig kitartottad, így csukott szemmel is gyakorolhatsz. Hangonkénti összesítés: átlagos eltérés, zöld találatok, szórás, érkezés (az első 0,15 s eltérése, vagyis honnan csúszol be), lecsúszás (a hang vége a közepéhez képest) és több ismétlés után a trend. <kbd>N</kbd>: hang kihagyása, <kbd>Esc</kbd>: leállítás.
- **Dallam (dallamkövetés):** MusicXML kotta betöltése (`.musicxml`, `.xml` vagy tömörített `.mxl`). A kotta hangjai célsávokként futnak a „most” vonal felé, alattuk a dalszöveg, mögöttük az ütemvonalak. Beállítható a részlet (ütemektől–ig, az ismétlések és volták kibontva), a tempó, a transzponálás, a beszámolás (0–2 ütem), metronóm és a dallam megszólaltatása (ez utóbbi fülhallgatóval). A végén hangonkénti eltérés-táblázat: eltérés (medián, a hang eleje és vége nélkül), szórás, beérkezés, hangos arány, plusz összesítés hangmagasságonként. A „Gyakorlás ebből” gomb a részlet hangjait (az ismétlődőket összevonva) a gyakorló hangsorba teszi. A „Folyamatos ismétlés” bekapcsolásával a részlet a végén magától újraindul (eredményablak nélkül, a kör eredménye a jobb oldalon látszik). A panel gyakorlás és dallamkövetés közben is nyitva marad: a módosított tempó, ütemek stb. a következő körtől, illetve az „Újra” gombbal vagy a panel egy mezőjében Enterrel azonnal érvényesek. A betöltött kotta megmarad (localStorage).
- **Felvétel / R:** rögzíti a bemenetet (MediaRecorder) a mért görbével együtt. A gyakorlás és a dallamkövetés alapból magától is rögzül (Beállítások). A felvételek listájából visszajátszható: ilyenkor a vásznon a felvett görbe (és a kotta) fut a hanggal együtt, a hangfájl letölthető. A felvételek csak az adott munkamenetig maradnak meg.
- **Napló:** minden befejezett vagy leállított gyakorlás és dallamkövetés eredménye automatikusan a naplóba kerül (localStorage). Napi trend gyakorlatonként (átlagos eltérés, tűrésen belüli arány), bejegyzésenként részletes táblázat, JSON export és import (egyesítéssel).
- **Felvétel elemzése:** egy hangfájlt lejátszik és közben ugyanígy kirajzol.
- **Beállítások:** látható idő, zajküszöb, érzékenység (YIN küszöb), A4 hangolás, hangnevek (magyar/angol), zöld tűrés.

## Tesztek

```bash
npm test             # = node --test
```

## Felépítés

- `pitch.js`: YIN hangmagasság-felismerés, hangnevek (oda-vissza), skálák (függőség nélkül).
- `practice.js`: gyakorló mód állapotgépe és kiértékelése (DOM nélkül, Node-ból tesztelhető).
- `score.js`: MusicXML-elemzés (saját XML-elemzővel, `.mxl` kicsomagolással), ismétlések kibontása, idővonal másodpercben.
- `follow.js`: dallamkövetés kiértékelése hangonként.
- `journal.js`: napló (bejegyzések, napi trend, export/import).
- `test/`: Node-tesztek szintetikus jelekkel és szimulált énekléssel.
- `app.js`: Web Audio (mikrofon, fájl, célhang, bordun, metronóm), felvétel és visszajátszás, simítás és ugrásszűrés, canvas-rajz, napló- és eredményablak, beállítások (localStorage).
- `index.html`: felület és stílus.

A mikrofonnál ki van kapcsolva a visszhang- és zajszűrés meg az automatikus hangerő, mert ezek torzítják a hangmagasságot.
