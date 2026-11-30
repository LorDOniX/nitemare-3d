// Parsery originálních datových formátů Nitemare 3D (DOS verze 2.x).
// Všechny formáty byly ověřeny proti instalaci hry; viz nitemare-3d-overeni.md.

export const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
export const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

// ------------------------------------------------------------ WALLS.n / OBJECTS.n
export interface DefRow {
  id: number;
  code: string;
  image: string;
  type: string;
  name: string;
}
export type DefTable = Map<number, DefRow>;

/** Autorovy textové tabulky: "0001 1010 TILES001.DR01   WALL       Dining Room - Plain" */
export function parseTable(text: string): DefTable {
  const out: DefTable = new Map();
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const m = line.match(/^([0-9a-fA-F]{4})\s+(\S{4})\s+(\S+)\s+(\S+)\s+(.*)$/);
    if (!m) continue;
    const id = parseInt(m[1], 16);
    if (out.has(id)) continue; // první výskyt vyhrává (jako originál)
    out.set(id, { id, code: m[2], image: m[3], type: m[4], name: m[5].trim() });
  }
  return out;
}

// ------------------------------------------------------------ MAP.n
export interface RawMap { tiles: Uint8Array; objects: Uint8Array; }
/**
 * u16 počet, 256 B tříd dlaždic + 256 B tříd objektů (písmena 'A'=TURN, 'B'=RETREAT, 'C'=FLEE,
 * 'D'=podlahová zóna, 'E'=SAFESPOT, 'F'=ACTIONSPOT, 'G'=TRIGGER…; čte je EXE do DS:D30E),
 * pak N × 64×64 × {dlaždice, objekt}; index = y*64 + x
 */
export function parseMaps(buf: Uint8Array): { maps: RawMap[]; tileClass: Uint8Array; objClass: Uint8Array } {
  const count = u16(buf, 0);
  const tileClass = buf.slice(2, 258), objClass = buf.slice(258, 514);
  const maps: RawMap[] = [];
  for (let m = 0; m < count; m++) {
    const base = 514 + m * 8192;
    const tiles = new Uint8Array(4096), objects = new Uint8Array(4096);
    for (let i = 0; i < 4096; i++) { tiles[i] = buf[base + i * 2]; objects[i] = buf[base + i * 2 + 1]; }
    maps.push({ tiles, objects });
  }
  return { maps, tileClass, objClass };
}

// ------------------------------------------------------------ IMG.n
export interface Picture { w: number; h: number; px: Uint8Array; /* řádky shora dolů, indexy palety */ }
export interface SeqRange { start: number; count: number; }
/**
 * 90bajtový popis sekvence (tabulka 0x0800–0xBBFF, 512 záznamů, stejné indexy jako tabulka offsetů).
 *  +0 u16 perioda animace (ms, 0 = jen na podnět), +2 počet snímků, +3 1 = směrové (8 oktantů),
 *  +4..  8× stání, 8× chůze, 8× chůze 2 (po {start, počet}),
 *  +52 úlek, +54 nápřah, +56 úder/výstřel, +58 zásah, +74 smrt (ověřeno dekompilací 14c7:0d80 a 14c7:1304;
 *  v datech všech tří epizod je obsazen vždy jen první z osmi směrových rozsahů).
 */
export interface SeqDef {
  period: number;
  frames: number;
  directional: boolean;
  stand: SeqRange[];
  walk: SeqRange[];
  walk2: SeqRange[];
  alert: SeqRange; windup: SeqRange; strike: SeqRange; hurt: SeqRange; death: SeqRange;
}
export interface ImgArchive {
  pictures: Picture[];
  /** slot 0–255 stěny, 256–511 objekty → index prvního obrázku nebo -1 */
  slotFirst: Int32Array;
  seq: SeqDef[];
}
export function parseImg(buf: Uint8Array): ImgArchive {
  const offsets: number[] = [];
  for (let i = 0; i < 512; i++) offsets.push(u32(buf, i * 4));
  const start = Math.min(...offsets.filter((o) => o > 0));
  const pictures: Picture[] = [];
  const byOffset = new Map<number, number>();
  for (let p = start; p + 10 <= buf.length;) {
    const w = buf[p], h = buf[p + 1];
    const col = buf.subarray(p + 10, p + 10 + w * h);
    const px = new Uint8Array(w * h);
    for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) px[y * w + x] = col[x * h + y];
    byOffset.set(p, pictures.length);
    pictures.push({ w, h, px });
    p += 10 + w * h;
  }
  const slotFirst = new Int32Array(512).fill(-1);
  offsets.forEach((o, i) => { if (o && byOffset.has(o)) slotFirst[i] = byOffset.get(o)!; });
  const seq: SeqDef[] = [];
  for (let i = 0; i < 512; i++) {
    const d = buf.subarray(0x800 + i * 90, 0x800 + (i + 1) * 90);
    const r = (o: number): SeqRange => ({ start: d[o], count: d[o + 1] });
    const list = (o: number) => Array.from({ length: 8 }, (_, k) => r(o + k * 2));
    seq.push({
      period: u16(d, 0), frames: d[2], directional: d[3] === 1,
      stand: list(4), walk: list(20), walk2: list(36),
      alert: r(52), windup: r(54), strike: r(56), hurt: r(58), death: r(74),
    });
  }
  return { pictures, slotFirst, seq };
}

// ------------------------------------------------------------ DAT archivy (UIF.DAT, SND.DAT)
/** záznamy {u16 délka, u32 offset}; tabulka končí na offsetu prvního záznamu */
export function parseDat(buf: Uint8Array): { len: number; offset: number; data: Uint8Array }[] {
  const tableEnd = u32(buf, 2);
  const out = [];
  for (let p = 0; p + 6 <= tableEnd; p += 6) {
    const len = u16(buf, p), offset = u32(buf, p + 2);
    out.push({ len, offset, data: buf.subarray(offset, offset + len) });
  }
  return out;
}
/** Délka je jen 16bitová – velké položky (PCX) se dopočítají z dalšího offsetu. */
export function datEntryFull(buf: Uint8Array, index: number): Uint8Array {
  const ents = parseDat(buf);
  const e = ents[index];
  const next = ents.map((x) => x.offset).filter((o) => o > e.offset).sort((a, b) => a - b)[0] ?? buf.length;
  return buf.subarray(e.offset, next);
}

// ------------------------------------------------------------ PCX (8 bpp, RLE)
export interface Pcx { w: number; h: number; px: Uint8Array; pal: Uint8Array | null; }
export function decodePCX(buf: Uint8Array): Pcx {
  const w = u16(buf, 8) - u16(buf, 4) + 1, h = u16(buf, 10) - u16(buf, 6) + 1;
  const bpl = u16(buf, 66);
  const px = new Uint8Array(w * h);
  let p = 128;
  const line = new Uint8Array(bpl);
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < bpl) {
      let b = buf[p++], n = 1;
      if ((b & 0xc0) === 0xc0) { n = b & 0x3f; b = buf[p++]; }
      while (n-- > 0 && x < bpl) line[x++] = b;
    }
    px.set(line.subarray(0, w), y * w);
  }
  const pal = buf[buf.length - 769] === 0x0c ? buf.slice(buf.length - 768) : null;
  return { w, h, px, pal };
}

// ------------------------------------------------------------ VOC (Creative Voice File)
export function decodeVOC(buf: Uint8Array): { rate: number; samples: Float32Array } | null {
  if (buf.length < 26 || String.fromCharCode(...buf.subarray(0, 19)) !== 'Creative Voice File') return null;
  let p = u16(buf, 20), rate = 11025;
  const parts: Uint8Array[] = [];
  while (p < buf.length) {
    const t = buf[p];
    if (t === 0) break;
    const len = buf[p + 1] | (buf[p + 2] << 8) | (buf[p + 3] << 16);
    const body = buf.subarray(p + 4, p + 4 + len);
    if (t === 1) { rate = Math.round(1e6 / (256 - body[0])); parts.push(body.subarray(2)); }
    else if (t === 2) parts.push(body);
    p += 4 + len;
  }
  const total = parts.reduce((a, b) => a + b.length, 0);
  const samples = new Float32Array(total);
  let k = 0;
  for (const part of parts) for (const s of part) samples[k++] = (s - 128) / 128;
  return { rate, samples };
}

// ------------------------------------------------------------ FLI (závěrečná animace)
export function* decodeFLI(buf: Uint8Array): Generator<{ w: number; h: number; px: Uint8Array; pal: Uint8Array; speed: number }> {
  const frames = u16(buf, 6), w = u16(buf, 8), h = u16(buf, 10), speed = u16(buf, 16);
  const px = new Uint8Array(w * h), pal = new Uint8Array(768);
  let p = 128;
  for (let f = 0; f < frames; f++) {
    const fsize = u32(buf, p), nch = u16(buf, p + 6);
    let q = p + 16;
    for (let c = 0; c < nch; c++) {
      const csize = u32(buf, q), type = u16(buf, q + 4);
      let d = q + 6;
      if (type === 11 || type === 4) {
        const packets = u16(buf, d); d += 2; let ci = 0;
        for (let k = 0; k < packets; k++) {
          ci += buf[d++]; let n = buf[d++]; if (n === 0) n = 256;
          for (let j = 0; j < n; j++, ci++) for (let s = 0; s < 3; s++) pal[ci * 3 + s] = type === 11 ? (buf[d++] * 255 / 63) | 0 : buf[d++];
        }
      } else if (type === 15) {
        for (let y = 0; y < h; y++) {
          d++; let x = 0;
          while (x < w) {
            const n = (buf[d++] << 24) >> 24;
            if (n > 0) { px.fill(buf[d++], y * w + x, y * w + x + n); x += n; }
            else { for (let j = 0; j < -n; j++) px[y * w + x++] = buf[d++]; }
          }
        }
      } else if (type === 12) {
        let y = u16(buf, d); const lines = u16(buf, d + 2); d += 4;
        for (let l = 0; l < lines; l++, y++) {
          const packets = buf[d++]; let x = 0;
          for (let k = 0; k < packets; k++) {
            x += buf[d++];
            const n = (buf[d++] << 24) >> 24;
            if (n > 0) { for (let j = 0; j < n; j++) px[y * w + x++] = buf[d++]; }
            else { px.fill(buf[d], y * w + x, y * w + x - n); x -= n; d++; }
          }
        }
      } else if (type === 13) px.fill(0);
      else if (type === 16) px.set(buf.subarray(d, d + w * h));
      q += csize;
    }
    p += fsize;
    yield { w, h, px, pal, speed };
  }
}

// ------------------------------------------------------------ MIDI (SMF 0/1)
export interface MidiEvent { time: number; /* s */ type: 'on' | 'off' | 'prog' | 'ctrl' | 'bend'; ch: number; a: number; b: number; }
export function parseMidi(buf: Uint8Array): { events: MidiEvent[]; duration: number } {
  const be32 = (o: number) => ((buf[o] << 24) | (buf[o + 1] << 16) | (buf[o + 2] << 8) | buf[o + 3]) >>> 0;
  const be16 = (o: number) => (buf[o] << 8) | buf[o + 1];
  const ntrk = be16(10), div = be16(12);
  let p = 8 + be32(4);
  type Raw = { tick: number; ev?: Omit<MidiEvent, 'time'>; tempo?: number };
  const raw: Raw[] = [];
  for (let t = 0; t < ntrk && p < buf.length; t++) {
    const len = be32(p + 4); let q = p + 8; const end = q + len; let tick = 0; let run = 0;
    const vlq = () => { let v = 0, c; do { c = buf[q++]; v = (v << 7) | (c & 0x7f); } while (c & 0x80); return v; };
    while (q < end) {
      tick += vlq();
      let st = buf[q];
      if (st < 0x80) st = run; else q++;
      if (st === 0xff) {
        const mt = buf[q++]; const ml = vlq();
        if (mt === 0x51) raw.push({ tick, tempo: (buf[q] << 16) | (buf[q + 1] << 8) | buf[q + 2] });
        q += ml;
      } else if (st === 0xf0 || st === 0xf7) { q += vlq(); }
      else {
        run = st; const ch = st & 15, k = st & 0xf0;
        const a = buf[q++], b = k === 0xc0 || k === 0xd0 ? 0 : buf[q++];
        if (k === 0x90) raw.push({ tick, ev: { type: b ? 'on' : 'off', ch, a, b } });
        else if (k === 0x80) raw.push({ tick, ev: { type: 'off', ch, a, b } });
        else if (k === 0xc0) raw.push({ tick, ev: { type: 'prog', ch, a, b } });
        else if (k === 0xb0) raw.push({ tick, ev: { type: 'ctrl', ch, a, b } });
        else if (k === 0xe0) raw.push({ tick, ev: { type: 'bend', ch, a, b } });
      }
    }
    p = end;
  }
  raw.sort((x, y) => x.tick - y.tick || (x.tempo ? -1 : 0));
  let tempo = 500000, lastTick = 0, time = 0;
  const events: MidiEvent[] = [];
  for (const r of raw) {
    time += ((r.tick - lastTick) * tempo) / div / 1e6; lastTick = r.tick;
    if (r.tempo) tempo = r.tempo;
    if (r.ev) events.push({ time, ...r.ev });
  }
  return { events, duration: time };
}

// ---------------------------------------------------------------------- DEMO.n
/** Záznam ukázky (16b0:0204): klávesa z BIOSu, stav držených kláves DS:3F50 a číslo snímku DS:4540. */
export interface DemoRec { key: number; bits: number; frame: number }
/** Hlavička: krok pohybu za snímek (DS:455C), otočení ve stupních (DS:455E) a krok běhu (DS:4560). */
export interface Demo { step: number; turn: number; run: number; recs: DemoRec[] }
export function parseDemo(b: Uint8Array): Demo | null {
  if (b.length < 6 || (b.length - 6) % 8) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const recs: DemoRec[] = [];
  for (let o = 6; o + 8 <= b.length; o += 8) recs.push({ key: v.getUint16(o, true), bits: v.getUint16(o + 2, true), frame: v.getUint32(o + 4, true) });
  return { step: v.getInt16(0, true), turn: v.getInt16(2, true), run: v.getInt16(4, true), recs };
}
