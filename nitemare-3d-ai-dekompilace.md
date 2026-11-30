# Nitemare 3D – dekompilace AI monster (DOS v2.0)

Rozbor vychází z vlastní dekompilace `N3D.EXE` ve složce `dos-game`. Hodnoty jsou přečtené z kódu originálu, nejsou převzaté z fanouškovských remaků.

## Postup

| Krok | Nástroj | Výsledek |
|---|---|---|
| Identifikace | SHA-256 `a3fa0233…ca485` | DOS v2.0, stejná binárka jako v `marek177/Nitemare3d-reversed` |
| Rozbalení 1 | deark, modul `diet` (DIET 1.44) | 116 606 B, SHA-256 `552d250e…2f301` (shodné s RE projektem) |
| Rozbalení 2 | deark, modul `exepack` | 178 080 B, plně rozbalený 16bitový MZ program (Borland C, large model) |
| Analýza | Ghidra 12.2 headless, JDK 25 | 580 funkcí, `re/n3d_dos20.c` (celý dekompilát) a `re/n3d_dos20.asm` |
| Opravy | vlastní skript `FixGuardSwitch.java` | Ghidra nerozpozná tabulky skoků `JMP CS:[BX+tab]`. Ručně jsem je dopsal a funkce dekompiloval znovu |

Adresy jsou ve tvaru `segment:offset` rozbaleného obrazu (načtení od segmentu 0x1000). Datové proměnné jsou `DS:xxxx`.

## Klíčové funkce

| Adresa | Funkce |
|---|---|
| `1bde:00d4` | herní tik: `ms × 8 / 1000` → **8 tiků za sekundu** |
| `1bde:0370` | jedna herní aktualizace (volá AI, střely, HUD) |
| `14c7:12b6` | smyčka přes všechna monstra (struktura 26 B, max. 100) |
| `14c7:0d80` | **rozcestník stavů 0x00–0x15** (tabulka skoků `14c7:0da0`) |
| `183d:117a` | inicializace monstra z mapy (strategie, typ útoku, počáteční stav) |
| `14c7:06d2` | zrak: dosah 8 polí, zorný úhel, přímá viditelnost |
| `14c7:07d2` | „může útočit?“ (zblízka do 1 pole, na dálku = vidí hráče) |
| `14c7:0938` | rozhodnutí o pohybu při pronásledování nebo útěku |
| `14c7:0422` | pohyb s kolizemi (sondy ±16 jednotek) |
| `14c7:0254` | test průchodnosti: stěny, objekty, dveře, hráč |
| `14c7:0b4c` | hlídka: značky TURN a RETREAT na středu dlaždice |
| `14c7:08a0` | **sluch**: výstřel vzbudí monstra v podlahové zóně |
| `14c7:0c30`, `14c7:0c6e` | chrlič vystupující ze zdi |
| `183d:0fa6` | rádio v E1L9: tanec monster |
| `14c7:1304` | příjem poškození: zásah, smrt, skóre |
| `183d:01c0` | poškození hráč → monstrum |
| `183d:0408` | **poškození monstrum → hráč** |
| `183d:1866` | zvuk útoku podle třídy |
| `1637:0700` | odečtení zdraví hráče, smrt hráče |

## Jednotky a čas

- **Pozice** objektů jsou v 1/64 pole (`>> 6` = dlaždice). Střed dlaždice je `& 63 == 32`.
- **AI běží na 8 Hz.** Animace monster mají 1 snímek na tik (125 ms) a všechny časovače jsou v ticích.
- **Rychlost:** pronásledující i hlídkující monstrum se pohybuje 8 jednotek za tik, tedy **1 pole za sekundu**. Netopýr je stejně rychlý jako mumie. Výjimkou jsou monstra se strategií 2 („bloudící“), která jdou dvojnásobnou rychlostí.

## Struktura monstra (26 B)

| Offset | Význam |
|---|---|
| +00/+01 | aktuální rozsah snímků (start, počet) |
| +06 | časovač (tiky) |
| +08 | index objektu (28B záznam s pozicí, třídou a snímkem) |
| +0A | strategie: 0 pronásleduje, 1 utíká ke dveřím, 2 bloudí, 3 chrlič ve zdi, 4 dělo |
| +0B / +0C | stav / následující stav |
| +0E | podlahová zóna (pro sluch) |
| +0F | sprite má 8 směrů |
| +10 | síla 0–255 (všechna monstra začínají na 255) |
| +11 | oktant natočení (0 = sever, po směru hodin) |
| +13 / +14 | rychlost x / y (jednotky za tik, se znaménkem) |
| +16 | typ útoku: 0 zblízka, 1 na dálku |
| +17 / +18 | „vidí hráče“ / „hráč je do 1 pole“ |

## Inicializace (`183d:117a`)

**Výchozí hodnoty:** strategie 0, útok na dálku, stav 07 (čeká), následující stav 02.

| Třídy (GUARDn) | Změna |
|---|---|
| Netopýr, Frankenstein, mumie, Drákula, netopýr-Drákula, duch (1, 2, 3, 10, 13, 19) | útok zblízka |
| Chrliči (11, 12) | útok zblízka, strategie 3 (ve zdi) |
| Penelope, Dr. Hamerstein (14, 15) | následující stav 0 |
| Dělo (18) | strategie 4, stav 0E |
| Tanečníci (26) | stav 0, následující 0 |

**Pohyb a strategie podle mapy:**
- **Hlídka:** pohyblivá varianta objektu (M/N, M/E, …) dostane rychlost 8 ve směru natočení a začíná ve stavu 08.
- **Třída dlaždice pod monstrem**, čtená z hlavičky MAP: RETREAT (B) nebo ACTIONSPOT (F) → strategie 2, FLEE (C) → strategie 1.

## Stavy (rozcestník `14c7:0d80`)

| Stav | Chování |
|---|---|
| 00 | přehrává rozsah snímků. Po uplynutí časovače přejde na následující stav |
| 01 | prodleva, potom stav 02 (probuzení zvukem) |
| 02 | **úlek**: zvuk, animace A (SEQDEF +52), pak stav 03 |
| 03 | může útočit? Ano → animace B (nápřah, +54) a stav 04. Ne → rozhodnutí o pohybu |
| 04 | **útok**: když stále může útočit, zvuk útoku a okamžité poškození hráče (žádný projektil). Pak animace C (+56) a stav 05 |
| 05 | rozhodnutí o pohybu (`14c7:0938`) |
| 06 | pohyb po dobu časovače, pak stav 03 |
| 07 | **čeká**: hledá hráče v zorném poli → stav 02 (chrlič místo toho začne vystupovat ze zdi) |
| 08 | **hlídka**: značky na středu dlaždice, pohyb, hledá hráče |
| 09 | speciální stav (Guard41 / skript) |
| 0A, 0B | bez akce |
| 0C, 0D | jen směrové snímky |
| 0E–10 | **dělo**: střílí jen při zapnutém proudu (`DS:4309`, přepíná ho ovládací panel v epizodě 2). Cyklus: animace, 8 tiků, zásah, pokud hráče vidí. Zvuk výstřelu jen ve stejné zóně |
| 11 | průchod dveřmi při útěku: monstrum se strategií 1 narazí na zavřené odemčené dveře (`14c7:0309`), zarovná se na jejich osu, otevře je a 32 tiků jimi běží. Pak se otočí k hráči a čeká (strategie 0) |
| 12 | smrt: dohraje snímky smrti. Současně snižuje bajt objektu +0x1A o 5 za tik (význam nejistý, nejspíš jas). Pak přejde na následující stav |
| 13 | chrlič: čeká 8–87 tiků, v tiku 8 zmizí zeď, pak 8 tiků vyjíždí (1 pole), potom stav 02 |
| 14 | tanec po zapnutí rádia: 112 tiků, posun +3 jednotky za tik, pak pronásleduje |
| 15 | zásah: animace D (+58), pak následující stav (viz Reakce na zásah) |

Opravená sémantika SEQDEF: **A (+52) = úlek, B (+54) = nápřah, C (+56) = dokončení útoku, D (+58) = zásah, +74 = smrt**. Kód čte D i smrt jako osm směrových rozsahů, ale v datech všech tří epizod je obsazený jen první. Rozsah +76 je ve všech datech prázdný.

## Zrak (`14c7:06d2`)

- **Dosah:** nejvýš 8 polí v ose X i Y (čtverec 17 × 17).
- **Zorný úhel** platí jen ve stavech 07 a 08: monstrum vidí ve vlastním oktantu a dvou sousedních (asi ±67°).
- **Přímá viditelnost:** paprsek po dlaždicích (`1aea:0cc0`).
- **Ochota útočit** (`14c7:07d2`): zorný úhel se neuplatňuje. Zblízka útočí, když je hráč do 65 jednotek (~1 pole) v obou osách. Na dálku útočí, kdykoli hráče vidí (≤ 8 polí).

## Sluch (`14c7:08a0`)

- **Kdy:** při výstřelu hráče se vezme podlahová zóna, ve které stojí (třída D v hlavičce mapy).
- **Jen jednou:** každá zóna se „probudí“ jednou za level.
- **Koho:** všechna monstra se strategií 0 ve stejné zóně, která čekají (07) nebo hlídkují (08). Ta dostanou zpoždění `random % 8` tiků (stav 01) a potom se leknou.

## Pronásledování (`14c7:0938`)

- **Strategie 2:** jde dál stejným směrem 8–15 tiků.
- **Strategie 1 při síle < 127:** běží k nejbližším viditelným dveřím, časovač 16.
- **Ostatní případy:** dx a dy k hráči v polovinách pole a náhoda `r = random & (vidí ? 7 : 3)`:
  - r = 0: složka, ve které je hráč v zákrytu, dostane +8 (úhyb).
  - r = 1: totéž s −8.
  - jinak: rychlost = znaménko(dx, dy) × 8, tedy přímo k hráči v 8 směrech.
- **Délka pohybu:** do 1 pole od hráče 8 tiků. Když ho nevidí, 24 tiků. Jinak 8–15 tiků, na těžké poloviční, na snadné dvojnásobná.
- **Pathfinding neexistuje.** Když jsou zablokované obě osy, monstrum náhodně otočí jednu složku. Zavřené odemčené dveře otevře.

## Poškození hráče (`183d:0408`)

Základ je `100 / vzdálenost_v_polích` (euklidovská, celočíselně), při vzdálenosti 0 je 100. Pak se upraví podle třídy:

| Monstrum | Poškození |
|---|---|
| Netopýr | `random & 7` (0–7) |
| Frankenstein, mumie | `random & 15` |
| Kostlivec | základ / 4 |
| Mrs. H, démon, Alien #1 | základ |
| Drákula, oba chrliči, netopýr-Drákula | `random & 31` |
| Dr. Hamerstein | 33 (v epizodě 3 nebo s příznakem `DS:430A`: 100) |
| Dělo | 100 |
| Ostatní | základ / 2 |

Obtížnost: těžká ×2, snadná ÷2. Nesmrtelnost hráče je `DS:4151`, nenápadnost monster `DS:4153`.

## Poškození monster (`183d:01c0`)

`raw = (projekce paty spritu − horizont) × 8 + random % 25`, pak dělitel podle třídy a zbraně. Netopýr, Frankenstein, mumie a kostlivec (třídy 8–0x0B) jsou mimo tabulku a dostávají plné poškození od všech zbraní. Obtížnost: snadná ×2, těžká ÷2. Strop je 255.

## Reakce na zásah (`14c7:1304`, rozskok `14c7:1442`)

Zásah, který monstrum nezabije: síla klesne o poškození. Čekající monstrum (07) navíc vydá zvuk úleku. Další krok závisí na strategii a stavu:

| Kdo | Co udělá |
|---|---|
| dělo (strategie 4) | nic |
| bloudící (strategie 2) | animace D, pak hlídka (08) |
| stav 03, 04 (útočí) | zásah ignoruje, útok dokončí |
| stav 07, 08, 15 (čeká, hlídkuje, už je zasažené) | animace D, pak rozhodnutí o pohybu (05) – rovnou pronásleduje, bez úleku |
| ostatní stavy | stav 15 (animace D), pak se vrátí do stavu, ve kterém bylo |

Smrtelný zásah: rozsah smrti (+74), zvuk smrti podle třídy (`183d:1922`), přičtení skóre a překreslení HUD.

## Hráč (`1637`, `16b0`, `17ed`, `183d`, `1aea`)

**Pohyb (`1bde:0230`):** krok = ms snímku / 4 jednotek. To je 250 jednotek/s, tedy 3,9 pole/s. Otáčení je 360 / 2800 stupňů za ms, tedy 128,6 °/s. Běh obojí zdvojnásobí. Snímková frekvence je 25 Hz (`DS:3CC2`), herní tik 8 Hz.

**Střelba (`16b0:0b43` → `183d:0c56`):**
- **Odstup v tikách** (`DS:143E`): plazma 2, hůlka 1, stříbrná pistole 3, automatická plazma 1.
- **Spoušť:** jen automatická plazma střílí při drženém tlačítku, ostatní zbraně chtějí nový stisk.
- **Typ zásahu:** pistole zasahuje okamžitě (režim `DS:4190` = 1). Ostatní zbraně pouštějí střelu (max. 8 naráz) rychlostí 2 × krok za snímek, tedy 7,8 pole/s. Střela zasáhne monstrum na stejné dlaždici do 10 jednotek v obou osách (`17ed:00c6`).

**Dělitele poškození monster (`183d:0206`):** index = třída objektu − 0x0C, třída = GUARDn + 7.

| Monstrum | plazma | hůlka | pistole | automat |
|---|---|---|---|---|
| G5 | 8 | 8 | 8 | 8 |
| G6 | 8 | 2 | 8 | 8 |
| G7, G10 Drákula, G13 | 8 | 8 | 2 | 8 |
| G8, G9 Baddie #1/#2 | 2 | 256 | 2 | 2 |
| G11, G12 chrliči | 4 | 4 | 4 | 4 |
| G14 Penelope | 0 (zpráva) | 0 | 0 | 0 |
| G15 Dr. Hamerstein | 0, v E3 vždy 3 | | | |
| G16 | 4 | 256 | 4 | 4 |
| G17 | 8 | 256 | 16 | 8 |
| G19 | 0 | 2 | 0 | 0 |
| G20, G21 | 2 | 2 | 2 | 2 |
| G22 | 8 | 8 | 8 | 8 |
| G23 | 8 | 0 | 8 | 8 |
| G24 | 4 | 0 | 4 | 4 |

Rozpor kolem Baddie #1/#2 byl chyba dřívějšího čtení: plazma je proti nim účinná, hůlka skoro neúčinná. Souhlasí to s nápovědou ve hře.

**Sbírání předmětů (`1aea:0718`, rozskok podle třídy 0x2F–0x3D):**

| Předmět | Účinek |
|---|---|
| Červený lektvar | +20 zdraví, modrý +10 (jen pod 100, strop 100) |
| Munice | +20 do zásobníku (jen pod 100, strop 100) |
| Zbraň | zásobník té zbraně nastaví na 50. Do ruky ji vezme jen tehdy, když hráč nedrží žádnou |
| Magické oko, křišťálová koule | +20 energie |

Oko spotřebuje 1 jednotku za 16 tiků (0,5/s), koule 1 jednotku za 8 tiků (1/s) (`183d:1dca`).

**Oheň (`183d:20dc`):** objekt CAUSTIC na dlaždici hráče ubírá každý tik 100 / 10 / 2 zdraví (velký, střední, malý). Vyskytuje se jen v E3L6–L9.

**Dveře (`1000:0aea`, `1000:0a40`):** polovina dveří jede 2 jednotky za snímek. Otevřené zůstanou 32 tiků (4 s), pak se zavřou, pokud v nich nic nestojí.

**Plazmové jádro (E2L10, `183d:2512`):** výbuch spustí každý 20. zásah.

**Konec levelu (`1d29:0a40`):** +5000 za všechna monstra a +5000 za všechny tajné panely. Do statistiky se nepočítá Penelope, Dr. Hamerstein, dělo ani tanečníci.

**Projekce a poškození od hráče (`183d:01c0`, `1c7d:0004`, `1c7d:0128`):** surové poškození = 8 × (pata spritu pod horizontem v px) + `random % 25`. Pata = 33600 × (šířka výřezu / 2) / hloubka, kde hloubka je kolmá vzdálenost v 1/64 pole × 1024 (sinusová tabulka `DS:17E8` má měřítko 1024). Pro výřez 304 px to dává 77,9 px na vzdálenost 1 pole.

**Truhly a trezory (`183d:0eb2`, `183d:0dae`):** první použití truhlu otevře (trezor se nejdřív zeptá na kombinaci, při chybě vypíše „not the correct combination“ a zůstane zavřený). Druhé použití vybere obsah, třetí vypíše „It's empty!“.

| Obsah | Účinek |
|---|---|
| Health | zdraví 100, +150 bodů |
| Ammo | plazma 100, stříbro a hůlka 100 jen pokud hráč tu zbraň má, +100 bodů |
| Eyes, Balls | energie oka nebo koule 100, +250 bodů |
| Key, ID card | klíč nebo karta |

„Pentagram“ v názvu truhly je jen motiv na víku. Pentagramy jako předměty jsou jen v E1L10.

**ID karty (`1000:0788`):** kontrolují se jen u dveří tříd 0x39/0x3A (dveře transportní komory v E3). Výtahy karty nekontrolují.

**Zvuky monster:** úlek `183d:1ae4`, smrt `183d:1922` (číslo události + 32 = slot v SND.DAT). Zásah, který monstrum nezabije, je bez zvuku. Drákula, Penelope, Dr. Hamerstein a dělo nemají zvuk smrti, netopýr z Drákuly nemá zvuk úleku. G20/G21 se lekají zvukem 45.

## Ověření hodnot převzatých od marek177

- **Body za zabití (`183d:012e`):** sedí přesně se všemi 24 druhy, navíc G25 = 50.
- **Obličej v HUD (`183d:06e3`):** index = (zdraví + 9) / 10, zdraví se ořízne na 100.
- **Zvuky sbírání (`183d:1a7e`, událost + 32 = slot):** klíč, karta, pentagram a svitek 81, lektvar 79, zbraň 82, munice 84, křišťálová koule 78, magické oko 83. Výstřel: plazma 65, hůlka 58, pistole 59 (`183d:1816`). Smrt hráče 42, výbuch 73, dveře otevřít 69 a zavřít 70.
- **Barvy podlahy a stropu:** údaj 0x0C/0x11 nesedí. Viz Vykreslování.

## Vykreslování

- **Podlaha a strop (`183d:2830`, `1156:0466`):** výplň výřezu zapisuje indexy palety přímo, strop 7 a podlaha 2. Přepsat je jde jen parametry `-c` a `-f` na příkazové řádce (`1476:0380`).
- **Ztmavení (`1156:016e`):** tabulka `DS:D20C`. Od složek každé barvy (0–63) odečte krok `[0, 4, 8, 12, 16, 20, 30, 40][úroveň]` a hledá nejbližší barvu palety. Běžná úroveň je 2 (parametr `-d`). Při zhasnutých světlech je úroveň 6 a podlaha i strop mají barvu 0.
- **Použití (`1201:057e`, `1156:05c6`):** sloupec stěny se přemapuje přes XLAT, jen pokud je ztmavení zapnuté. Za běžného světla se týká jen jedné orientace stěn, při tmě všech. Mlha ani ztmavení se vzdáleností v originálu nejsou. Sprity se nepřemapovávají.
- **Paleta:** posledních 768 bajtů souboru `game.pal`, každá složka >> 2 (`1277:02a6`).
- **Široké stěny:** obrázek stěny 128 px je motiv přes dvě sousední pole, ne světlá a tmavá varianta. Krby a knihovny v mapách stojí vždy ve dvojicích. Tmavší strana stěn vzniká jen přemapováním barev.

## Hudba v levelech (`183d:288c`, tabulka `DS:15BE`)

| Epizoda | L1–L10 |
|---|---|
| 1 | 11, 10, 8, 4, 5, 6, 7, 8, 12, 11 |
| 2 | 13, 2, 3, 4, 5, 6, 7, 8, 10, 11 |
| 3 | 15, 2, 3, 4, 5, 6, 7, 8, 10, 11 |

Úvod 1 (`1d29:07c6`), hlavní menu 12 (`1d29:274c`), statistiky po levelu 10 (`1d29:0a40`), rádio 3, závěr s `ENDING.FLI` 1.

## Skriptované události (`183d:2250`)

Dlaždice třídy G (TRIGGER1) a H (TRIGGER2) spouštějí podle epizody a levelu. Každá událost proběhne jednou za level (`DS:430A`, `DS:430B`):

| Level | Dlaždice | Co se stane |
|---|---|---|
| E1L7 | G | „Oh dear! The storm seems to have fused the lights!“ – tma (`DS:430E`), zvuk 98 |
| E1L7 | pojistková skříň | po bouřce: „Well done! You fixed the power!“, světla zpět (`183d:235c`) |
| E1L9 | G / H | zaseknutí / uvolnění zbraní (`DS:4198`), zvuk 100. Tanec u rádia zbraně neuvolní |
| E1L10 | G | „So! You have discovered me!“ a dvě další hrozby, hráč znehybní (`DS:4154`), ztratí nesmrtelnost a doktor ubírá 100 |
| E1L10 | H | „Look over there! It's Penelope and the evil Dr. Hamerstein!“ |
| E2L10 | G | „QUICK! Destroy the plasma core!“ |
| E3L1 | G | úvodní text epizody 3 o zničeném jádru |
| E3L10 | G | „Look! It's Penelope! Where's Dr. Hamerstein?“ |

**Další zprávy:**
- **Penelope:** zásah do ní vypíše „Watch out you clod! You almost hit me!“.
- **Konec E3:** zabití doktora vypíše „You've won! You've won!“.
- **Zrcadlo:** bez 4 pentagramů vypíše seznam chybějících (Good Health, Power, Good Sight, Knowledge), po průchodu „The mirror crack'd from side to side!“.
- **Rádio:** „Let's find some dance music!“.

**Ovládací panel (`183d:1276`, nabídka `2C08:1000`):** nabízí Open/Close remote doors (dveře tříd 0x3B/0x3C se stejným číslem), Enable/Disable remote cannons (proud `DS:4309`) a Cancel.

**Dveře (`1000:0598`):** použití je přepíná. Otevřené nebo otevírající se zavře (zvuk 70), zavřené otevře (zvuk 69).

## Pohyb hráče (`1637:0118`, `1c7d:0068`)

- **Úhel** je v celých stupních, 0 = sever, po směru hodin (`DS:4156`). Nastavení úhlu spočítá z tabulek sinu a kosinu (měřítko 1024, oříznuté dolů) Bresenhamovy přírůstky `DS:4172–4178` a vynuluje chybu.
- **Krok:** pohyb o N jednotek je N kroků po 1 jednotce v hlavní ose. Podle chyby se přidá krok ve vedlejší ose. Úkrok prohodí osy.
- **Kolize:** krok projde, když jsou volná obě pole na přední hraně, 28 jednotek ve směru pohybu a ±27 do stran. Neprůchodné jsou stěny (třídy 1–0x30), dveře mimo stav 0 nebo 4 a objekty tříd 8–0x2D (`10f7:0250`, příznak 2). Patří k nim i monstra a objekty „PERMEABLE“ (P), například pochodně a malé rostliny.
- **Použití (`1000:0704`):** sousední pole podle oktantu úhlu, tabulka `DS:0822` = [S, V, V, J, J, Z, Z, S] (sever pro 0–44° a 315–359°).
- **Klávesy (`16b0:05d6`):** stav `DS:3F50` má bity 0x02 vpřed, 0x04 vzad, 0x08 vlevo, 0x10 vpravo, 0x20 běh (dvojnásobný krok i otočení), 0x40 pomalu (krok 1), 0x80 střelba, 0x100 úkrok, 0x200 použití. Použití a střelba bez automatu reagují jen na nový stisk.
- **Start:** střed pole, úhel (číslo objektu START − 1) × 90.

## Přechody (`10f7:0484`)

Cílová dlaždice má číslo o posun vyšší než aktuální. Hledá se v mapě po sloupcích. Hráč vystoupí na první volné sousední pole v pořadí sever, východ, jih, západ (`10f7:0354`) a otočí se od dlaždice. Volné pole není stěna ani dveře, nestojí na něm blokující objekt a není to pole hráče.

| Třída | Co to je | Posun |
|---|---|---|
| 0x0D–0x14 | schody, dumb waiter | nabídka Climb up (+1) / Climb down (−1), nedostupný směr je zašedlý (`1d29:1bd4`) |
| 0x15–0x18 | zrcadlo | kontrola pentagramů (`183d:238e`) |
| 0x19–0x1C | zamčené dveře ve zdi | s klíčem („You use the red key“) projde hráč na druhou stranu téže dlaždice (`1d29:1e1a`) |
| 0x1D–0x24 | výtah | nabídka „Floor 1…n“ podle čísel dlaždic třídy, předvybrané aktuální patro (`1d29:1c76`) |

Ovládání dveří (`1000:0598`) při zhasnutých světlech (`DS:430E`) nefunguje.

## Ukázky (`16b0:0204`, `1d29:26fc`)

- **Soubor `DEMO.n`:** hlavička 3 × int16 = krok za snímek (`DS:455C`), otočení ve stupních (`DS:455E`) a krok běhu (`DS:4560`). Za ní záznamy po 8 B: klávesa z BIOSu (scan << 8 | ASCII), stav `DS:3F50` a číslo snímku `DS:4540` (uint32). Záznam vznikne při každé změně klávesy nebo stavu.
- **Hodnoty:** `DEMO.1` (duben 1994) má krok 15 a otočení 7 (asi 17 snímků/s), 275 záznamů a 1074 snímků. `DEMO.2` a `DEMO.3` (září 1994) mají krok 10 a otočení 5 (25 snímků/s), 524 a 422 záznamů. `demo.dat` je kopie `DEMO.1`.
- **Spuštění (menu Demo, `1d29:28ae`):** uloží volby, vypne cheaty, `srand(1)`, spustí hru a po skončení ukázku opakuje, dokud hráč nestiskne klávesu. Epizoda je první, pro kterou existuje `MAP.n` (`1d29:2696`), takže s `MAP.1` vždy 1. Epizoda 1 hraje mapu 11 (`MAP.1` má 11 map), ostatní level 1. Soubor je `demo.<epizoda>`.
- **Časování:** v režimu ukázky běží hra po snímcích. AI tik je jen v lichém snímku (`1bde:03c8`), krok hráče je pevný z hlavičky. Ve snímku se načte nejvýš jeden záznam, a to když je jeho číslo snímku ≤ `DS:4540`. Modální okna (nabídka výtahu, zprávy) čtou další záznamy se stejným číslem snímku, protože počítadlo během nich stojí.
- **Generátor náhody (`21ee:31f8`):** seed = seed × 0x343FD + 0x269EC3, výsledek bity 16–30.
- **Hudba:** při každém spuštění další skladba z tabulky `DS:15E6` = [13, 8, 15, 1].
- **Konec:** klávesa ukončí ukázku. Po vyčerpání záznamů se opakuje poslední stav, ukázka skončí smrtí nebo koncem levelu.

## Co zůstává otevřené

- **Stav 09:** jeho větve (Guard41, speciální kolize) nejsou rozebrané. V datech se zřejmě nepoužívá.
- **Pohyb tajných panelů a posouvání beden**, výtahy a dumb waiter. Remake je má podle dat, rychlosti nejsou ověřené.
- **Závěsy (třídy 0x3F/0x40):** dveře ve stavu 4 jsou průchozí a nedají se přepnout, není ale jisté, kde se stav 4 nastavuje.

## Soubory

Rozbalená binárka a dekompilát jsou v `nitemare/re/`. Kód je autorsky chráněný a slouží jen pro osobní rozbor.
