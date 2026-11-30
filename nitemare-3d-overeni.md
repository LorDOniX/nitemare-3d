# Nitemare 3D – ověření komunikace proti originálním datům

Zpracování souboru `nitemare-3d-komunikace.md` na skutečné instalaci hry ve složce `dos-game` (plná verze, všechny tři epizody, `N3D.EXE` ze září 1995). Všechna čísla níže pocházejí přímo z herních souborů, ne z webu.

## Co vzniklo

| Složka / soubor | Obsah |
|---|---|
| `n3d-tools/extract.mjs` | Node.js extractor bez závislostí: `node n3d-tools/extract.mjs dos-game n3d-export` (běží cca 17 s) |
| `n3d-tools/viewer.html` | Šablona prohlížeče (extractor ji kopíruje do exportu) |
| `n3d-export/viewer/index.html` | Prohlížeč všech 31 map: textury, objekty, monstra, tooltip jako původní MAPS.EXE a jednoduchý 3D raycaster s chůzí a otevíráním dveří |
| `n3d-export/levels.md` | Přehledová tabulka všech levelů |
| `n3d-export/database.json` | Kompletní databáze: entity, statistiky a tabulky stěn a objektů pro každou mapu |
| `n3d-export/maps/e1m1.json …` | 31 map v JSON (`tiles`, `objects`, `entities`, `stats`) |
| `n3d-export/walls/eN/` | Textury stěn 64×64, světlá i tmavá varianta, animační snímky |
| `n3d-export/sprites/eN/` | Všechny snímky objektů a monster + kontaktní listy `*_sheet.png` |
| `n3d-export/images/eN/` | Surový výpis všech 2 113 obrázků z IMG.1–3 |
| `n3d-export/ui/` | 14 obrazovek menu/HUD (PCX → PNG) |
| `n3d-export/music/` | 15 skladeb MIDI + AdLib banka nástrojů (IBK) |
| `n3d-export/sounds/` | 70 zvukových efektů (VOC → WAV, 8 bit, ~11 kHz) |
| `n3d-export/ending/` | 488 snímků závěrečné animace (ENDING.FLI) |
| `n3d-export/docs/` | Nápovědy HINTS.1–3 v UTF-8 a autorovy tabulky WALLS/OBJECTS |

## Rozluštěné formáty

| Soubor | Skutečný formát |
|---|---|
| `MAP.n` | u16 počet map, 512 B hlavičky (význam neznámý), pak mapy 64×64 × 2 B prokládaně {dlaždice, objekt}. Index `y*64+x`, x roste na východ, y na jih. Souřadnice sedí s nápovědou: plasma gun v E1L1 je opravdu na 20,51 |
| `IMG.n` | 256 × u32 offsety stěn (index = ID dlaždice), 256 × u32 offsety objektů (index = ID objektu), 46 080 B neznámé tabulky, od `0xBC00` sekvence obrázků {u8 šířka, u8 výška, 8 B, pixely po sloupcích}. Neodkazované obrázky za odkazovaným jsou jeho animační snímky. Stěny mají šířku 128: světlá a tmavá polovina vedle sebe. Průhledná barva je index 31 |
| `WALLS.n`, `OBJECTS.n` | **Autorovy interní textové tabulky** s ID, typem a anglickým popisem každé dlaždice a objektu. Pro remake nejcennější soubory v instalaci |
| `UIF.DAT`, `SND.DAT` | Archiv: u16 hlavička, záznamy {u32 offset, u16}. UIF obsahuje 14 PCX obrazovek 320×200 a 3 malé neznámé bloky. SND obsahuje AdLib IBK, 15 MIDI a VOC zvuky |
| `GAME.PAL` | **Není to RGB paleta** (1 924 B, hodnoty nad 63). Skutečná herní paleta je uložená v PCX obrazovkách v UIF.DAT. GAME.PAL je nejspíš tabulka přemapování barev pro stínování |
| `HINTS.n` | Kompletní textový návod ke všem levelům včetně souřadnic |
| `MAP.EXE` | Původní autorův prohlížeč map (`MAPS.BAT`) |

## Ověření tvrzení z komunikace

✅ potvrzeno daty · ⚠️ částečně / nepřesné · ❌ v rozporu s daty · ❓ z dat nelze ověřit

### Základní fakta

| Tvrzení | Stav | Co říkají data |
|---|---|---|
| 3 epizody, 30 levelů | ✅ | E1 má v souboru 11 map, ale 11. slouží jen pro demo (potvrzuje HINTS.1). E2 a E3 mají po 10 mapách |
| 4 zbraně | ✅ | Single bolt plasma gun, Magic wand, Pistol, Multi bolt plasma gun |
| 3 druhy munice, plazmové zbraně sdílí zásobu | ✅ | AMMO: Plasma power cell, Spell book, Silver bullets |
| Tajný level E1L5, vstup z E1L4 | ✅ | E1L4 má dvě brány: `LEVEL_UP` (4,38) a `LEVEL_UP2` „Gateway to skip a level“ (0,60), která vede rovnou do L6. Postup s krabicemi a dumb waiterem popisuje HINTS.1 |
| Hugo, Penelope, Dr. Hamerstein | ✅ | Penelope je v datech vedená jako GUARD14, ale není nepřítel |
| Cíle epizod (zrcadlo / plazmové jádro / porážka doktora) | ✅ | Potvrzuje HINTS.1–3. E2 končí zničením Plasma Core, který není monstrum, ale cíl ve finální místnosti |
| E1 shareware, E2 a E3 placené | ✅ | `license.txt` |
| Kód trezoru 01532 = PSČ Northborough | ✅ | `license.txt`: *David P. Gray, PO Box 333, Northboro, MA 01532*. Nový nález: i kód **333** z E1L2 je číslo autorova P.O. Boxu |
| Verze 2.0 má předrenderovaná 3D monstra | ✅ | Sprity v této instalaci jsou zjevně renderované 3D modely, ruční pixelart verze 1.x tu není |
| 3 úrovně obtížnosti | ❓ | Obrazovka „Select Difficulty Level“ existuje, počet úrovní v datech není. Mapy nemají objekty závislé na obtížnosti |
| Hudba David B. Schultz, předchozí díl Hugo III | ❓ | V instalaci o tom nic není |
| Bez pěstí, bez záložní zbraně | ❓ | Z dat nelze ověřit |

### Monstra – nejvíc chyb

Komunikace uvádí 19 nepřátel podle odhadu. Tabulky OBJECTS.1–3 definují **24 typů postav** (GUARD1–26, chybí 13 a 25):

| Typ | Epizody | Počet v mapách | Poznámka |
|---|---|---:|---|
| Bat | 1, 2 | 65 | |
| Frankenstein | 1 | 21 | |
| Mummy | 1, 2 | 27 | |
| Skeleton | 1, 2 | 274 | nejčastější nepřítel celé hry, sprity ukazují vrhání ohně ✅ |
| Mrs H. | 1 | 16 | žena v modrých šatech |
| Zelda | 1 | 18 | „Wicked Witch“ podle HINTS, citlivá na hůlku |
| Vampira | 1 | 45 | stříbrné náboje jsou proti ní „very effective“ |
| Baddie #1 (modrý kabát) | 1, 2 | 91 | |
| Baddie #2 (zelený kabát) | 1, 2 | 102 | |
| Dracula | 1 | 1 | jen E1L10. Sprity obsahují proměnu v netopýra ✅ |
| Cemetery wall Gargoyle | 1, 2 | 60 | |
| Garden wall Gargoyle | 1, 2 | 75 | |
| Dancers | 1 | 1 | **chybí v komunikaci**. Tančící skupina z E1L9 (Frankenstein, Mrs H., kostlivec) |
| Cannon | 1, 2 | 11 | |
| Tall slim robot | 2 | 19 | |
| Trashcan robot | 2 | 48 | |
| Ghost | 3 | 151 | |
| Goldie | 3 | 54 | **chybí v komunikaci**. Zlatý démon/ogr |
| Greenie | 3 | 29 | **chybí v komunikaci**. Zelený démon/ogr |
| Demon | 3 | 27 | |
| Alien #1 (Maroon, strong) | 3 | 57 | |
| Alien #2 (Gray, weak) | 3 | 70 | |
| Dr. Hamerstein | 1, 3 | 2 | E1L10 (chráněný silovým polem) a E3L10 |
| Penelope | 1, 3 | 2 | nepřítel není |

- ❌ **Werewolf ve hře není.** Neexistuje v tabulkách ani v grafice.
- ⚠️ „Robot“ jsou ve skutečnosti dva typy, stejně jako „Alien“.
- ⚠️ Číslo „27 sad spritů“ pochází ze Spriters Resource a s počtem typů v datech nesouvisí.

Celkem je v 30 hratelných levelech **1 262 nepřátel**: E1 374, E2 501, E3 387. Tajných panelů je 371: E1 178, E2 70, E3 123.

### Účinnost zbraní

⚠️ Obecně sedí, HINTS je ale konkrétnější:

- Hůlka je velmi účinná proti kostlivcům a čarodějnici, proti lidským strážím (Baddie) skoro neúčinná. Je to tedy hlavně o lidech versus nadpřirozených bytostech, ne jen o „magických stvořeních“.
- Proti robotům je hůlka „virtually useless“, nejlepší je automatická plazma. Pistole je o něco slabší.
- Stříbrné náboje jsou silné proti Vampiře.
- Duchy v E3 nápověda doporučuje střílet hůlkou ✅.

### Předměty a interakce

| Tvrzení | Stav |
|---|---|
| Lektvary (červený plná síla, modrý poloviční), magické oko, křišťálová koule, klíče ×4, ID karty ×2, svitky, pentagramy ×4 | ✅ přesně odpovídá OBJECTS |
| Truhly s bonusy (zdraví, munice, oči, koule) | ✅ Navíc existuje truhla s červeným klíčem |
| Trezory s číselným kódem | ✅ Kódy 333, 01532, 080993, 372535 |
| Knihovny a panely, závěsy, náhrobky a bedny k posouvání, výtah, schodiště, rádio, pojistková skříň, výbušné zdi, zrcadlo, transportní komora | ✅ Vše existuje jako typ dlaždice nebo objektu |
| Navíc v datech | **Dumb waiter** (výtah na jídlo jako teleport), **mizející chrliči** ve zdi (`ONE_SHOT`), **proměnlivá tabule** v pracovně, kamery `TRIGGER`, AI značky pro ústup a otáčení stráží (`RETREAT`, `TURN`, `FLEE`) a „hluchá“ podlaha |
| Cheaty | Upřesnění: existují 4 režimy (Omniscient, Omnipotent, Omnificent, Omnifarious) a F9/F10 přepínají automapu a radar monster |

### Konkrétní levely E1

| Tvrzení | Stav | Data |
|---|---|---|
| E1L2: trezor a výbušné zdi | ✅ | trezor s kódem 333, 30 výbušných dlaždic |
| E1L7: obnovení elektřiny | ✅ | pojistková skříň (`SPECIAL1`), 3 spouště |
| E1L8: posouvání náhrobků | ✅ | 11 posuvných objektů, 48 mizejících chrličů |
| E1L9: tanec na rádio | ✅ | `ACTIONSPOT – Defines dancing guards, level 9`. HINTS navíc uvádí, že se ti v tom levelu zaseknou zbraně. Styl Michaela Jacksona z dat ověřit nejde |
| E1L10: Dracula, pentagramy, zrcadlo | ✅ | Dracula ×1, `WARP_S1/S2` zrcadla |

### Technické parametry

| Tvrzení | Stav |
|---|---|
| 320×200, 256 barev | ✅ |
| Mapa 64×64, 2 B na pole, 8 192 B na mapu, hlavička 514 B | ✅ (2 B počet + 512 B neznámých dat) |
| Podlahy a stropy bez textur | ✅ IMG neobsahuje žádné textury podlah. Dlaždice „Floor 1–37“ jsou jen zóny místností |
| Grafické archivy nekomprimované | ✅ (ukládané po sloupcích) |
| GAME.PAL = barevná paleta | ❌ viz výše |
| Hudba MIDI, zvuky VOC | ✅ MIDI hraje přes AdLib s vlastní bankou nástrojů |

## Co z komunikace nešlo ověřit

Externí odkazy (GitHub projekty Nitemare3D-HD a OpenNitemare3D, Spriters Resource, itch.io extractor, dgray.com) jsem neověřoval. Tento rozbor se opírá jen o lokální soubory.

## Poznámka k licenci

Herní data jsou autorsky chráněná a `license.txt` zakazuje dekompilaci programu. Extractor čte jen datové soubory, `N3D.EXE` nijak neanalyzuje. Export včetně `viewer/data.js` je proto určený jen pro osobní použití a neměl by se zveřejňovat.

## Doporučený další krok

Mapy, textury, sprity i AI značky jsou teď v JSON a PNG a prohlížeč už umí základní 3D průchod. Remake v Three.js tak může začít rovnou z `database.json`. Zbývá zjistit pořadí snímků animací monster: kolik snímků připadá na chůzi, útok, zásah a smrt. Ze zbývajících formátů má největší cenu rozluštit 512 B hlavičku map a tabulku `0x0800–0xBBFF` v IMG.
