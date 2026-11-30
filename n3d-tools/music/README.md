# Hudba Nitemare 3D přes AdLib (OPL2)

`render_worx.c` přehraje MIDI skladby ze `SND.DAT` stejně jako AdLib ovladač knihovny **WORX Toolkit 2.1**,
kterou používá DOS verze 2.0. Emulace čipu je **Nuked OPL3** (LGPL 2.1, `nuked_opl3/`) v režimu OPL2.

Model ovladače vychází z disassembleru `N3D.EXE` (segment `25BF`):

| Adresa | Co dělá |
|---|---|
| `5973` | banka nástrojů = položka 0 v `SND.DAT` (IBK), z každého nástroje 11 bajtů |
| `37D1` | nahrání nástroje do hlasu (registry 20/40/60/80/E0, C0) |
| `3A4D` | rozcestník MIDI zpráv: nota, ovladač, změna nástroje. Pitch bend a aftertouch ignoruje |
| `3B5B` | přidělení hlasu: 9 melodických (6 v rytmickém režimu). Když nic není volné, tón se zahodí |
| `3CB9` | frekvence z vlastní tabulky F-čísel, transpozice −12. Hlasitost nosné jen z CC7, rychlost úhozu ignoruje |
| `3941` | CC7 hlasitost, CC103 zapnutí rytmického režimu (bicí na kanálu 10 přes rytmickou sekci), CC123 ticho |
| `458C` | konec skladby: reset čipu a hraní od začátku |

Vyrenderování všech skladeb: `./render-all.sh ../../dos-game/SND.DAT ../../n3d-remake/public/original/music`
(potřebuje `cc` a `ffmpeg` s libmp3lame). Výsledné MP3 jsou odvozené z herních dat – nechte je jen lokálně.
