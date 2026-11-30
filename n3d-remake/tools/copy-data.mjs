// Zkopíruje originální herní soubory do public/original (s jednotnými VELKÝMI názvy).
// Použití: node tools/copy-data.mjs <složka-s-hrou>
import fs from 'node:fs';
import path from 'node:path';

const src = path.resolve(process.argv[2] ?? '../dos-game');
const dst = path.resolve('public/original');
const NEED = [
  'MAP.1', 'MAP.2', 'MAP.3', 'IMG.1', 'IMG.2', 'IMG.3',
  'WALLS.1', 'WALLS.2', 'WALLS.3', 'OBJECTS.1', 'OBJECTS.2', 'OBJECTS.3',
  'UIF.DAT', 'SND.DAT', 'ENDING.FLI', 'DEMO.1', 'DEMO.2', 'DEMO.3',
];
if (!fs.existsSync(src)) { console.error(`Složka ${src} neexistuje.`); process.exit(1); }
fs.mkdirSync(dst, { recursive: true });
const files = fs.readdirSync(src);
let missing = [];
for (const name of NEED) {
  const hit = files.find((f) => f.toUpperCase() === name);
  if (!hit) { missing.push(name); continue; }
  fs.copyFileSync(path.join(src, hit), path.join(dst, name));
  console.log(`  ${hit} → public/original/${name}`);
}
if (missing.length) {
  console.warn(`Chybí: ${missing.join(', ')}. Shareware verze obsahuje jen epizodu 1.`);
}
console.log('Hotovo.');
