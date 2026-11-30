// Vstupní bod: načtení dat, smyčka, menu a přechody mezi levely.
import * as THREE from 'three';
import { GameData, loadGameData } from './data/gamedata';
import { decodeFLI } from './data/formats';
import { AudioSystem } from './audio/audio';
import { Game, Inventory, Cheats, SaveState, newInventory } from './game/game';
import { DemoPlayer, DEMO_TUNES } from './game/demo';
import { DIFFICULTY_NAMES } from './game/defs';
import { Hud, VIEW, BAR_Y } from './ui/hud';

type Mode = 'title' | 'main' | 'demo' | 'save' | 'load' | 'episode' | 'difficulty' | 'play' | 'pause' | 'cheats' | 'options' | 'help' | 'complete' | 'episodeEnd' | 'ending';

const screenEl = document.getElementById('screen')!;
const viewEl = document.getElementById('view') as HTMLCanvasElement;
const loadingEl = document.getElementById('loading')!;

let gd: GameData;
let audio: AudioSystem;
let hud: Hud;
let renderer: THREE.WebGLRenderer;
let game: Game | null = null;
let mode: Mode = 'title';
let sel = 0;
let pendingEpisode = 1;
let difficulty = 1;
let retro = false;
const cheats: Cheats = { omniscient: false, omnipotent: false, omnificent: false, omnifarious: false };
let carried: Inventory = newInventory();
let endingFrames: HTMLCanvasElement[] = [];
let endingT = 0;
let demo: DemoPlayer | null = null;
let demoNext = 0;   // další ukázka v pořadí DEMO.1 → 2 → 3
let demoTune = 0;   // index v tabulce DS:15E6
let demoAcc = 0;

// ---------------------------------------------------------------------- uložení postupu
interface Save { episode: number; level: number; difficulty: number; inv: Inventory }
const SAVE_KEY = 'n3d-remake-save';
const readSave = (): Save | null => { try { return JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null'); } catch { return null; } };
const writeSave = (s: Save) => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch { /* soukromý režim */ } };

// ---------------------------------------------------------------------- uložené hry (JSON v localStorage, export a import souboru)
const SLOTS = 6;
const slotKey = (n: number) => `n3d-remake-slot-${n}`;
function readSlot(n: number): SaveState | null {
  try { const s = JSON.parse(localStorage.getItem(slotKey(n)) ?? 'null'); return s && s.v === 1 ? s : null; } catch { return null; }
}
function slotLabel(n: number): string {
  const s = readSlot(n);
  if (!s) return `${n}: (prázdné)`;
  const d = new Date(s.savedAt);
  const when = `${d.getDate()}. ${d.getMonth() + 1}. ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${n}: E${s.ep}L${s.level}  ${when}  skóre ${s.inv.score}`;
}
let menuNote = '';
function saveToSlot(n: number) {
  if (!game?.canSave) { menuNote = 'Teď nejde uložit.'; return; }
  try { localStorage.setItem(slotKey(n), JSON.stringify(game.serialize(carried))); menuNote = `Uloženo do pozice ${n}.`; }
  catch { menuNote = 'Uložení selhalo (plné úložiště prohlížeče?).'; }
}
function exportSave() {
  if (!game?.canSave) { menuNote = 'Teď nejde uložit.'; return; }
  const st = game.serialize(carried);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(st, null, 1)], { type: 'application/json' }));
  a.download = `nitemare3d-E${st.ep}L${st.level}-${st.savedAt.slice(0, 16).replace(/[:T]/g, '-')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  menuNote = 'Soubor JSON stažen.';
}
function importSave() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.json,application/json';
  inp.onchange = async () => {
    const f = inp.files?.[0];
    if (!f) return;
    try { loadState(JSON.parse(await f.text())); } catch { menuNote = 'Soubor není uložená hra.'; }
  };
  inp.click();
}
function loadState(st: SaveState | null) {
  if (!st || st.v !== 1 || !gd.episodes[st.ep - 1]?.maps[st.level - 1]) { menuNote = 'Uloženou hru nejde načíst.'; return; }
  game?.dispose();
  difficulty = st.difficulty;
  game = new Game(gd, audio, st.ep, st.level, difficulty, JSON.parse(JSON.stringify(st.inv)));
  game.cheats = cheats;
  game.applyState(st);
  carried = JSON.parse(JSON.stringify(st.carried));
  layout();
  audio.playMusic(st.flags.radioOn ? 3 : trackFor(st.ep, st.level));
  game.say(`Hra načtena: E${st.ep}L${st.level}`, 3);
  goto('play');
}

// ---------------------------------------------------------------------- rozvržení
function layout() {
  const W = window.innerWidth, H = window.innerHeight;
  const k = Math.min(W / 320, H / 240); // DOS 320×200 na monitoru 4:3
  const w = Math.floor(320 * k), h = Math.floor(240 * k);
  screenEl.style.width = `${w}px`; screenEl.style.height = `${h}px`;
  const wide = hud?.wide;
  const r = wide ? { x: 0, y: 0, w: 320, h: BAR_Y } : VIEW;
  const sx = w / 320, sy = h / 200;
  viewEl.style.left = `${r.x * sx}px`; viewEl.style.top = `${r.y * sy}px`;
  viewEl.style.width = `${r.w * sx}px`; viewEl.style.height = `${r.h * sy}px`;
  if (renderer) {
    const pw = retro ? r.w : Math.round(r.w * sx * Math.min(2, window.devicePixelRatio));
    const ph = retro ? r.h : Math.round(r.h * sy * Math.min(2, window.devicePixelRatio));
    renderer.setPixelRatio(1);
    renderer.setSize(pw, ph, false);
    if (game) {
      // originál kreslí pro monitor 4:3 (svislé ohnisko = vodorovné / 1,2), pole na obrazovce vychází čtvercové
      game.camera.aspect = (r.w * sx) / (r.h * sy);
      // ohnisko originálu: pata spritu 77,9 px pod horizontem na 1 pole při výšce očí 0,5 → 155,8 px (1c7d:0004)
      game.camera.fov = (2 * Math.atan(r.h / 2 / 155.8) * 180) / Math.PI;
      game.camera.updateProjectionMatrix();
    }
  }
}
window.addEventListener('resize', layout);

// ---------------------------------------------------------------------- vstup
const keys = new Set<string>();
let mouseDX = 0, mouseFire = false;
window.addEventListener('keydown', (e) => {
  audio?.init();
  if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'F10' || e.code === 'F9') e.preventDefault();
  if (!e.repeat) onKey(e);
  keys.add(e.code);
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());
screenEl.addEventListener('mousedown', (e) => {
  audio?.init();
  if (mode === 'play') {
    if (document.pointerLockElement !== screenEl) screenEl.requestPointerLock?.();
    if (e.button === 0) mouseFire = true;
    if (e.button === 2) game?.use();
  } else if (mode === 'title') { goto('main'); menuMusic(); }
  else if (mode === 'demo') stopDemo();
});
screenEl.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('mouseup', (e) => { if (e.button === 0) mouseFire = false; });
window.addEventListener('mousemove', (e) => { if (document.pointerLockElement === screenEl) mouseDX += e.movementX; });

function goto(m: Mode) { mode = m; sel = 0; menuNote = ''; if (m !== 'play' && document.pointerLockElement) document.exitPointerLock(); }

interface MenuItem { label: string; act: () => void; on?: boolean }
function menuItems(): MenuItem[] {
  const save = readSave();
  switch (mode) {
    case 'main': return [
      { label: 'Nová hra', act: () => goto('episode') },
      ...(save ? [{ label: `Pokračovat (E${save.episode}L${save.level})`, act: () => { difficulty = save.difficulty; startLevel(save.episode, save.level, save.inv); } }] : []),
      { label: 'Nahrát hru', act: () => goto('load') },
      { label: 'Ovládání', act: () => goto('help') },
      ...(gd.demos.some((d, i) => d && demoLevel(i + 1)) ? [{ label: 'Ukázka', act: () => { demoNext = 0; startDemo(); } }] : []),
      { label: 'Nastavení', act: () => goto('options') },
      { label: 'Cheaty', act: () => goto('cheats') },
    ];
    case 'episode': return gd.episodes.map((e, i) => ({ label: e ? `Epizoda ${i + 1}` : `Epizoda ${i + 1} (chybí data)`, act: () => { if (e) { pendingEpisode = i + 1; goto('difficulty'); sel = 1; } } }));
    case 'difficulty': return DIFFICULTY_NAMES.map((n, i) => ({ label: n, act: () => { difficulty = i; startLevel(pendingEpisode, 1, newInventory()); } }));
    case 'pause': return [
      { label: 'Pokračovat', act: () => goto('play') },
      { label: 'Uložit hru', act: () => goto('save') },
      { label: 'Nahrát hru', act: () => goto('load') },
      { label: 'Znovu od začátku levelu', act: () => game && startLevel(game.episode, game.levelNum, carried) },
      { label: 'Nastavení', act: () => goto('options') },
      { label: 'Cheaty', act: () => goto('cheats') },
      { label: 'Hlavní menu', act: () => { goto('main'); menuMusic(); } },
    ];
    case 'cheats': return [
      { label: `Omniscient – mapa a radar: ${cheats.omniscient ? 'ANO' : 'ne'}`, act: () => { cheats.omniscient = !cheats.omniscient; } },
      { label: `Omnipotent – nesmrtelnost: ${cheats.omnipotent ? 'ANO' : 'ne'}`, act: () => { cheats.omnipotent = !cheats.omnipotent; } },
      { label: `Omnificent – nenápadnost: ${cheats.omnificent ? 'ANO' : 'ne'}`, act: () => { cheats.omnificent = !cheats.omnificent; } },
      { label: `Omnifarious – všechny předměty: ${cheats.omnifarious ? 'ANO' : 'ne'}`, act: () => { cheats.omnifarious = !cheats.omnifarious; if (cheats.omnifarious) game?.grantAll(); } },
      { label: 'Zpět', act: () => goto(game ? 'pause' : 'main') },
    ];
    case 'options': return [
      { label: `Hudba: ${audio.musicOn ? 'zapnuta' : 'vypnuta'}`, act: () => { audio.musicOn = !audio.musicOn; if (!audio.musicOn) audio.stopMusic(); else if (game) audio.playMusic(trackFor(game.episode, game.levelNum)); } },
      { label: `Zvukové efekty: ${audio.sfxOn ? 'zapnuty' : 'vypnuty'}`, act: () => { audio.sfxOn = !audio.sfxOn; } },
      { label: `Rámeček: ${hud.wide ? 'široký pohled' : 'originální'}`, act: () => { hud.wide = !hud.wide; layout(); } },
      { label: `Rozlišení: ${retro ? 'retro 304×133' : 'plné'}`, act: () => { retro = !retro; layout(); } },
      { label: 'Zpět', act: () => goto(game ? 'pause' : 'main') },
    ];
    case 'help': return [{ label: 'Zpět', act: () => goto('main') }];
    case 'save': return [
      ...Array.from({ length: SLOTS }, (_, k) => ({ label: slotLabel(k + 1), act: () => saveToSlot(k + 1) })),
      { label: 'Stáhnout jako soubor JSON', act: exportSave },
      { label: 'Zpět', act: () => goto('pause') },
    ];
    case 'load': return [
      ...Array.from({ length: SLOTS }, (_, k) => ({ label: slotLabel(k + 1), act: () => { const st = readSlot(k + 1); if (st) loadState(st); else menuNote = 'Pozice je prázdná.'; } })),
      { label: 'Načíst ze souboru JSON', act: importSave },
      { label: 'Zpět', act: () => goto(game ? 'pause' : 'main') },
    ];
  }
  return [];
}
const MENU_BG: Partial<Record<Mode, number>> = { save: 13, load: 12, main: 6, episode: 7, difficulty: 8, pause: 6, cheats: 11, options: 9, help: 16 };

function onKey(e: KeyboardEvent) {
  const c = e.code;
  if (mode === 'title') { audio.init(); goto('main'); menuMusic(); return; }
  if (mode === 'ending') { goto('main'); menuMusic(); return; }
  if (mode === 'demo') { stopDemo(); return; }
  if (mode === 'complete' || mode === 'episodeEnd') {
    if (c === 'Space' || c === 'Enter' || c === 'Escape') afterComplete();
    return;
  }
  if (mode === 'play' && game) {
    if (game.prompt) {
      if (c === 'Escape') game.cancelPrompt();
      else if (game.prompt.kind === 'safe') game.safeInput(e.key === 'Enter' || e.key === 'Backspace' ? e.key : e.key);
      else if (/^Digit\d$/.test(c)) game.elevatorInput(parseInt(c.slice(5), 10));
      else if (c === 'ArrowUp' || c === 'KeyW') game.promptNav(-1);
      else if (c === 'ArrowDown' || c === 'KeyS') game.promptNav(1);
      else if (c === 'Enter' || c === 'Space') game.promptConfirm();
      return;
    }
    if (game.dead) { if (c === 'Space' || c === 'Enter') startLevel(game.episode, game.levelNum, carried); else if (c === 'Escape') goto('pause'); return; }
    if (c === 'Escape') { goto('pause'); return; }
    if (c === 'Space' || c === 'KeyE') game.use();
    if (/^Digit[1-4]$/.test(c)) game.selectWeapon(parseInt(c.slice(5), 10) - 1);
    if (c === 'Tab' || c === 'KeyM' || c === 'F9') {
      if (!game.showMap && game.inv.eye <= 0 && !game.cheats.omniscient) game.say('Automapa potřebuje magické oko.');
      else game.showMap = !game.showMap;
    }
    if (c === 'F10' || c === 'KeyR') {
      if (!game.showRadar && game.inv.ball <= 0 && !game.cheats.omniscient) game.say('Radar potřebuje křišťálovou kouli.');
      else { game.showRadar = !game.showRadar; if (game.showRadar && !game.showMap && (game.inv.eye > 0 || game.cheats.omniscient)) game.showMap = true; }
    }
    if (c === 'KeyH') { hud.wide = !hud.wide; layout(); }
    return;
  }
  // menu
  const items = menuItems();
  if (c === 'ArrowUp' || c === 'KeyW') sel = (sel + items.length - 1) % items.length;
  else if (c === 'ArrowDown' || c === 'KeyS') sel = (sel + 1) % items.length;
  else if (c === 'Enter' || c === 'Space') items[sel]?.act();
  else if (c === 'Escape') {
    if (mode === 'pause') goto('play');
    else if (mode === 'difficulty') goto('episode');
    else if (mode === 'cheats' || mode === 'options' || mode === 'save' || mode === 'load') goto(game ? 'pause' : 'main');
    else if (mode !== 'main') goto('main');
  }
}

// ---------------------------------------------------------------------- levely
/** Skladba levelu: tabulka DS:15BE (183d:288c), 10 levelů na epizodu. */
const LEVEL_TUNES = [
  [11, 10, 8, 4, 5, 6, 7, 8, 12, 11],
  [13, 2, 3, 4, 5, 6, 7, 8, 10, 11],
  [15, 2, 3, 4, 5, 6, 7, 8, 10, 11],
];
const trackFor = (ep: number, lvl: number) => LEVEL_TUNES[ep - 1]?.[lvl - 1] ?? 1;
/** Další skladby z N3D.EXE: hlavní menu 12 (1d29:274c), statistiky po levelu 10 (1d29:0a40), závěr 1 (183d:28c8). */
const TUNE_MENU = 12, TUNE_LEVEL_END = 10, TUNE_ENDING = 1;
function menuMusic() { if (audio.musicOn && audio.currentTrack !== TUNE_MENU) audio.playMusic(TUNE_MENU); }

function startLevel(episode: number, level: number, inv: Inventory) {
  game?.dispose();
  const fresh: Inventory = JSON.parse(JSON.stringify(inv));
  // E2 a E3 začínají bez zbraní (HINTS.2: „your weapons gone“, HINTS.3: „collect your scattered weapons“)
  if (level === 1 && episode > 1) { fresh.weapons = [false, false, false, false]; fresh.weapon = -1; fresh.health = 100; }
  carried = JSON.parse(JSON.stringify(fresh));
  writeSave({ episode, level, difficulty, inv: carried });
  game = new Game(gd, audio, episode, level, difficulty, fresh);
  game.cheats = cheats;
  if (cheats.omnifarious) game.grantAll();
  game.say(`Epizoda ${episode}: ${gd.episodes[episode - 1]!.title} – level ${level}`, 4);
  if (fresh.weapon < 0) game.say('Najdi zbraň!', 4);
  layout();
  audio.playMusic(trackFor(episode, level));
  goto('play');
}

// ---------------------------------------------------------------------- ukázky
/** DEMO.1 hraje mapu 11 epizody 1 (MAP.1 má 11 map), DEMO.2 a DEMO.3 level 1 své epizody (1d29:26e2). */
function demoLevel(n: number): { ep: number; level: number } | null {
  const ep = n, level = n === 1 ? 11 : 1;
  return gd.episodes[ep - 1]?.maps[level - 1] ? { ep, level } : null;
}
/** Menu „Ukázka“ (1d29:28ae) přehrává ukázky dokola, dokud hráč nestiskne klávesu. */
function startDemo() {
  for (let k = 0; k < 3; k++) {
    const n = ((demoNext + k) % 3) + 1, d = gd.demos[n - 1], at = demoLevel(n);
    if (!d || !at) continue;
    demoNext = n % 3;
    game?.dispose();
    game = new Game(gd, audio, at.ep, at.level, difficulty, newInventory());
    game.cheats = { omniscient: false, omnipotent: false, omnificent: false, omnifarious: false }; // ukázka vypíná cheaty (1d29:28c1)
    game.banner = 'Nitemare 3D – ukázka';
    demo = new DemoPlayer(game, d);
    demoAcc = 0;
    layout();
    audio.playMusic(DEMO_TUNES[demoTune++ % DEMO_TUNES.length]);
    goto('demo');
    return;
  }
  goto('main'); menuMusic();
}
function stopDemo() {
  demo = null;
  game?.dispose(); game = null;
  goto('main'); menuMusic();
}

function afterComplete() {
  if (!game) return;
  const r = game.result!;
  if (mode === 'complete' && !r.episodeDone && r.next) { startLevel(game.episode, r.next, game.inv); return; }
  if (mode === 'complete' && r.episodeDone) { mode = 'episodeEnd'; return; }
  // konec epizody
  const ep = game.episode;
  audio.stopMusic();
  game.dispose(); game = null;
  if (ep === 3 && gd.ending) { playEnding(); return; }
  if (ep < 3 && gd.episodes[ep]) { startLevel(ep + 1, 1, carried); return; }
  goto('main'); menuMusic();
}

function playEnding() {
  endingFrames = [];
  for (const f of decodeFLI(gd.ending!)) {
    const cv = document.createElement('canvas'); cv.width = f.w; cv.height = f.h;
    const pal32 = new Uint32Array(256);
    for (let i = 0; i < 256; i++) pal32[i] = 0xff000000 | (f.pal[i * 3 + 2] << 16) | (f.pal[i * 3 + 1] << 8) | f.pal[i * 3];
    const out = new Uint32Array(f.w * f.h);
    for (let i = 0; i < out.length; i++) out[i] = pal32[f.px[i]];
    cv.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(out.buffer), f.w, f.h), 0, 0);
    endingFrames.push(cv);
  }
  endingT = 0;
  mode = 'ending';
  if (audio.musicOn) audio.playMusic(TUNE_ENDING);
}

const EPISODE_END_TEXT = [
  ['Prošel jsi Zrcadlem osudu.', 'Dr. Hamerstein je ale chráněn silovým polem,', 'které napájí podzemní Plazmové jádro.', 'Musíš ho zničit v další epizodě.'],
  ['Plazmové jádro je zničeno!', 'Exploze tě omráčila…', 'Dr. Hamerstein je teď zranitelný.'],
  ['Dr. Hamerstein je poražen!', 'Hugo a Penelope jsou konečně spolu.'],
];

// ---------------------------------------------------------------------- smyčka
let last = performance.now();
let titleT = 0;
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  titleT += dt;
  viewEl.style.visibility = mode === 'play' || mode === 'pause' || mode === 'demo' ? 'visible' : 'hidden';
  if (mode === 'demo' && game && demo) {
    demoAcc += dt * 1000;
    let n = 0;
    while (demoAcc >= demo.interval && n < 3) { demoAcc -= demo.interval; n++; if (!demo.step()) break; }
    if (demo.done) startDemo();
  }
  if (mode === 'play' && game) {
    const k = (a: string, b?: string) => keys.has(a) || (b ? keys.has(b) : false);
    const input = {
      forward: (k('KeyW', 'ArrowUp') ? 1 : 0) - (k('KeyS', 'ArrowDown') ? 1 : 0),
      strafe: (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0),
      turn: (k('ArrowRight') ? 1 : 0) - (k('ArrowLeft') ? 1 : 0),
      mouseDX,
      fire: mouseFire || k('ControlLeft', 'ControlRight'),
      run: k('ShiftLeft', 'ShiftRight'),
    };
    mouseDX = 0;
    game.update(dt, input);
    if (game.result) { carried = JSON.parse(JSON.stringify(game.inv)); mode = 'complete'; if (audio.musicOn) audio.playMusic(TUNE_LEVEL_END); }
  }
  if (game && (mode === 'play' || mode === 'pause' || mode === 'cheats' || mode === 'options' || mode === 'demo' || mode === 'save' || mode === 'load')) renderer.render(game.scene, game.camera);

  switch (mode) {
    case 'title': hud.title(Math.floor(titleT * 2) % 2 === 0); break;
    case 'play': case 'demo': if (game) hud.draw(game); break;
    case 'complete': hud.levelComplete(game!, game!.inv.score); break;
    case 'episodeEnd': {
      hud.menu(16, null, [], -1);
      const ep = game!.episode;
      EPISODE_END_TEXT[ep - 1].forEach((l, i) => hud.text(l, 160, 60 + i * 14, { align: 'center', size: 8, color: '#3a1a00', shadow: false }));
      hud.text(`Skóre: ${game!.inv.score}`, 160, 140, { align: 'center', size: 8, color: '#3a1a00', shadow: false });
      hud.text('Mezerník = pokračovat', 160, 170, { align: 'center', size: 6, color: '#5a3a10', shadow: false });
      break;
    }
    case 'ending': {
      endingT += dt;
      const f = Math.floor(endingT * 12);
      if (f >= endingFrames.length) { hud.picture(endingFrames[endingFrames.length - 1]); hud.text('KONEC – stiskni klávesu', 160, 190, { align: 'center', size: 7 }); }
      else hud.picture(endingFrames[f]);
      break;
    }
    case 'help':
      hud.menu(16, null, [], -1);
      [
        'W/S nebo šipky  pohyb vpřed/vzad', 'A/D  úkrok   ←/→  otáčení   myš  rozhlížení',
        'levé tlačítko / Ctrl  střelba   Shift  běh', 'mezerník / E / pravé tl.  otevřít, použít',
        '1–4  zbraně   Tab/M  automapa (magické oko)', 'F10/R  radar monster (křišťálová koule)',
        'H  originální / široký rámeček   Esc  menu', '', 'Esc = zpět',
      ].forEach((l, i) => hud.text(l, 160, 40 + i * 14, { align: 'center', size: 6.5, color: '#3a1a00', shadow: false, bold: true }));
      break;
    default: {
      const items = menuItems();
      const footer = menuNote ? menuNote : mode === 'save' || mode === 'load' ? 'Uložené hry jsou v úložišti prohlížeče (localStorage)' : mode === 'episode' ? (gd.episodes[sel]?.title ?? '') : mode === 'difficulty' ? ['Snadná: zbraně ubírají dvakrát víc, monstra polovinu', 'Normální obtížnost', 'Těžká: zbraně ubírají polovinu, monstra dvakrát víc'][sel] ?? '' : 'Nitemare 3D © 1994 David P. Gray – remake vyžaduje originální data';
      hud.menu(MENU_BG[mode] ?? 6, null, items.map((i) => i.label), sel, footer);
    }
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------------- start
(async () => {
  try {
    gd = await loadGameData((m) => (loadingEl.textContent = `Načítám ${m}…`));
  } catch (err) {
    loadingEl.textContent = String((err as Error).message ?? err);
    return;
  }
  audio = new AudioSystem(gd);
  hud = new Hud(gd);
  hud.canvas.id = 'hud';
  document.getElementById('hud')!.replaceWith(hud.canvas);
  renderer = new THREE.WebGLRenderer({ canvas: viewEl, antialias: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  loadingEl.remove();
  layout();
  (window as unknown as { n3d: unknown }).n3d = { get game() { return game; }, startLevel: (e: number, l: number) => startLevel(e, l, newInventory()), cheats, gd, get demo() { return demo; }, startDemo: (n = 1) => { demoNext = n - 1; startDemo(); } };
  requestAnimationFrame(frame);
})();
