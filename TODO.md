TODO:

1. ✅ Gyakorló mód (kész; MusicXML-részlet: Dallam panel → „Gyakorlás ebből”): megadható hangsor (pl. "A2 E3 A2 E3", vagy MusicXML-ből betöltött dallam
   egy részlete), amit a program egymás után célhangnak állít; minden hangnál megszólaltatja
   (opcionálisan), vár, amíg kitartom, kiértékeli (átlagos cent, stabilitás, becsúszás mértéke)
   és továbblép. A végén összesítés.
2. ✅ Dallamkövetés (kész): MusicXML betöltése (pl. ../Kaláka - Éjszaka (végleges).musicxml), a kotta
   hangjai a canvason célsávokként futnak, tempóval és beszámolással; énekelve látom a saját
   görbémet a kotta felett, a végén hangonkénti eltérés-táblázattal.
3. ✅ Felvétel (kész; a hangfelvétel csak a munkamenetig él, letölthető, a napló marad meg): a mikrofonjel rögzítése (MediaRecorder), visszajátszás a görbével együtt,
   és az eredmények mentése (localStorage + JSON export), hogy lássam a fejlődést napról napra.

Megkötések: maradjon build nélküli, függőség nélküli ES modul; a mikrofon-beállítások
(echoCancellation/noiseSuppression/autoGainControl kikapcsolva) maradjanak; a felület magyar
nyelvű. A pitch.js-hez írj node-ban futtatható tesztet szintetikus jelekkel, és a változtatások
után futtasd.
