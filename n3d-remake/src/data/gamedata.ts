// Načtení originálních souborů z public/original a jejich převod do herních struktur.
import { DefTable, Demo, ImgArchive, Pcx, RawMap, datEntryFull, decodePCX, decodeVOC, parseDat, parseDemo, parseImg, parseMaps, parseTable } from './formats';

export interface EpisodeData {
  n: number;
  title: string;
  walls: DefTable;
  objects: DefTable;
  img: ImgArchive;
  maps: RawMap[];
  tileClass: Uint8Array;   // třída dlaždice (písmeno) z hlavičky MAP.n
}
export interface Sample { rate: number; samples: Float32Array; }
export interface GameData {
  episodes: (EpisodeData | null)[];
  palette: Uint8Array;           // 768 B RGB
  pal32: Uint32Array;            // ABGR pro ImageData / DataTexture
  ui: Map<number, Pcx>;          // obrazovky UIF.DAT (index položky)
  sounds: Map<number, Sample>;   // SND.DAT index položky → vzorek
  music: Map<number, Uint8Array>;// SND.DAT 1–15 MIDI
  ending: Uint8Array | null;
  /** DEMO.1–3: ukázky. Originál přehrává DEMO.n na mapě 11 epizody 1 (n = 1) nebo na levelu 1 epizody n. */
  demos: (Demo | null)[];
}

export const EPISODE_TITLES = ['A House of Horrors', 'The Plasma Core', 'Death or Glory!'];

async function fetchBin(name: string): Promise<Uint8Array | null> {
  try {
    const r = await fetch(`original/${name}`);
    if (!r.ok) return null;
    const ct = r.headers.get('content-type') ?? '';
    if (ct.includes('text/html')) return null; // Vite vrací index.html pro neexistující soubor
    return new Uint8Array(await r.arrayBuffer());
  } catch {
    return null;
  }
}
const text = (b: Uint8Array) => new TextDecoder('latin1').decode(b);

export async function loadGameData(progress: (msg: string) => void): Promise<GameData> {
  progress('UIF.DAT');
  const uifBuf = await fetchBin('UIF.DAT');
  if (!uifBuf) throw new Error('Chybí herní data. Spusť „npm run setup-data“ (kopíruje ../dos-game do public/original).');
  const ui = new Map<number, Pcx>();
  parseDat(uifBuf).forEach((e, i) => {
    const full = datEntryFull(uifBuf, i);
    if (full[0] === 0x0a && full[1] === 5) ui.set(i, decodePCX(full));
  });
  const palette = ui.get(4)?.pal ?? ui.get(3)!.pal!;
  const pal32 = new Uint32Array(256);
  for (let i = 0; i < 256; i++) pal32[i] = 0xff000000 | (palette[i * 3 + 2] << 16) | (palette[i * 3 + 1] << 8) | palette[i * 3];

  const episodes: (EpisodeData | null)[] = [];
  for (let n = 1; n <= 3; n++) {
    progress(`epizoda ${n}`);
    const [mapB, imgB, wallsB, objsB] = await Promise.all([fetchBin(`MAP.${n}`), fetchBin(`IMG.${n}`), fetchBin(`WALLS.${n}`), fetchBin(`OBJECTS.${n}`)]);
    if (!mapB || !imgB || !wallsB || !objsB) { episodes.push(null); continue; }
    const parsed = parseMaps(mapB);
    episodes.push({
      n, title: EPISODE_TITLES[n - 1],
      walls: parseTable(text(wallsB)), objects: parseTable(text(objsB)),
      img: parseImg(imgB), maps: parsed.maps, tileClass: parsed.tileClass,
    });
  }

  progress('SND.DAT');
  const sounds = new Map<number, Sample>();
  const music = new Map<number, Uint8Array>();
  const sndBuf = await fetchBin('SND.DAT');
  if (sndBuf) {
    parseDat(sndBuf).forEach((e, i) => {
      if (!e.len) return;
      if (e.data[0] === 0x4d && e.data[1] === 0x54) music.set(i, datEntryFull(sndBuf, i));
      else { const s = decodeVOC(e.data); if (s) sounds.set(i, s); }
    });
  }
  const ending = await fetchBin('ENDING.FLI');
  const demos = await Promise.all([1, 2, 3].map(async (n) => { const b = await fetchBin(`DEMO.${n}`); return b ? parseDemo(b) : null; }));
  return { episodes, palette, pal32, ui, sounds, music, ending, demos };
}
