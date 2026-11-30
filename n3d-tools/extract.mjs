#!/usr/bin/env node
// Nitemare 3D – extractor herních dat (Node.js >= 18, bez závislostí)
//
// Použití:  node extract.mjs <složka-s-hrou> <výstupní-složka>
// Příklad:  node extract.mjs ../dos-game ../n3d-export
//
// Exportuje: paletu, stěny (světlá/tmavá varianta + animační snímky), sprity objektů
// a monster (všechny snímky + kontaktní listy), mapy (JSON), obrazovky UI (PCX → PNG),
// hudbu (MIDI), zvuky (VOC → WAV), závěrečnou animaci (FLI → PNG snímky), nápovědy
// a souhrnnou databázi levelů (database.json).

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const [, , SRC = 'dos-game', OUT = 'n3d-export'] = process.argv;

// ---------------------------------------------------------------- utility
const rd = (f) => fs.readFileSync(findFile(SRC, f));
function findFile(dir, name) {
  // DOS soubory mají nekonzistentní velikost písmen (img.1 vs IMG.2)
  const hit = fs.readdirSync(dir).find((n) => n.toLowerCase() === name.toLowerCase());
  if (!hit) throw new Error(`Soubor ${name} nenalezen v ${dir}`);
  return path.join(dir, hit);
}
const mkdir = (p) => fs.mkdirSync(p, { recursive: true });
const write = (p, data) => { mkdir(path.dirname(p)); fs.writeFileSync(p, data); };
const writeJSON = (p, obj) => write(p, JSON.stringify(obj, null, 1));
const hex2 = (n) => n.toString(16).padStart(2, '0');
const slug = (s) => s.toLowerCase().replace(/["'()*.,!]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

// ---------------------------------------------------------------- PNG encoder
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
/** rgba: Uint8Array(w*h*4) */
function encodePNG(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}
/** indexed → RGBA. transparent = index palety, která je průhledná (nebo -1) */
function toRGBA(idx, pal, transparent = -1) {
  const out = new Uint8Array(idx.length * 4);
  for (let i = 0; i < idx.length; i++) {
    const c = idx[i];
    out[i * 4] = pal[c * 3]; out[i * 4 + 1] = pal[c * 3 + 1]; out[i * 4 + 2] = pal[c * 3 + 2];
    out[i * 4 + 3] = c === transparent ? 0 : 255;
  }
  return out;
}
const savePNG = (p, w, h, idx, pal, tr = -1) => write(p, encodePNG(w, h, toRGBA(idx, pal, tr)));

// ---------------------------------------------------------------- PCX
function decodePCX(buf) {
  const xmin = u16(buf, 4), ymin = u16(buf, 6), xmax = u16(buf, 8), ymax = u16(buf, 10);
  const bpl = u16(buf, 66);
  const w = xmax - xmin + 1, h = ymax - ymin + 1;
  const px = new Uint8Array(w * h);
  let p = 128;
  for (let y = 0; y < h; y++) {
    const line = new Uint8Array(bpl);
    let x = 0;
    while (x < bpl) {
      let b = buf[p++], n = 1;
      if ((b & 0xc0) === 0xc0) { n = b & 0x3f; b = buf[p++]; }
      while (n-- && x < bpl) line[x++] = b;
    }
    px.set(line.subarray(0, w), y * w);
  }
  const pal = buf[buf.length - 769] === 0x0c ? buf.subarray(buf.length - 768) : null;
  return { w, h, px, pal: pal ? Uint8Array.from(pal) : null };
}

// ---------------------------------------------------------------- DAT archivy (UIF.DAT, SND.DAT)
// hlavička: u16 ?, pak záznamy {u32 offset, u16 kontrolní hodnota} až po offset prvního záznamu
function readDat(buf) {
  const first = u32(buf, 2);
  const entries = [];
  // záznam = {u16 délka, u32 offset}; délka je jen 16bitová, velké položky (PCX) se dopočítají z dalšího offsetu
  for (let p = 0; p + 6 <= first; p += 6) entries.push({ index: entries.length, len: u16(buf, p), offset: u32(buf, p + 2) });
  const offs = [...new Set(entries.map((e) => e.offset).filter(Boolean))].sort((a, b) => a - b);
  for (const e of entries) {
    if (!e.offset || !e.len) continue;
    const next = offs.find((o) => o > e.offset) ?? buf.length;
    const end = e.len < 0xffff && e.offset + e.len <= next ? e.offset + e.len : next;
    e.size = end - e.offset;
    e.data = buf.subarray(e.offset, end);
  }
  return entries;
}

// ---------------------------------------------------------------- textové tabulky WALLS.n / OBJECTS.n
function readTable(name) {
  const txt = rd(name).toString('latin1').replace(/\r/g, '');
  const rows = {};
  for (const line of txt.split('\n')) {
    const m = line.match(/^([0-9a-fA-F]{4})\s+(\S{4})\s+(\S+)\s+(\S+)\s+(.*)$/);
    if (!m) continue;
    const id = parseInt(m[1], 16);
    rows[id] = { id, code: m[2], image: m[3], type: m[4], name: m[5].trim() };
  }
  return rows;
}

// ---------------------------------------------------------------- IMG.n
// 0x0000–0x03FF: 256 × u32 offset obrázku stěny (index = ID dlaždice)
// 0x0400–0x07FF: 256 × u32 offset obrázku objektu (index = ID objektu)
// 0x0800–0xBBFF: neznámá tabulka (46 080 B)
// 0xBC00–EOF  : sekvence obrázků {u8 šířka, u8 výška, 8 B neznámých, šířka×výška pixelů po sloupcích}
//               neodkazované obrázky za odkazovaným jsou jeho další animační snímky
function readIMG(buf) {
  const wallOffs = [], objOffs = [];
  for (let i = 0; i < 256; i++) { wallOffs.push(u32(buf, i * 4)); objOffs.push(u32(buf, 1024 + i * 4)); }
  const start = Math.min(...[...wallOffs, ...objOffs].filter(Boolean));
  const images = [];
  for (let p = start; p < buf.length;) {
    const w = buf[p], h = buf[p + 1];
    const col = buf.subarray(p + 10, p + 10 + w * h);
    const px = new Uint8Array(w * h);
    for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) px[y * w + x] = col[x * h + y];
    images.push({ n: images.length, offset: p, w, h, extra: buf.subarray(p + 2, p + 10).toString('hex'), px });
    p += 10 + w * h;
  }
  const byOff = new Map(images.map((im) => [im.offset, im.n]));
  const referenced = new Set([...wallOffs, ...objOffs].filter((o) => byOff.has(o)).map((o) => byOff.get(o)));
  const frames = (off) => {
    if (!byOff.has(off)) return [];
    const out = [];
    for (let n = byOff.get(off); n < images.length; n++) {
      if (out.length && referenced.has(n)) break;
      out.push(images[n]);
    }
    return out;
  };
  return { wallOffs, objOffs, images, frames, start };
}

// ---------------------------------------------------------------- MAP.n
// u16 počet map, 512 B neznámé hlavičky, pak N × (64×64 × {u8 dlaždice, u8 objekt}), index = y*64 + x
function readMaps(buf) {
  const count = u16(buf, 0);
  const header = buf.subarray(2, 514);
  const maps = [];
  for (let m = 0; m < count; m++) {
    const base = 514 + m * 8192;
    const tiles = new Array(4096), objects = new Array(4096);
    for (let i = 0; i < 4096; i++) { tiles[i] = buf[base + i * 2]; objects[i] = buf[base + i * 2 + 1]; }
    maps.push({ tiles, objects });
  }
  return { count, header, maps };
}

// ---------------------------------------------------------------- VOC → WAV
function vocToWav(buf) {
  const hdr = u16(buf, 20);
  let p = hdr, rate = 11025;
  const parts = [];
  while (p < buf.length) {
    const t = buf[p];
    if (t === 0) break;
    const len = buf[p + 1] | (buf[p + 2] << 8) | (buf[p + 3] << 16);
    const body = buf.subarray(p + 4, p + 4 + len);
    if (t === 1) { rate = Math.round(1e6 / (256 - body[0])); parts.push(body.subarray(2)); }
    else if (t === 2) parts.push(body);
    else if (t === 3) parts.push(Buffer.alloc(u16(body, 0) + 1, 0x80)); // ticho
    p += 4 + len;
  }
  const pcm = Buffer.concat(parts);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate, 28); h.writeUInt16LE(1, 32); h.writeUInt16LE(8, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return { wav: Buffer.concat([h, pcm]), rate, seconds: +(pcm.length / rate).toFixed(2) };
}

// ---------------------------------------------------------------- FLI
function* decodeFLI(buf) {
  const frames = u16(buf, 6), w = u16(buf, 8), h = u16(buf, 10);
  const px = new Uint8Array(w * h), pal = new Uint8Array(768);
  let p = 128;
  for (let f = 0; f < frames; f++) {
    const fsize = u32(buf, p), nch = u16(buf, p + 6);
    let q = p + 16;
    for (let c = 0; c < nch; c++) {
      const csize = u32(buf, q), type = u16(buf, q + 4);
      let d = q + 6;
      if (type === 11 || type === 4) { // COLOR_64 / COLOR_256
        const packets = u16(buf, d); d += 2; let ci = 0;
        for (let k = 0; k < packets; k++) {
          ci += buf[d++]; let n = buf[d++]; if (n === 0) n = 256;
          for (let j = 0; j < n; j++, ci++) for (let s = 0; s < 3; s++) pal[ci * 3 + s] = type === 11 ? (buf[d++] * 255 / 63) | 0 : buf[d++];
        }
      } else if (type === 15) { // BRUN
        for (let y = 0; y < h; y++) {
          d++; let x = 0;
          while (x < w) {
            const n = (buf[d++] << 24) >> 24;
            if (n > 0) { px.fill(buf[d++], y * w + x, y * w + x + n); x += n; }
            else { for (let j = 0; j < -n; j++) px[y * w + x++] = buf[d++]; }
          }
        }
      } else if (type === 12) { // LC (delta)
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
    yield { f, w, h, px, pal };
  }
}

// ================================================================= hlavní běh
const EPISODES = [
  { n: 1, title: 'A House of Horrors' },
  { n: 2, title: 'The Plasma Core' },
  { n: 3, title: 'Death or Glory!' },
];
const TRANSPARENT = 31; // index 31 (bílá) = průhlednost spritů
const log = (...a) => console.log(...a);
mkdir(OUT);

// --- UI obrazovky + paleta
const uif = readDat(rd('UIF.DAT'));
let PAL = null;
const uiList = [];
for (const e of uif) {
  if (!e.data) continue;
  if (e.data[0] === 0x0a && e.data[1] === 5) {
    const img = decodePCX(e.data);
    if (e.index === 4) PAL = img.pal; // herní paleta (sdílí ji HUD i menu)
    savePNG(path.join(OUT, 'ui', `uif_${String(e.index).padStart(2, '0')}.png`), img.w, img.h, img.px, img.pal);
    uiList.push({ index: e.index, file: `ui/uif_${String(e.index).padStart(2, '0')}.png`, w: img.w, h: img.h });
  } else {
    write(path.join(OUT, 'ui', `uif_${String(e.index).padStart(2, '0')}.bin`), e.data);
    uiList.push({ index: e.index, file: `ui/uif_${String(e.index).padStart(2, '0')}.bin`, bytes: e.size, note: 'neznámý formát' });
  }
}
writeJSON(path.join(OUT, 'ui', 'index.json'), uiList);
writeJSON(path.join(OUT, 'palette.json'), Array.from({ length: 256 }, (_, i) => [PAL[i * 3], PAL[i * 3 + 1], PAL[i * 3 + 2]]));
{
  const sw = Uint8Array.from({ length: 256 * 256 }, (_, i) => (((i >> 8) >> 4) << 4) | ((i & 255) >> 4));
  savePNG(path.join(OUT, 'palette.png'), 256, 256, sw, PAL);
}
log(`UI: ${uiList.length} položek, paleta OK`);

// --- epizody
const viewerData = { palette: Array.from(PAL), transparent: TRANSPARENT, episodes: [] };
function writeViewerData() {
  write(path.join(OUT, 'viewer', 'data.js'), `// vygenerováno extract.mjs – obsahuje autorsky chráněná data hry, nepublikovat\nwindow.N3D=${JSON.stringify(viewerData)};\n`);
  const viewerSrc = path.join(path.dirname(fileURLToPath(import.meta.url)), 'viewer.html');
  if (fs.existsSync(viewerSrc)) fs.copyFileSync(viewerSrc, path.join(OUT, 'viewer', 'index.html'));
}
const database ={ generated: new Date().toISOString(), source: path.resolve(SRC), episodes: [] };

for (const ep of EPISODES) {
  const E = `e${ep.n}`;
  const walls = readTable(`WALLS.${ep.n}`);
  const objs = readTable(`OBJECTS.${ep.n}`);
  const img = readIMG(rd(`IMG.${ep.n}`));
  const mapf = readMaps(rd(`MAP.${ep.n}`));

  // všechny obrázky surově
  for (const im of img.images) savePNG(path.join(OUT, 'images', E, `${String(im.n).padStart(4, '0')}.png`), im.w, im.h, im.px, PAL);

  // stěny
  const wallIndex = [];
  const doneWall = new Map();
  for (let id = 1; id < 256; id++) {
    const off = img.wallOffs[id];
    if (!off) continue;
    const t = walls[id] ?? { name: `tile ${hex2(id)}`, type: '?', image: '?' };
    if (doneWall.has(off)) { wallIndex.push({ id, hex: hex2(id), ...t, sameAs: doneWall.get(off) }); continue; }
    const fr = img.frames(off);
    const base = `${hex2(id)}_${slug(t.name)}`;
    const files = [];
    fr.forEach((im, k) => {
      const suffix = fr.length > 1 ? `_f${k}` : '';
      if (im.w === 128) {
        const L = new Uint8Array(64 * im.h), D = new Uint8Array(64 * im.h);
        for (let y = 0; y < im.h; y++) { L.set(im.px.subarray(y * 128, y * 128 + 64), y * 64); D.set(im.px.subarray(y * 128 + 64, y * 128 + 128), y * 64); }
        savePNG(path.join(OUT, 'walls', E, `${base}${suffix}.png`), 64, im.h, L, PAL);
        savePNG(path.join(OUT, 'walls', E, `${base}${suffix}_dark.png`), 64, im.h, D, PAL);
        files.push(`walls/${E}/${base}${suffix}.png`);
      } else {
        savePNG(path.join(OUT, 'walls', E, `${base}${suffix}.png`), im.w, im.h, im.px, PAL, TRANSPARENT);
        files.push(`walls/${E}/${base}${suffix}.png`);
      }
    });
    doneWall.set(off, id);
    wallIndex.push({ id, hex: hex2(id), ...t, frames: fr.length, hasDark: fr[0].w === 128, files });
  }
  writeJSON(path.join(OUT, 'walls', E, 'index.json'), wallIndex);

  // objekty a monstra
  const objIndex = [];
  const doneObj = new Map();
  for (let id = 1; id < 256; id++) {
    const off = img.objOffs[id];
    if (!off) continue;
    const t = objs[id] ?? { name: `object ${hex2(id)}`, type: '?', image: '?' };
    if (doneObj.has(off)) { objIndex.push({ id, hex: hex2(id), ...t, sameAs: doneObj.get(off) }); continue; }
    const fr = img.frames(off);
    const dir = `${hex2(id)}_${slug(t.name.replace(/ [NESW]$| M\/[NESW]$/, ''))}`;
    fr.forEach((im, k) => savePNG(path.join(OUT, 'sprites', E, dir, `frame_${String(k).padStart(3, '0')}.png`), im.w, im.h, im.px, PAL, TRANSPARENT));
    // kontaktní list
    if (fr.length > 1) {
      const cols = Math.min(fr.length, 10), cw = Math.max(...fr.map((f) => f.w)) + 2, ch = Math.max(...fr.map((f) => f.h)) + 2;
      const rows = Math.ceil(fr.length / cols);
      const sheet = new Uint8Array(cols * cw * rows * ch).fill(TRANSPARENT);
      fr.forEach((im, k) => {
        const ox = (k % cols) * cw, oy = ((k / cols) | 0) * ch;
        for (let y = 0; y < im.h; y++) sheet.set(im.px.subarray(y * im.w, (y + 1) * im.w), (oy + y) * cols * cw + ox);
      });
      savePNG(path.join(OUT, 'sprites', E, `${dir}_sheet.png`), cols * cw, rows * ch, sheet, PAL, TRANSPARENT);
    }
    doneObj.set(off, id);
    objIndex.push({ id, hex: hex2(id), ...t, frames: fr.length, size: [fr[0].w, fr[0].h], dir: `sprites/${E}/${dir}` });
  }
  writeJSON(path.join(OUT, 'sprites', E, 'index.json'), objIndex);
  log(`E${ep.n}: ${img.images.length} obrázků, ${wallIndex.length} stěn, ${objIndex.length} objektů`);

  // mapy
  const epDb = { episode: ep.n, title: ep.title, mapsInFile: mapf.count, mapHeaderHex: Buffer.from(mapf.header).toString('hex'), levels: [] };
  mapf.maps.forEach((m, li) => {
    const level = li + 1;
    const isDemo = ep.n === 1 && level === 11;
    const entities = [];
    const stats = { monsters: {}, monstersMoving: 0, items: {}, weapons: {}, keys: {}, secretPanels: 0, lockedDoors: {}, explodableWalls: 0, exits: [], safes: 0, trunks: 0, pushables: 0, safeCodes: [], specialTiles: {}, start: null, unknownTiles: {}, unknownObjects: {} };
    const inc = (o, k) => (o[k] = (o[k] || 0) + 1);
    for (let i = 0; i < 4096; i++) {
      const x = i % 64, y = (i / 64) | 0;
      const t = m.tiles[i], o = m.objects[i];
      const wt = walls[t];
      if (t && !wt) inc(stats.unknownTiles, hex2(t));
      if (wt) {
        if (/^DOOR[VH]L$/.test(wt.type)) inc(stats.lockedDoors, wt.name.match(/\((.*)\)/)?.[1] ?? wt.name);
        if (wt.type.startsWith('WALL_EX')) stats.explodableWalls++;
        if (wt.type === 'LEVEL_UP' || wt.type === 'LEVEL_UP2') {
          // sousední dlaždice brány = jeden východ
          const near = stats.exits.find((e) => e.type === wt.type && Math.abs(e.x - x) <= 2 && Math.abs(e.y - y) <= 3);
          if (!near) stats.exits.push({ x, y, type: wt.type, name: wt.name });
        }
        if (/^(SPECIAL|ONE_SHOT|WARP|ACTION|TRIGGER)/.test(wt.type)) inc(stats.specialTiles, `${wt.type}: ${wt.name}`);
        if (wt.type === 'SAFESPOT') stats.safeCodes.push(wt.name.match(/"(.*)"/)?.[1] ?? wt.name);
      }
      if (!o) continue;
      const ot = objs[o];
      if (!ot) { inc(stats.unknownObjects, hex2(o)); entities.push({ x, y, id: o, type: '?', name: '?' }); continue; }
      entities.push({ x, y, id: o, type: ot.type, name: ot.name });
      const base = ot.name.replace(/ (M\/)?[NESW]( \(.*\))?$/, '').replace(/ [NESW] \(/, ' (');
      if (ot.type.startsWith('GUARD')) { inc(stats.monsters, base.replace(/ \(.*\)$/, '')); if (/ M\//.test(ot.name)) stats.monstersMoving++; }
      else if (ot.type === 'PUSH') stats.pushables++;
      else if (ot.type === 'START') stats.start = { x, y, facing: ot.name.slice(-1) };
      else if (ot.type === 'WEAPON') inc(stats.weapons, ot.name);
      else if (ot.type === 'KEY' || ot.type === 'IDCARD') inc(stats.keys, ot.name);
      else if (ot.type === 'SECRET') stats.secretPanels++;
      else if (ot.type === 'SAFE') stats.safes++;
      else if (ot.type === 'TRUNK') stats.trunks++;
      else if (['FOOD', 'AMMO', 'MAGICEYE', 'CRYSTALB', 'PENTAGRAM', 'SCROLL'].includes(ot.type)) inc(stats.items, ot.name);
    }
    // Penelope je v tabulce vedená jako GUARD14, ale není nepřítel
    stats.monstersTotal = Object.entries(stats.monsters).filter(([k]) => k !== 'Penelope').reduce((a, [, b]) => a + b, 0);
    const name = `${E}m${level}`;
    writeJSON(path.join(OUT, 'maps', `${name}.json`), {
      episode: ep.n, level, isDemo, width: 64, height: 64,
      note: 'index = y*64 + x; x roste na východ, y na jih (souřadnice odpovídají HINTS a MAPS.EXE)',
      tiles: m.tiles, objects: m.objects, entities, stats,
    });
    epDb.levels.push({ level, map: `maps/${name}.json`, isDemo, ...stats });
  });
  epDb.walls = walls; epDb.objects = objs;
  database.episodes.push(epDb);

  // ---- data pro prohlížeč (indexované pixely + mapy, zabalené deflate-raw → base64)
  const parts = []; let pos = 0;
  const put = (bytes) => { parts.push(Buffer.from(bytes)); const at = pos; pos += bytes.length; return at; };
  const vWalls = {};
  for (let id = 1; id < 256; id++) {
    const off = img.wallOffs[id];
    if (!off) continue;
    const im = img.frames(off)[0];
    const light = new Uint8Array(64 * 64), dark = new Uint8Array(64 * 64);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const sx = Math.min(x, im.w - 1);
      light[y * 64 + x] = im.px[y * im.w + sx];
      dark[y * 64 + x] = im.w >= 128 ? im.px[y * im.w + 64 + x] : im.px[y * im.w + sx];
    }
    vWalls[id] = { l: put(light), d: put(dark) };
  }
  const vSprites = {};
  for (let id = 1; id < 256; id++) {
    const off = img.objOffs[id];
    if (!off) continue;
    const im = img.frames(off)[0];
    vSprites[id] = { o: put(im.px), w: im.w, h: im.h };
  }
  const vMaps = mapf.maps.map((m, li) => ({ level: li + 1, isDemo: ep.n === 1 && li === 10, t: put(Uint8Array.from(m.tiles)), o: put(Uint8Array.from(m.objects)) }));
  viewerData.episodes.push({
    n: ep.n, title: ep.title, walls, objects: objs, wallTex: vWalls, sprites: vSprites, maps: vMaps,
    stats: epDb.levels.map(({ map, ...s }) => s),
    blob: zlib.deflateRawSync(Buffer.concat(parts), { level: 9 }).toString('base64'),
  });
}
writeViewerData();

// --- zvuk a hudba
const snd = readDat(rd('SND.DAT'));
const sndIndex = [];
const seen = new Map();
for (const e of snd) {
  if (!e.data) continue;
  if (seen.has(e.offset)) { sndIndex.push({ index: e.index, sameAs: seen.get(e.offset) }); continue; }
  seen.set(e.offset, e.index);
  const id = String(e.index).padStart(3, '0');
  const magic = e.data.subarray(0, 4).toString('latin1');
  if (magic === 'MThd') { write(path.join(OUT, 'music', `music_${id}.mid`), e.data); sndIndex.push({ index: e.index, file: `music/music_${id}.mid`, kind: 'midi' }); }
  else if (magic === 'IBK\x1a') { write(path.join(OUT, 'music', `instruments_${id}.ibk`), e.data); sndIndex.push({ index: e.index, file: `music/instruments_${id}.ibk`, kind: 'adlib-ibk' }); }
  else if (e.data.subarray(0, 19).toString('latin1') === 'Creative Voice File') {
    const { wav, rate, seconds } = vocToWav(e.data);
    write(path.join(OUT, 'sounds', `sound_${id}.wav`), wav);
    sndIndex.push({ index: e.index, file: `sounds/sound_${id}.wav`, kind: 'voc', rate, seconds });
  } else { write(path.join(OUT, 'sounds', `raw_${id}.bin`), e.data); sndIndex.push({ index: e.index, file: `sounds/raw_${id}.bin`, kind: 'unknown' }); }
}
writeJSON(path.join(OUT, 'sounds', 'index.json'), sndIndex);
log(`Zvuk: ${sndIndex.filter((s) => s.kind === 'midi').length} MIDI, ${sndIndex.filter((s) => s.kind === 'voc').length} WAV`);

// --- závěrečná animace
let fliFrames = 0;
for (const fr of decodeFLI(rd('ENDING.FLI'))) {
  savePNG(path.join(OUT, 'ending', `frame_${String(fr.f).padStart(3, '0')}.png`), fr.w, fr.h, fr.px, fr.pal);
  fliFrames++;
}
log(`ENDING.FLI: ${fliFrames} snímků`);

// --- nápovědy (Windows-1252 → UTF-8)
for (const n of [1, 2, 3]) {
  const txt = new TextDecoder('windows-1252').decode(rd(`HINTS.${n}`)).replace(/\r/g, '');
  write(path.join(OUT, 'docs', `hints_e${n}.txt`), txt);
}
for (const f of ['WALLS.1', 'WALLS.2', 'WALLS.3', 'OBJECTS.1', 'OBJECTS.2', 'OBJECTS.3', 'TECHNOTE.TXT']) {
  write(path.join(OUT, 'docs', f.toLowerCase().replace('.', '_') + '.txt'), rd(f).toString('latin1').replace(/\r/g, ''));
}

writeJSON(path.join(OUT, 'database.json'), database);

// --- čitelný přehled levelů
{
  const L = ['# Nitemare 3D – přehled levelů (vygenerováno z originálních map)', ''];
  const short = (o) => Object.entries(o).map(([k, v]) => `${k} ${v}`).join(', ') || '–';
  for (const ep of database.episodes) {
    L.push(`## Epizoda ${ep.episode}: ${ep.title}`, '');
    L.push('| Level | Start | Nepřátel | Složení | Tajné panely | Zbraně | Klíče / karty | Trezory | Truhly | Východy |', '|---|---|---:|---|---:|---|---|---:|---:|---|');
    for (const l of ep.levels) {
      L.push(`| ${l.level}${l.isDemo ? ' (demo)' : ''} | ${l.start ? `${l.start.x},${l.start.y} ${l.start.facing}` : '–'} | ${l.monstersTotal} | ${short(l.monsters)} | ${l.secretPanels} | ${short(l.weapons)} | ${short(l.keys)} | ${l.safes}${l.safeCodes.length ? ` (kód ${l.safeCodes.join(', ')})` : ''} | ${l.trunks} | ${l.exits.map((e) => `${e.x},${e.y}${e.type === 'LEVEL_UP2' ? ' (přeskočit level)' : ''}`).join('; ') || '–'} |`);
    }
    L.push('');
  }
  write(path.join(OUT, 'levels.md'), L.join('\n'));
}
log('Hotovo →', path.resolve(OUT));
