# Nitemare 3D – export komunikace

> Export obou předchozích otázek a odpovědí z tohoto chatu. Interaktivní obrazové prvky jsou nahrazeny popisy, diagram je převeden na Mermaid. Interní odkazy na citace, které nejsou samostatnými veřejnými URL, nejsou přeneseny; explicitní webové odkazy jsou zachovány. Obsah odpovědí nebyl znovu ověřován.

## Uživatel

Dosova hra nitemare, jake se daji sehnat podklady? Zdrojove kody, hd podklady pro textury, monstra atd.

## ChatGPT

Máš na mysli **Nitemare 3D (1994)** od Davida P. Graye, hororovou FPS pro MS-DOS a Windows 3.1, která grafikou a herním enginem připomíná Wolfenstein 3D.

Našel jsem překvapivě dobré podklady. Existují dvě veřejné implementace enginu, nástroje pro extrakci původní grafiky, editor map a dokonce modernizovaná verze běžící přímo v prohlížeči.

*Obrazové ukázky v původní odpovědi: DOS gameplay v sídle a podzemí, monstra ve Windows verzi 2.0.*

### 1. Dostupné zdrojové kódy

#### Nitemare3D-HD – C / WebAssembly (nejzajímavější projekt)

Moderní verze založená na statické rekompilaci původní Windows hry. Zachovává její herní logiku, nepřátele, zbraně a úrovně.

- [GitHub – nitemare3d-hd](https://github.com/rubymatrix/nitemare3d-hd)
- [Spustit hru v prohlížeči](https://nitemare3d.everydaypreview.com)

#### OpenNitemare3D – C# / C

Nezávislá open-source implementace původního enginu. Obsahuje dokumentaci binárních formátů, načítání map a grafiky.

- [GitHub – OpenNitemare3D](https://github.com/BBQGiraffe/OpenNitemare3D)
- Licence: GPL-3.0. Projekt není kompletně dokončený.

Projekt Nitemare3D-HD nabízí dynamické osvětlení, stíny, 60 FPS, širokoúhlé zobrazení, modernizovaný HUD, ovládání myší a dokonce kooperativní multiplayer. Pro sestavení vyžaduje originální herní soubory.

Původní autorské zdrojové kódy se mi veřejně dostupné najít nepodařilo. Tyto dva projekty ale představují velmi dobrý výchozí bod.

### 2. Originální grafika, monstra a zbraně

Velmi dobrý zdroj je **[The Spriters Resource – Nitemare 3D](https://www.spriters-resource.com/ms_dos/nitemare3d/)**. Aktuálně obsahuje 37 sad grafických podkladů, z toho 27 sad nepřátel včetně animačních snímků.

*Obrazové ukázky: Frankenstein, Dracula, kostlivec, mumie, duch a chrlič.*

K dispozici jsou také [zbraně a HUD v PNG](https://www.spriters-resource.com/ms_dos/nitemare3d/asset/257353/), dekorace, předměty, projektily, fonty a herní obrazovky.

Zajímavostí je, že od DOS verze 2.0 byla část ručně kreslených monster nahrazena předrenderovanými obrázky ze 3D modelů.

### 3. Extrakce všech herních dat

**[Nitemare 3D Extractor 1.0.1](https://adambiser.itch.io/game-data-extractors)**

Specializovaný nástroj pro Windows, aktualizovaný v květnu 2024. Je napsaný ve Visual Basic 6.

Pro vlastní automatickou extrakci přes Node.js jsou navíc zdokumentované formáty herních souborů.

| Soubor | Obsah | Cílový formát |
|---|---|---|
| `IMG.1` | Grafika první epizody | PNG |
| `IMG.2` | Grafika druhé epizody | PNG |
| `IMG.3` | Grafika třetí epizody | PNG |
| `MAP.1` | Mapy první epizody | JSON |
| `MAP.2` | Mapy druhé epizody | JSON |
| `MAP.3` | Mapy třetí epizody | JSON |
| `GAME.PAL` | Barevná paleta | RGB |
| `UIF.DAT` | Menu a uživatelské rozhraní | PNG |
| `SND.DAT` | Hudba a zvukové efekty | MIDI, WAV |
| `*.EXE` | Herní logika | Reverzní inženýrství |

Grafické archivy obsahují nekomprimovaná obrazová data. Existují i ukázky zdrojových kódů pro jejich dekódování.

**Dokumentace:** [Reverse engineering formátů Nitemare 3D](https://retrocomputing.stackexchange.com/questions/11996/how-can-i-extract-game-data-from-nitemare-3d-files/12028)

### 4. HD textury a 3D modely

Kompletní veřejně dostupný HD texture pack ani kompletní sadu původních 3D modelů monster se mi nepodařilo dohledat.

Existují však následující možnosti:

| Projekt / nástroj | Využití |
|---|---|
| [Nitemare3D-HD](https://github.com/rubymatrix/nitemare3d-hd) | Upscaling textur a spritů 2× až 6× |
| [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN) | AI zvětšování původní grafiky |
| [Upscayl](https://github.com/upscayl/upscayl) | Hromadné AI zvětšování obrázků |
| [ambientCG](https://ambientcg.com/) | Náhradní HD/PBR textury |
| [Poly Haven](https://polyhaven.com/textures) | Kvalitní textury materiálů |
| [Nitemare: Hugo's Revenge](https://www.moddb.com/downloads/nitemare-hugos-revenge) | Fanouškovská modifikace s grafikou původní hry |

Nitemare3D-HD používá pro herní grafiku především algoritmy Scale2x a Scale3x, nikoliv kompletně překreslené HD textury.

Pro moderní remake bych použil například následující typy textur:

- Kamenné zdi
- Tapety
- Dřevěné obložení
- Dveře
- Podlahy
- Cihlové zdi

### 5. Mapy a editor úrovní

K dispozici je editor **[WDC – Wolfenstein Data Compiler](https://adambiser.itch.io/wdc)**, který podporuje také import a úpravu map Nitemare 3D.

[Návod na editaci map Nitemare 3D](https://itch.io/t/45972/how-to-edit-nitemare-3d-maps-with-wdc)

Samotný formát map je poměrně jednoduchý:

| Parametr | Hodnota |
|---|---:|
| Šířka mapy | 64 polí |
| Výška mapy | 64 polí |
| Počet polí | 4 096 |
| Velikost jednoho pole | 2 bajty |
| Velikost jedné mapy | 8 192 bajtů |
| Úvodní hlavička souboru | 514 bajtů |

Každé pole obsahuje identifikátor dlaždice a identifikátor objektu. Význam všech dat v hlavičce není v dokumentaci OpenNitemare3D plně objasněný.

### 6. Nejdůležitější zdrojové soubory

V repozitáři OpenNitemare3D bych se zaměřil na tyto soubory:

| Zdrojový kód | Využití |
|---|---|
| [Img.cs](https://github.com/BBQGiraffe/OpenNitemare3D/blob/master/Img.cs) | Načítání grafiky |
| [Dat.cs](https://github.com/BBQGiraffe/OpenNitemare3D/blob/master/Dat.cs) | Extrakce archivů |
| [Pcx.cs](https://github.com/BBQGiraffe/OpenNitemare3D/blob/master/Pcx.cs) | Dekódování PCX obrázků |
| [Level.cs](https://github.com/BBQGiraffe/OpenNitemare3D/blob/master/Level.cs) | Načítání levelů |
| [ImageConsts.cs](https://github.com/BBQGiraffe/OpenNitemare3D/blob/master/ImageConsts.cs) | Identifikátory grafiky |
| [EntityParser.cs](https://github.com/BBQGiraffe/OpenNitemare3D/blob/master/EntityParser.cs) | Zpracování herních objektů |
| [ObjectType.cs](https://github.com/BBQGiraffe/OpenNitemare3D/blob/master/ObjectType.cs) | Typy objektů |
| [Guard.cs](https://github.com/BBQGiraffe/OpenNitemare3D/blob/master/Guard.cs) | Logika nepřátel |
| [PlayerWeapon.cs](https://github.com/BBQGiraffe/OpenNitemare3D/blob/master/PlayerWeapon.cs) | Logika zbraní |
| [SoundConsts.cs](https://github.com/BBQGiraffe/OpenNitemare3D/blob/master/SoundConsts.cs) | Identifikátory zvuků |

### 7. Vlastní remake přes TypeScript a Three.js

Vzhledem k tomu, že se zajímáš o portování Albionu a Doomu do prohlížeče, je Nitemare 3D další velmi vhodný kandidát. Geometrie map je jednodušší než u Doomu.

```mermaid
flowchart TD
    A[Originální herní data: IMG, MAP, DAT, PAL] --> B[Node.js asset extractor]
    B --> C[Textury: PNG]
    B --> D[Monstra: PNG / GLB]
    B --> E[Mapy: JSON]
    B --> F[Audio: WAV / OGG]
    C --> G[TypeScript + Three.js]
    D --> G
    E --> G
    F --> G
    G --> H[3D geometrie, PBR materiály, světla, AI nepřátel, kolize, animace]
```

Navrhovaná struktura vyexportovaných dat:

```text
assets/
├── textures/
│   ├── walls/
│   ├── floors/
│   ├── ceilings/
│   └── doors/
├── monsters/
│   ├── dracula/
│   ├── frankenstein/
│   ├── skeleton/
│   └── mummy/
├── weapons/
├── items/
├── decorations/
├── maps/
│   ├── e1m1.json
│   ├── e1m2.json
│   └── ...
├── sounds/
├── music/
└── ui/
```

### 8. Kde získat původní hru

- [Oficiální stránky Davida Graye](https://www.dgray.com/n3dpage.htm) – kompletní trilogie, DOS i Windows verze, prohlížeč map a průvodce hrou.
- [DOS Games Archive](https://www.dosgamesarchive.com/download/nitemare-3d/) – shareware verze.
- [DOS verze 2.0 – ZIP](https://www.dosgamesarchive.com/file/nitemare-3d/nite3d20) – vhodná pro první experimenty.

Původní grafika a herní data jsou stále autorsky chráněné, na rozdíl od samotného nezávislého GPL enginu.

**Doporučuji jako první krok vytvořit univerzální Node.js extractor**, který z originální instalace automaticky vyexportuje všechny textury, monstra, animační snímky, zbraně, mapy a zvuky. Potom by bylo možné v Three.js vytvořit prohlížeč všech úrovní, přepínat mezi originální a HD grafikou a postupně doprogramovat samotnou hru.

---

## Uživatel

Dej mne informace o plne verzi hry, kolik je tam zbrani, Monster, levelu, cil hry a dalsi veci, co ti prijdou zajímavé

## ChatGPT

### Nitemare 3D – kompletní trilogie

Nitemare 3D je zajímavá především tím, že nejde pouze o klasickou střílečku ve stylu Wolfenstein 3D. Poměrně velká část hry je založená na logických hádankách, hledání tajných průchodů a používání správných zbraní proti konkrétním nepřátelům.

| Parametr | Hodnota |
|---|---:|
| Oficiální počet levelů | 30 |
| Epizody | 3 |
| Druhy zbraní | 4 |
| Úrovně obtížnosti | 3 |

| Parametr | Informace |
|---|---|
| Rok vydání | 1994 |
| Vývojář | Gray Design Associates |
| Autor | David P. Gray |
| Hlavní postava | Hugo |
| Hlavní padouch | Dr. Hamerstein |
| Zachraňovaná postava | Penelope |
| Platformy | MS-DOS, Windows 3.1 |
| Žánr | FPS, horor, adventura |
| Hudba | David B. Schultz |
| Grafika | Texturovaný raycasting, 2D sprity |
| Multiplayer | V původní hře není |
| Předchozí díl | Hugo III: Jungle of Doom |

### 1. Příběh a jednotlivé epizody

Šílený vědec Dr. Hamerstein unesl Hugovu přítelkyni Penelope, na které chce provádět experimenty. Hugo musí proniknout do jeho sídla, zničit zdroj jeho moci, porazit jej a zachránit Penelope.

#### Epizoda 1 – A House of Horrors

10 levelů. Strašidelný dům, knihovny, kuchyně, zahrady, hřbitovy a tajné místnosti. Cílem je najít magické zrcadlo a proniknout na druhou stranu.

Původně dostupná zdarma jako shareware.

#### Epizoda 2 – The Plasma Core

10 levelů. Podzemní prostory, laboratoře, technologické chodby a roboti. Cílem je zničit plazmové jádro, které je zdrojem doktorovy moci.

#### Epizoda 3 – Death or Glory

10 levelů. Temné gotické prostory, démoni, mimozemská stvoření a nebezpečnější nepřátelé. Cílem je definitivně porazit Dr. Hamersteina a osvobodit Penelope.

### 2. Všechny čtyři zbraně

Zbraně se neliší pouze silou a rychlostí střelby. Každý typ nepřítele má jinou odolnost vůči jednotlivým druhům útoku.

| Zbraň | Munice | Charakteristika |
|---|---|---|
| Plasma Gun | Plazma | Základní energetická zbraň |
| Magic Wand | Magická energie | Účinná proti magickým stvořením |
| Pistol | Stříbrné náboje | Vhodná proti nadpřirozeným nepřátelům |
| Auto Repeat Plasma Gun | Plazma | Automatická rychlopalná varianta |

*Obrazová ukázka: sprite sheet všech čtyř zbraní a HUD.*

Ve hře tedy existují tři základní druhy munice, přičemž obě plazmové zbraně využívají společnou zásobu. Kouzelná hůlka je například výrazně účinnější proti duchům než plazmová zbraň. Roboti jsou naopak odolní vůči magii.

### 3. Monstra a nepřátelé

V grafických archivech bylo identifikováno přibližně **27 sad nepřátelských spritů**. Tento počet ale nemusí odpovídat počtu samostatných druhů monster, protože některé mají alternativní varianty nebo transformace.

Přehled dohledaných nepřátel:

| Nepřítel | Charakteristika |
|---|---|
| Bat | Netopýr |
| Frankenstein | Frankensteinovo monstrum |
| Mummy | Mumie |
| Skeleton | Kostlivec, vrhá ohnivé projektily |
| Mrs. H | Ženská nepřátelská postava |
| Zelda | Čarodějnice |
| Vampira | Upírka |
| Dracula | Upír, dokáže se přeměnit v netopýra |
| Gargoyle I | Hřbitovní chrlič |
| Gargoyle II | Zahradní chrlič |
| Baddie I | Nepřítel v modrém kabátě |
| Baddie II | Nepřítel v zeleném kabátě |
| Werewolf | Vlkodlak |
| Ghost | Duch |
| Robot | Robotický nepřítel |
| Demon | Démon |
| Alien | Mimozemské stvoření |
| Cannon | Stacionární střelecká past |
| Dr. Hamerstein | Hlavní protivník |

Část názvů pochází přímo z identifikátorů v [ObjectType.cs](https://github.com/BBQGiraffe/OpenNitemare3D/blob/master/ObjectType.cs). Kompletní seznam všech variant, jejich životů, poškození a rychlostí se mi zatím nepodařilo spolehlivě ověřit.

### 4. Předměty, které lze sbírat

| Předmět | Funkce |
|---|---|
| Červený lektvar | Doplnění zdraví |
| Modrý lektvar | Slabší doplnění zdraví |
| Magické oko | Energie pro minimapu |
| Křišťálová koule | Energie pro radar nepřátel |
| Plazmový článek | Munice |
| Kniha kouzel | Munice pro magickou hůlku |
| Stříbrné náboje | Munice pro pistoli |
| Červený klíč | Otevírání dveří |
| Zelený klíč | Otevírání dveří |
| Modrý klíč | Otevírání dveří |
| Žlutý klíč | Otevírání dveří |
| Červená ID karta | Přístup |
| Žlutá ID karta | Přístup |
| Svitek | Obsahuje například kód k trezoru |
| Pentagramy | Bonusy nebo součást hádanek |

Existují také truhly obsahující bonusy ke zdraví, munici, magickým očím a křišťálovým koulím.

### 5. Interaktivní prostředí

Na svou dobu má hra poměrně propracovanou interakci s okolím.

| Objekt | Interakce |
|---|---|
| Knihovna | Odsunutí a odhalení tajného průchodu |
| Obraz | Ukrytý panel |
| Závěs | Odhalení prostoru za závěsem |
| Trezor | Zadání číselného kódu |
| Truhla | Získání předmětů |
| Náhrobek | Posouvání |
| Bedny | Posouvání a blokování průchodů |
| Výtah | Přechod mezi částmi mapy |
| Schodiště | Přechod mezi patry |
| Rádio | Aktivace speciální události |
| Pojistková skříň | Obnovení elektrického napájení |
| Zničitelná zeď | Odhalení průchodu střelbou |
| Magické zrcadlo | Přechod do jiné dimenze |
| Portál | Přechod do dalšího levelu |

### 6. Herní mechanismy

#### Minimapa a radar

Na rozdíl od většiny tehdejších stříleček není minimapa neomezeně dostupná.

- Magická oka napájejí zobrazení mapy.
- Křišťálové koule napájejí detekci nepřátel.
- Indikátor upozorňuje na blízkost tajného panelu.
- Radar spotřebovává vlastní zásobu energie.

#### Statistiky levelu

Hra sleduje skóre, zbývající nepřátele, nenalezené tajné panely, klíče a aktuální souřadnice hráče. Díky tomu je možné usilovat o kompletní vyčištění každé mapy.

#### Systém soubojů

Zajímavé je, že hra nemá klasický útok pěstí ani jinou záložní zbraň bez munice. Pokud spotřebuješ všechny náboje, můžeš se dostat do neřešitelné situace.

Také je možné nesprávným vyřešením hádanky zablokovat další postup. Ukládání hry je proto velmi důležité.

### 7. Tajné levely a zajímavé hádanky

**Tajný level je součástí první epizody a má číslo 5.** Při standardním průchodu se hráč dostane ze čtvrtého levelu přímo do šestého.

| Level | Zajímavost |
|---|---|
| E1M2 | Trezor a zničitelné stěny |
| E1M4 | Vstup do tajného levelu |
| E1M5 | Tajný level |
| E1M7 | Pasti a obnovení elektřiny |
| E1M8 | Posouvání náhrobků |
| E1M9 | Tančící monstra, která reagují na rádio |
| E1M10 | Dracula, čtyři pentagramy a magické zrcadlo |

V devátém levelu je například skupina monster blokující cestu. Místo jejich zastřelení musíš zapnout rádio, aby začala tančit ve stylu Michaela Jacksona a uvolnila průchod.

Další zajímavost: kód jednoho z trezorů `01532` odpovídá poštovnímu směrovacímu číslu města Northborough v Massachusetts, kde podle autora speedrunu žil tvůrce hry.

### 8. Rozdíly mezi původními verzemi

| DOS 1.x | DOS 2.0 |
|---|---|
| Ručně kreslená monstra a původní pixelart. | Předrenderovaná monstra vytvořená pomocí 3D modelů. |

Verze 2.0 změnila grafiku většiny monster a portrét hráče v HUD. Předměty a dekorace zůstaly převážně stejné. Pro remake by tedy bylo zajímavé získat grafické archivy obou verzí.

### 9. Technické parametry pro vlastní remake

| Parametr | Hodnota |
|---|---|
| Rozlišení DOS verze | 320 × 200 px |
| Barevná paleta | 256 barev |
| Rozměr mapy | 64 × 64 polí |
| Počet polí na mapu | 4 096 |
| Geometrie | Pravoúhlé stěny |
| Podlahy a stropy | Bez textur |
| Nepřátelé | Animované 2D sprity |
| Hudba | MIDI |
| Formát map | Binární |
| Formát zvuků | VOC / PCM podle verze |

### 10. Porovnání s Doomem a Wolfensteinem

| Vlastnost | Nitemare 3D | Doom II | Wolfenstein 3D |
|---|---:|---:|---:|
| Rok vydání | 1994 | 1994 | 1992 |
| Levely | 30 | 32 | 60 |
| Zbraně | 4 | 9 | 4 |
| Logické hádanky | Výrazné | Omezené | Omezené |
| Posouvání předmětů | Ano | Ne | Ne |
| Číselné kódy | Ano | Ne | Ne |
| Radar nepřátel | Ano | Ne | Ne |
| Odolnost monster podle typu zbraně | Ano | Ne jako hlavní mechanika | Ne |
| Texturované podlahy a stropy | Ne | Ano | Ne |
| Nepravoúhlá geometrie | Ne | Ano | Ne |

### 11. Co bych zachoval a co modernizoval v Three.js remaku

| Oblast | Modernizace |
|---|---|
| Mapy | Zachovat originální rozložení všech 30 levelů |
| Stěny | HD PBR textury |
| Podlahy | Nové textury odpovídající prostředí |
| Stropy | Textury a prostorové detaily |
| Monstra | Animované 3D modely GLB |
| Zbraně | Plnohodnotné 3D modely |
| Osvětlení | Dynamická světla a stíny |
| Dveře | Plynulé animace |
| Hudba | Originální MIDI nebo vlastní orchestrální úprava |
| Minimapa | Zachovat spotřebu energie |
| Hádanky | Zachovat původní mechanismy |
| Umělá inteligence | Lepší navigace nepřátel |
| Statistiky | Evidence všech sebraných předmětů a tajných míst |
| Editor map | Webový editor vlastních levelů |

### 12. Kompletní originální hra

Na [oficiálních stránkách autora](https://dgray.com/n3dpage.htm) je nabízená kompletní trilogie, která obsahuje DOS i Windows verzi, všech 30 levelů, cheaty, prohlížeč map se všemi tajnými místy a třicetistránkového průvodce řešením hry.

**Pro případný remake bych jako další krok doporučil rozebrat všech 30 map a sestavit kompletní herní databázi:** počty monster v jednotlivých levelech, jejich životy, poškození, odolnost vůči zbraním, seznam textur, předmětů, pastí a podmínek pro dokončení každého levelu. To by poskytlo poměrně přesnou specifikaci celé původní hry.
