# Nitemare 3D – remake ve Vite + TypeScript + Three.js

Přepis hry Nitemare 3D (David P. Gray, 1994) do prohlížeče. Engine je napsaný od nuly. Všechna data (mapy, textury, sprity, zvuky, hudbu, obrazovky a závěrečnou animaci) čte za běhu přímo z originálních souborů DOS verze 2.x. Projekt neobsahuje žádná herní data.

## Spuštění

```bash
npm install
npm run setup-data      # zkopíruje ../dos-game → public/original (velkými písmeny)
npm run dev             # otevře http://localhost:5173
```

Na tomhle Macu je `public/original` už naplněné, `setup-data` tedy stačí spustit znovu jen po změně dat. Produkční build vytvoří `npm run build` do `dist/`. Data se k němu musí přiložit do `dist/original/`.

## Ovládání

| Klávesa | Akce |
|---|---|
| W/S nebo šipky ↑↓ | pohyb |
| A/D | úkrok |
| ←/→, myš (po kliknutí do hry) | otáčení |
| levé tlačítko / Ctrl | střelba |
| Shift | běh |
| mezerník / E / pravé tlačítko | otevřít dveře a tajné panely, trezor, truhla, rádio, výtah, schody, brána |
| 1–4 | plazmová pistole, hůlka, stříbrná pistole, automatická plazma |
| Tab / M / F9 | automapa (spotřebovává magické oko) |
| F10 / R | radar monster (spotřebovává křišťálovou kouli) |
| H | originální rámeček ↔ široký pohled |
| šipky + Enter / mezerník, číslice | volba v nabídce výtahu, schodů a ovládacího panelu |
| Esc | menu: uložení a načtení hry, cheaty, nastavení, restart levelu |

## Co funguje

- Všech 30 levelů ve 3 epizodách, výběr epizody a obtížnosti, automatické uložení na začátku každého levelu.
- Uložení a načtení rozehrané hry (Esc → Uložit hru / Nahrát hru, v hlavním menu Nahrát hru): 6 pozic v `localStorage` jako JSON s úplným stavem levelu (hráč, inventář, monstra, dveře, panely, rekvizity, automapa, skriptované události). Hru jde stáhnout jako soubor `.json` a zase z něj načíst.
- Stěny včetně širokých motivů přes dvě pole (krb, knihovna, obrazy) a animované stěny podle originálních SEQDEF tabulek.
- Posuvné dveře a závěsy (dvojice se rozevírá od středu, závěs se shrne ke straně jako v originálu), zamčené dveře na 4 klíče, dveře transportní komory na ID kartu (1 = červená, 2 = žlutá) a dálkově ovládané dveře s ovládacím panelem.
- Tajné panely, výbušné zdi, posouvání beden a náhrobků.
- Trezory s kódem z mapy (333, 01532, 080993, 372535) a truhly: první použití otevře, druhé vybere obsah (zdraví, munice, oko, koule, klíč nebo ID karta) jako v originálu.
- Schody a dumb waiter (o dlaždici výš nebo níž, při obou možnostech nabídka), výtahy s předvybraným aktuálním patrem, zamčené dveře ve zdi, kterými hráč s klíčem projde na druhou stranu, zrcadlo osudu se 4 pentagramy a brány do dalšího levelu včetně přeskočení levelu (tajný level E1L5).
- Ukázky `DEMO.1–3` v hlavním menu (položka Ukázka). Přehrávají se po snímcích jako v originálu, s pevným krokem z hlavičky souboru a generátorem náhody Borland C se semínkem 1.
- Monstra s 8směrovými sprity (stání a chůze), útokem, zásahem a smrtí podle SEQDEF.
- AI monster podle dekompilace originálu: hlídky po značkách TURN a RETREAT, pronásledování v 8 směrech bez hledání cesty, otevírání dveří, sluch po podlahových zónách, chrliči vystupující ze zdi a děla napájená proudem.
- Drákula se promění v netopýra a Dr. Hamerstein má silové pole až do epizody 3.
- Tabulky poškození zbraní proti jednotlivým třídám, skóre za zabití, obtížnost (×2 / ×1 / ÷2), zdraví a munice se stropem 100.
- Skriptované dlaždice TRIGGER podle originálu: E1L7 bouřka vyhodí pojistky a pojistková skříň je opraví, E1L9 zaseknutí a uvolnění zbraní, rádio s taneční hudbou, E1L10 past Dr. Hamersteina, hlášky v E2L10, E3L1 a E3L10.
- Ovládací panel v epizodě 2: otevření a zavření dálkových dveří a vypnutí nebo zapnutí dálkových děl.
- Dveře se použitím otevírají i zavírají.
- Hudba podle tabulky levelů z EXE, v menu, na obrazovce po levelu a v závěru.
- E2L10: zničení plazmového jádra. E3L10: souboj s doktorem a závěrečná animace ENDING.FLI.
- Originální HUD z UIF.DAT: obličej podle zdraví, munice, klíče, karty, energie oka a koule, pentagramy a souřadnice.
- Automapa a radar, 4 originální cheaty (Omniscient, Omnipotent, Omnificent, Omnifarious).
- Zvukové efekty z SND.DAT. Hudba je vyrenderovaná přes emulaci AdLib (OPL2) s ovladačem podle originálu.

## Struktura

```text
src/data/formats.ts     parsery MAP, IMG (+SEQDEF), WALLS/OBJECTS, DAT, PCX, VOC, FLI, MIDI
src/data/gamedata.ts    načtení originálních souborů
src/engine/textures.ts  paleta → THREE.DataTexture / canvas
src/game/level.ts       mapa, stěny (sloučená geometrie), dveře, panely, viditelnost, třídy dlaždic
src/game/sprites.ts     billboard sprity a cache textur
src/game/game.ts        hráč, předměty, interakce, zbraně, konce epizod
src/game/ai.ts          AI monster podle dekompilace (8 Hz, 22 stavů)
src/game/defs.ts        herní konstanty z reverzní analýzy
src/game/demo.ts        přehrávání ukázek DEMO.1–3
src/game/rand.ts        generátor náhody Borland C
src/ui/hud.ts           HUD, menu a obrazovky
src/audio/audio.ts      zvuky a hudba (MP3, záložní MIDI syntéza)
src/main.ts             smyčka, menu, přechody mezi levely
```

## Srovnání s videem originálu (`../video-dos.mov`)

Záznam DOSBoxu (2 min, E1L1 na obtížnost „I'm tough!“) posloužil ke kontrole vzhledu:

- **Převzato:** závěsy se rozevírají od středu a shrnou se k bočním stěnám, ostění jen u skutečných dveří (každý typ dveří má svou dlaždici JAMB), zorné pole podle ohniska 155,8 px, čísla v HUD světle modrá a zarovnaná vpravo, level ve tvaru „1:1“, procenta zdraví vlevo dole, prázdné pravé pole HUD, položky menu zelené s vybranou žlutou, „Episode 1–3“ a názvy obtížností („Be gentle! / I'm tough! / Let's party!“), obrazovky „Load A File“ a „Save A File“ z UIF.DAT.
- **Souhlasí bez změny:** rozvržení HUD, rám, souřadnice, barvy podlahy a stropu, stěny včetně širokých motivů, ruka se zbraní, hlavní menu.
- **Nepřevzato:** přechody přes černou mezi obrazovkami a obrazovka „Please Wait…“ s ukazatelem načítání. Písmo HUD je jen přiblížené (originál má vlastní bitmapové číslice).

## Odkud jsou herní hodnoty

- **Formáty dat:** ověřené na originálních souborech, viz `../nitemare-3d-overeni.md`. 90bajtové SEQDEF záznamy (IMG 0x0800–0xBBFF) určují počet snímků, periodu animace a rozsahy snímků pro stání a chůzi v 8 směrech, útok, zásah a smrt.
- **AI, poškození, předměty, pohyb a střelba:** vlastní dekompilace `N3D.EXE`, viz `../nitemare-3d-ai-dekompilace.md`.
- **Skóre, mapa zvuků a vzorec obličeje v HUD:** původně z `marek177/Nitemare3d-reversed`, ověřené vlastní dekompilací.
- **Logika levelů:** nápověda `HINTS.1–3` a autorovy tabulky `WALLS.n` a `OBJECTS.n`.

## Odchylky a odhady

- **AI monster je převzatá z dekompilace originálu** (`src/game/ai.ts`, popis v `../nitemare-3d-ai-dekompilace.md`). Platí 8 tiků za sekundu, souřadnice v 1/64 pole, 22 stavů, strategie, zrak, sluch po zónách, chrliči ve zdi, děla na proud, tanec u rádia a poškození podle třídy. Podle originálu je i reakce na zásah a útěk dveřmi.
- **Hodnoty hráče jsou z dekompilace:** rychlost pohybu a otáčení, odstup mezi výstřely, rychlost a zásahová plocha střel, lektvary (+20/+10), munice (+20), zbraň (zásobník na 50), spotřeba oka a koule, oheň v E3, bonusy 5000 na konci levelu a dělitele poškození monster. Baddie #1/#2 jsou podle tabulky v EXE odolní vůči hůlce, což souhlasí s nápovědou.
- **Přiblížení:** poškození od hráče počítá výšku paty spritu z eukleidovské vzdálenosti, originál z kolmé hloubky. Konstanta projekce (77,9 px na pole) je z originálu.
- **E1L10:** po šlápnutí na spoušť doktor hráče znehybní a zabije (poškození 100). Originál tu končí smrtí hráče, remake místo toho ukončí epizodu 1. **E2L10:** jádro vybuchne po 20 zásazích.
- **Vzhled:** podlaha má barvu 2 a strop 7 z palety, bez mlhy. Při zhasnutých světlech jsou podlaha i strop černé a stěny ztmavené tabulkou jako v originálu. Stěny jedné orientace (sever a jih) jsou ztmavené tabulkou úrovně 2 jako v originálu. Která orientace to v originálu je, zatím není ověřené.
- **Pohyb hráče:** v ukázkách je přesný podle originálu (celé stupně, krok po jednotkách s Bresenhamovou chybou, přední hrana 28 jednotek před středem a ±27 do stran). Při běžném hraní se hráč pohybuje plynule, kolize používá stejný čtverec ±28/64 pole.
- **Ukázky:** cesta hráče se řídí jen záznamem, ale AI monster v remaku není bitově shodná s originálem. Monstra se proto chovají jinak a hráč v ukázce může zemřít dřív než v originálu. Po smrti nebo konci záznamu se pustí další ukázka. Originál při nalezeném `MAP.1` hraje vždy jen `DEMO.1` (mapa 11 epizody 1); remake přehrává dokola všechny tři.
- **Tma v E1L7:** při zhasnutých světlech nejdou ovládat dveře (1000:0598), k pojistkové skříni se dá dojít bez nich.
- **Neověřené:** rychlost tajných panelů a posouvání beden. U závěsů není z videa jisté, jestli se v originálu otevírají použitím, nebo samy při průchodu. Remake je otevírá použitím.
- **Hudba** jsou MP3 vyrenderované emulací OPL2 s modelem AdLib ovladače WORX 2.1 z `N3D.EXE` (`npm run render-music`, potřebuje `cc` a `ffmpeg`; popis v `../n3d-tools/music/README.md`). Když MP3 chybí, hraje jednoduchá syntéza MIDI. Odchylka: časování tempa je přesné podle MIDI, originální ovladač ho zaokrouhloval na frekvenci časovače.

## Další zdroje

Ve složce `../refs` jsou naklonované všechny veřejné projekty:

- **`nitemare3d-hd`** (+ `nitemare3d-recomp`): statická rekompilace Windows verze do C.
- **`marek177_Nitemare3d-reversed`:** detailní RE Win16/DOS.
- **`marek177_nite3d-dos`:** poznámky k DOS verzi.
- **`OpenNitemare3D`** (+ fork): reimplementace v C# a C.
- **`Nitemare-3D-DAT-Extractor`:** extraktor DAT souborů.

Herní data jsou autorsky chráněná. Remake je určený pro vlastní kopii hry a neměl by se distribuovat s daty.
