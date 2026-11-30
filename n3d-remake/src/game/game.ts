// Herní logika: hráč, rekvizity, monstra, střely, interakce a přechody mezi levely.
import * as THREE from 'three';
import type { DefRow } from '../data/formats';
import type { GameData } from '../data/gamedata';
import type { AudioSystem } from '../audio/audio';
import { Level, SIZE, Slider, WallTextures, idx } from './level';
import { Billboard, SpriteBank } from './sprites';
import { rand } from './rand';
import {
  AMMO_POOL, AUTO_FIRE, SHADE_DARK, SHADE_NORMAL, shadeRemap, BOLT_HIT, BOLT_SPEED, DAMAGE_DIV, FIRE_TICKS, GUARD_SCORE, PLAYER_TURN, PLAYER_WALK, KEY_CZ, KeyColor, SND, WEAPON_NAMES, Weapon, profileFor,
} from './defs';
import { Guard, ST, TICK, initGuard, tickGuard, hearShot, painGuard, startDeath, startDance, endDance, dirFrames, guardPicture } from './ai';
export { Guard } from './ai';

const TAU = Math.PI * 2;
/** pata spritu pod horizontem v px na vzdálenost 1 pole: 33600 × 152 / 65536 (1c7d:0004) */
const FOOT_K = (33600 * 152) / 65536;
/** Paleta stěn při zhasnutých světlech: index → tabulka D20C s úrovní 6. */
function darkPal32(palette: Uint8Array, pal32: Uint32Array, level: number) {
  const map = shadeRemap(palette, level), out = new Uint32Array(256);
  for (let c = 0; c < 256; c++) out[c] = pal32[map[c]];
  return out;
}
const GUARD_R = 42 / 64; // monstrum a hráč se nepřiblíží na 42 jednotek (14c7:0254)
const DIR: Record<string, number> = { N: -Math.PI / 2, E: 0, S: Math.PI / 2, W: Math.PI };
const normAngle = (a: number) => ((a % TAU) + TAU) % TAU;
/** Sinusová tabulka DS:17E8 a kosinová DS:189E (0–90°, měřítko 1024, oříznuté dolů). */
const SIN_T = Array.from({ length: 91 }, (_, i) => Math.floor(Math.sin((i * Math.PI) / 180) * 1024 + 1e-9));
const COS_T = Array.from({ length: 91 }, (_, i) => (i === 60 ? 511 : Math.floor(Math.cos((i * Math.PI) / 180) * 1024 + 1e-9)));
const sinDeg = (a: number) => (a < 90 ? SIN_T[a] : a < 180 ? SIN_T[180 - a] : a < 270 ? -SIN_T[a - 180] : -SIN_T[360 - a]); // 1c7d:07e2
const cosDeg = (a: number) => (a < 90 ? COS_T[a] : a < 180 ? -COS_T[180 - a] : a < 270 ? -COS_T[a - 180] : COS_T[360 - a]); // 1c7d:082e
/** Dlaždice, kterou hráč použije: sousední pole podle oktantu úhlu (DS:0822, 1000:0704). */
const USE_DIR = [-64, 1, 1, 64, 64, -1, -1, -64];
const rnd = (n: number) => rand() % n;

export interface Inventory {
  health: number;
  ammo: [number, number, number];
  weapons: [boolean, boolean, boolean, boolean];
  weapon: number;
  eye: number;
  ball: number;
  score: number;
}
export const newInventory = (): Inventory => ({ health: 100, ammo: [0, 0, 0], weapons: [false, false, false, false], weapon: -1, eye: 0, ball: 0, score: 0 });

export interface Cheats { omniscient: boolean; omnipotent: boolean; omnificent: boolean; omnifarious: boolean }

export type Prompt =
  | { kind: 'safe'; code: string; entered: string; prop: Prop }
  | { kind: 'elevator'; title: string; options: { label: string; tile: number }[]; sel: number }
  | { kind: 'control'; options: { label: string; tile: number }[]; id: string; sel: number };

/** Uložená hra (JSON v localStorage nebo v souboru): úplný stav rozehraného levelu. */
export interface SaveState {
  v: 1;
  ep: number; level: number; difficulty: number; savedAt: string;
  /** inventář na začátku levelu (pro „Znovu od začátku levelu“) */
  carried: Inventory;
  inv: Inventory; keys: KeyColor[]; cards: KeyColor[]; pentagrams: KeyColor[];
  player: { x: number; z: number; a: number };
  time: number;
  flags: Record<string, number | boolean>;
  panelOpen: string[]; heardZones: number[];
  props: [alive: boolean, opened: boolean, emptied: boolean, x: number, z: number][];
  guards: Record<string, number | boolean | null>[];
  doors: [i: number, open: number, dir: number, hold: number][];
  sliders: [i: number, progress: number, opening: boolean, hp: number][];
  opened: number[]; seen: number[]; blockers: [i: number, n: number][];
  panelsFound: number;
}
const GUARD_KEYS = ['wx', 'wz', 'px', 'pz', 'hp', 'strategy', 'attackType', 'state', 'next', 'timer', 'oct', 'vx', 'vz', 'zone', 'seen', 'melee',
  'rangeStart', 'rangeCount', 'frame', 'view', 'first', 'transform', 'n', 'elev', 'bob'] as const;
const FLAG_KEYS = ['dark', 'stormState', 'jammed', 'power', 'frozen', 'drhFury', 'oneShotA', 'oneShotB', 'radioOn', 'mirrorPassed', 'tuneBefore', 'kills', 'fireTicks', 'showMap', 'showRadar'] as const;

export interface LevelResult { next: number | null; episodeDone: boolean; enemiesLeft: number; panelsLeft: number; bonus: number }

// ====================================================================== entity
export class Prop {
  alive = true;
  opened = false;
  /** truhla/trezor už vybraný (stav 1 v 183d:0eb2) */
  emptied = false;
  animStart = -1;
  constructor(public x: number, public z: number, public id: number, public def: DefRow, public bb: Billboard | null, public frames: number[], public period: number) {}
  get i() { return idx(Math.floor(this.x), Math.floor(this.z)); }
  /** Blokuje pohyb: třídy objektů 8–0x2D (10f7:0250, příznak 2), tedy i „PERMEABLE“ (P) jako pochodně a malé rostliny. */
  get solid() { return this.alive && /^(DUMB|PUSH|SAFE|TRUNK|ACTION|PERMEABLE)$/.test(this.def.type); }
}

interface Projectile { x: number; z: number; dx: number; dz: number; weapon: number; bb: Billboard; fly: number[]; boom: number[]; t: number; ox: number; oz: number }
interface Effect { bb: Billboard; frames: number[]; t: number; frameTime: number }

// ====================================================================== hra
export class Game {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(44, 1.9, 0.05, 80);
  level!: Level;
  bank!: SpriteBank;
  private wallTex!: WallTextures;
  private wallTexDark!: WallTextures;
  private wallTexShade!: WallTextures;
  props: Prop[] = [];
  guards: Guard[] = [];
  private projectiles: Projectile[] = [];
  private effects: Effect[] = [];
  player = { x: 32, z: 32, a: 0, bob: 0, moving: false };
  inv: Inventory;
  keys = new Set<KeyColor>();
  cards = new Set<KeyColor>();
  pentagrams = new Set<KeyColor>();
  cheats: Cheats = { omniscient: false, omnipotent: false, omnificent: false, omnifarious: false };
  messages: { text: string; until: number }[] = [];
  prompt: Prompt | null = null;
  result: LevelResult | null = null;
  dead = false;
  time = 0;
  /** tiky od posledního výstřelu (DS:1442) */
  fireTicks = 255;
  private firePrev = false;
  flashFire = 0;
  flashHurt = 0;
  flashPick = 0;
  jammed = false;
  dark = false;
  showMap = false;
  showRadar = false;
  /** prošel zrcadlem v E1L10 (DS:0F52) */
  mirrorPassed = false;
  private endTimer = -1;
  private pendingResult: LevelResult | null = null;
  private seenTimer = 0;
  kills = 0;
  /** Proud zapnutý (DS:4309) – děla střílí jen při zapnutém proudu, vypíná ho pojistková skříň. */
  power = true;
  private heardZones = new Set<number>();
  private tickAcc = 0;
  /** Trvalý nápis přes pohled (ukázka: „Nitemare-3D -- Demo Mode“, DS:136E). */
  banner: string | null = null;
  /** Hráč v jednotkách originálu: pozice v 1/64 pole, úhel ve stupních (0 = sever) a Bresenhamův stav (DS:4172–4178). */
  readonly ex = { x: 0, y: 0, deg: 0, major: 0, err: 0, incA: 0, incB: 0 };

  constructor(readonly gd: GameData, readonly audio: AudioSystem, readonly episode: number, readonly levelNum: number, readonly difficulty: number, inv: Inventory) {
    this.inv = inv;
    this.scene.background = new THREE.Color(0x000000);
    // originál nemá mlhu ani ztmavení se vzdáleností (sloupec stěny se jen přemapuje tabulkou D20C)
    this.load();
  }

  get ep() { return this.gd.episodes[this.episode - 1]!; }

  // ------------------------------------------------------------------ načtení levelu
  private load() {
    const ep = this.ep;
    this.wallTex = new WallTextures(ep, this.gd.pal32);
    this.wallTexDark = new WallTextures(ep, darkPal32(this.gd.palette, this.gd.pal32, SHADE_DARK));
    this.wallTexShade = new WallTextures(ep, darkPal32(this.gd.palette, this.gd.pal32, SHADE_NORMAL));
    this.bank = new SpriteBank(ep, this.gd.pal32);
    this.level = new Level(ep, this.levelNum, this.gd, this.wallTex, this.wallTexShade);
    this.scene.add(this.level.group);
    const L = this.level;
    for (let i = 0; i < SIZE * SIZE; i++) {
      const o = L.objects[i];
      if (!o) continue;
      const def = L.objDef(o);
      if (!def) continue;
      const x = (i % SIZE) + 0.5, z = Math.floor(i / SIZE) + 0.5;
      if (def.type === 'START') { this.player.x = x; this.player.z = z; this.player.a = DIR[def.name.slice(-1)] ?? 0; continue; }
      const frames = this.bank.frames(o);
      if (def.type.startsWith('GUARD')) {
        if (!frames.length) continue;
        const n = parseInt(def.type.slice(5), 10);
        const bb = new Billboard(this.bank, frames[0]);
        bb.elevated = n === 18; // dálkové dělo visí od stropu (183d:1a60, třída 0x19)
        const g = new Guard(o, n, def, bb, x * 64, z * 64);
        g.first = this.ep.img.slotFirst[256 + o];
        g.seq = this.ep.img.seq[256 + o];
        this.guards.push(g);
        this.scene.add(bb.mesh);
        continue;
      }
      if (!frames.length || def.image === 'NULL') continue;
      const bb = new Billboard(this.bank, frames[0]);
      bb.elevated = def.type === 'ELEVATED' || /Ceiling/i.test(def.name);
      bb.mid = def.type === 'MAGICEYE'; // oko se vznáší uprostřed výšky (1aea:0b80, třída ';')
      bb.setPos(x, z);
      const seq = this.ep.img.seq[256 + o];
      const prop = new Prop(x, z, o, def, bb, frames, seq?.period ?? 0);
      this.props.push(prop);
      this.scene.add(bb.mesh);
      if (prop.solid) L.blockers[i]++;
    }
    // inicializace až po rozmístění všech objektů (kolize s rekvizitami, třídy dlaždic)
    for (const g of this.guards) {
      initGuard(this, g, g.id & 3, / M\//.test(g.def.name));
      g.bb.set(guardPicture(g));
      g.bb.setPos(g.x, g.z);
    }
    if (this.cheats.omnifarious) this.grantAll();
  }

  dispose() {
    this.level.dispose();
    this.bank.dispose();
    [...this.props.map((p) => p.bb), ...this.guards.map((g) => g.bb), ...this.projectiles.map((p) => p.bb), ...this.effects.map((e) => e.bb)].forEach((b) => b?.dispose());
  }

  say(text: string, sec = 3) { this.messages.push({ text, until: this.time + sec }); if (this.messages.length > 4) this.messages.shift(); }

  grantAll() {
    KEY_COLORS_ALL.forEach((k) => this.keys.add(k));
    this.cards.add('red'); this.cards.add('yellow');
    this.inv.weapons = [true, true, true, true];
    this.inv.ammo = this.inv.ammo.map((a) => Math.max(a, 100)) as [number, number, number];
    if (this.inv.weapon < 0) this.inv.weapon = 0;
    KEY_COLORS_ALL.forEach((k) => this.pentagrams.add(k));
  }

  // ------------------------------------------------------------------ hlavní smyčka
  /**
   * opts.ticks: pevný počet AI tiků místo časovače (ukázka: tik v každém lichém snímku, 1bde:03c8),
   * opts.exact: hráče posouvá přehrávač ukázky přes exactMove, opts.boltDt: posun střel za snímek.
   */
  update(dt: number, input: { forward: number; strafe: number; turn: number; mouseDX: number; fire: boolean; run: boolean }, opts: { ticks?: number; exact?: boolean; boltDt?: number } = {}) {
    this.time += dt;
    if (this.result) return;
    if (this.endTimer > 0) { this.endTimer -= dt; if (this.endTimer <= 0) this.result = this.pendingResult; }
    this.messages = this.messages.filter((m) => m.until > this.time);
    this.flashFire = Math.max(0, this.flashFire - dt);
    this.flashHurt = Math.max(0, this.flashHurt - dt);
    this.flashPick = Math.max(0, this.flashPick - dt);

    if (!this.dead && !this.prompt && !opts.exact) this.movePlayer(dt, input);
    if (this.cheats.omnipotent) { this.inv.health = 100; this.inv.ammo = [100, 100, 100]; this.inv.weapons = [true, true, true, true]; if (this.inv.weapon < 0) this.inv.weapon = 0; }
    if (this.cheats.omniscient) { this.inv.eye = 100; this.inv.ball = 100; }

    // automapa a radar spotřebovávají energii
    if (this.showMap && !this.cheats.omniscient) { this.inv.eye = Math.max(0, this.inv.eye - dt * 0.5); /* 1 jednotka za 16 tiků (183d:1dca) */ if (this.inv.eye <= 0) { this.showMap = false; this.say('Magické oko je vyčerpané.'); } }
    if (this.showRadar && !this.cheats.omniscient) { this.inv.ball = Math.max(0, this.inv.ball - dt * 1); /* 1 jednotka za 8 tiků (183d:1dca) */ if (this.inv.ball <= 0) { this.showRadar = false; this.say('Křišťálová koule je vyčerpaná.'); } }

    const L = this.level;
    L.update(dt, this.time, (i) => this.occupied(i));

    const pressed = input.fire && !this.firePrev;
    this.firePrev = input.fire;
    if (input.fire && !this.dead && !this.prompt) this.fire(pressed);

    for (const p of this.props) this.animateProp(p);
    // AI běží na pevných 8 tikách za sekundu jako originál (1bde:00d4)
    const runTick = () => {
      for (const g of this.guards) if (g.state !== ST.DEAD) tickGuard(this, g);
      if (this.fireTicks < 255) this.fireTicks++;
      if (!this.dead) this.caustic();
    };
    if (opts.ticks !== undefined) {
      for (let k = 0; k < opts.ticks; k++) runTick();
      this.tickAcc = opts.ticks ? 0 : TICK / 2; // interpolace: tik připadá na 2 snímky
    } else {
      this.tickAcc += dt;
      let ticks = 0;
      while (this.tickAcc >= TICK && ticks < 4) { this.tickAcc -= TICK; ticks++; runTick(); }
      if (ticks === 4) this.tickAcc = 0;
    }
    const alpha = Math.min(1, this.tickAcc / TICK);
    for (const g of this.guards) {
      if (g.state === ST.DEAD && g.bb.mesh.visible === false) continue;
      g.bb.set(guardPicture(g));
      g.bb.setPos((g.px + (g.wx - g.px) * alpha) / 64, (g.pz + (g.wz - g.pz) * alpha) / 64, g.elev / 64);
    }
    this.updateProjectiles(opts.boltDt ?? dt);
    this.updateEffects(dt);
    if (!this.dead) { this.pickups(); this.triggers(); this.checkScripted(); }

    this.seenTimer -= dt;
    if (this.seenTimer <= 0) { this.seenTimer = 0.25; this.markSeen(); }

    // kamera
    const bob = this.player.moving ? Math.sin(this.player.bob * 9) * 0.012 : 0;
    this.camera.position.set(this.player.x, 0.5 + bob, this.player.z);
    this.camera.rotation.set(0, -(this.player.a + Math.PI / 2), 0);
    const yaw = this.camera.rotation.y;
    for (const p of this.props) p.bb?.face(yaw);
    for (const g of this.guards) g.bb.face(yaw);
    for (const p of this.projectiles) p.bb.face(yaw);
    for (const e of this.effects) e.bb.face(yaw);
  }

  private movePlayer(dt: number, input: { forward: number; strafe: number; turn: number; mouseDX: number; run: boolean }) {
    const p = this.player;
    if (this.frozen) return; // DS:4154 (1637:05a4)
    const k = input.run ? 2 : 1; // běh zdvojí krok i otáčení (16b0:07a0)
    p.a = normAngle(p.a + input.turn * dt * PLAYER_TURN * k + input.mouseDX * 0.0025);
    const speed = PLAYER_WALK * k * dt;
    const ca = Math.cos(p.a), sa = Math.sin(p.a);
    let mx = (ca * input.forward - sa * input.strafe) * speed;
    let mz = (sa * input.forward + ca * input.strafe) * speed;
    const len = Math.hypot(mx, mz);
    if (len > speed) { mx *= speed / len; mz *= speed / len; }
    p.moving = len > 0.0001;
    if (p.moving) p.bob += dt;
    const R = 28 / 64; // originál zkouší přední hranu 28 jednotek před středem a ±27 do stran (1637:0118)
    const free = (x: number, z: number) => {
      for (const [ox, oz] of [[-R, -R], [R, -R], [-R, R], [R, R]]) if (this.level.solid(Math.floor(x + ox), Math.floor(z + oz))) return false;
      for (const g of this.guards) if (g.alive && g.state !== ST.DANCE && Math.abs(g.x - x) < GUARD_R && Math.abs(g.z - z) < GUARD_R && !(Math.abs(g.x - p.x) < GUARD_R && Math.abs(g.z - p.z) < GUARD_R)) return false;
      return true;
    };
    if (mx && free(p.x + mx, p.z)) p.x += mx;
    if (mz && free(p.x, p.z + mz)) p.z += mz;
  }

  // ------------------------------------------------------------------ přesný pohyb podle originálu (ukázky)
  /** Převede hráče do jednotek originálu (pozice v 1/64 pole, celé stupně). */
  exactInit() {
    const p = this.player;
    this.ex.x = Math.floor(p.x * 64); this.ex.y = Math.floor(p.z * 64);
    this.exactSetAngle(((Math.round((p.a * 180) / Math.PI + 90) % 360) + 360) % 360);
  }
  /** Nastavení úhlu (1c7d:0068): přepočítá Bresenhamovy přírůstky a vynuluje chybu. */
  exactSetAngle(deg: number) {
    const e = this.ex;
    if (deg < 0) deg += 360;
    if (deg > 359) deg -= 360;
    e.deg = deg;
    const sx = Math.abs(sinDeg(deg)), cy = Math.abs(cosDeg(deg));
    if (cy < sx) { e.major = 1; e.err = cy * 2 - sx; e.incA = cy * 2; e.incB = (cy - sx) * 2; }
    else { e.major = 0; e.err = sx * 2 - cy; e.incA = sx * 2; e.incB = (sx - cy) * 2; }
    this.exactSync();
  }
  /**
   * Pohyb o `steps` jednotek (1637:05a4 → 1637:0118): v každém kroku 1 jednotka v hlavní ose a podle Bresenhamovy chyby
   * ve vedlejší. Krok projde, když jsou volná obě pole na přední hraně (28 jednotek vpřed, ±27 do stran).
   */
  exactMove(angle: number, strafe: boolean, steps: number) {
    if (this.frozen) return; // DS:4154
    const e = this.ex;
    const sy = angle < 91 || angle > 269 ? -1 : 1, sx = angle < 180 ? 1 : -1;
    let alongX = e.major === 1;
    if (strafe) alongX = !alongX;
    const stepY = () => { const r = e.y + 28 * sy; if (this.cellFree(e.x - 27, r) && this.cellFree(e.x + 27, r)) e.y += sy; };
    const stepX = () => { const c = e.x + 28 * sx; if (this.cellFree(c, e.y - 27) && this.cellFree(c, e.y + 27)) e.x += sx; };
    for (let k = 0; k < steps; k++) {
      if (alongX) stepX(); else stepY();
      if (e.err < 0) e.err += e.incA;
      else { e.err += e.incB; if (alongX) stepY(); else stepX(); }
    }
    this.exactSync();
  }
  /** Průchodnost pole pro hráče (1637:0008): stěna, dveře jen úplně otevřené (1000:01e0), blokující objekt nebo monstrum. */
  private cellFree(ux: number, uy: number): boolean {
    const tx = ux >> 6, tz = uy >> 6;
    if (tx < 0 || tz < 0 || tx >= SIZE || tz >= SIZE) return false;
    const i = idx(tx, tz), door = this.level.doors.get(i);
    if (door) { if (door.open < 1 || door.dir < 0) return false; }
    else if (this.level.solid(tx, tz)) return false;
    if (door && this.level.blockers[i] > 0) return false;
    for (const g of this.guards) if (g.alive && g.tx === tx && g.tz === tz) return false;
    return true;
  }
  private exactSync() {
    const e = this.ex, p = this.player;
    p.x = e.x / 64; p.z = e.y / 64; p.a = ((e.deg - 90) * Math.PI) / 180;
  }
  /** Použití podle originálu: pole v oktantu úhlu (1000:0704). */
  useAhead() {
    const p = this.player;
    const deg = ((Math.round((p.a * 180) / Math.PI + 90) % 360) + 360) % 360;
    const i = idx(Math.floor(p.x), Math.floor(p.z)) + USE_DIR[Math.floor(deg / 45)];
    if (!this.dead && !this.prompt && i >= 0 && i < SIZE * SIZE) this.useTile(i);
  }
  /** Výstřel z ukázky; `pressed` = v minulém snímku tlačítko drženo nebylo (DS:0B5E). */
  fireDemo(pressed: boolean) { if (!this.dead && !this.prompt) this.fire(pressed); }

  private occupiedForDoor(i: number) { return this.occupied(i); }
  private occupied(i: number): boolean {
    if (idx(Math.floor(this.player.x), Math.floor(this.player.z)) === i) return true;
    for (const g of this.guards) if (g.alive && idx(g.tx, g.tz) === i) return true;
    return this.level.blockers[i] > 0;
  }

  private markSeen() {
    const px = Math.floor(this.player.x), pz = Math.floor(this.player.z);
    for (let z = pz - 9; z <= pz + 9; z++) for (let x = px - 9; x <= px + 9; x++) {
      if (x < 0 || z < 0 || x >= SIZE || z >= SIZE) continue;
      if (this.level.seen[idx(x, z)]) continue;
      if (this.level.los(this.player.x, this.player.z, x + 0.5, z + 0.5)) this.level.seen[idx(x, z)] = 1;
    }
  }

  // ------------------------------------------------------------------ rekvizity a předměty
  private animateProp(p: Prop) {
    if (!p.alive || !p.bb || p.frames.length < 2) return;
    if (p.animStart >= 0) {
      const k = Math.min(p.frames.length - 1, Math.floor((this.time - p.animStart) / 0.12));
      p.bb.set(p.frames[k]);
    } else if (p.period > 0) p.bb.set(p.frames[Math.floor((this.time * 1000) / p.period) % p.frames.length]);
  }

  private removeProp(p: Prop) {
    if (p.solid) this.level.blockers[p.i]--;
    p.alive = false;
    if (p.bb) { this.scene.remove(p.bb.mesh); p.bb.dispose(); }
  }

  private pickups() {
    const { x, z } = this.player;
    for (const p of this.props) {
      if (!p.alive || Math.abs(p.x - x) > 0.6 || Math.abs(p.z - z) > 0.6) continue;
      if (this.pickup(p)) { this.removeProp(p); this.flashPick = 0.15; }
    }
  }

  private pickup(p: Prop): boolean {
    const d = p.def, inv = this.inv, nm = d.name;
    const key = this.level.keyFromName(nm);
    switch (d.type) {
      case 'KEY': if (key) { this.keys.add(key); this.say(`Sebral jsi ${KEY_CZ[key]} klíč.`); this.audio.play(SND.PICK_KEY); } return true;
      case 'IDCARD': if (key) { this.cards.add(key); this.say(`Sebral jsi ${key === 'red' ? 'červenou' : 'žlutou'} ID kartu.`); this.audio.play(SND.PICK_KEY); } return true;
      case 'FOOD': {
        if (inv.health >= 100) return false;
        inv.health = Math.min(100, inv.health + (/full/i.test(nm) ? 20 : 10)); // 20 >> index (1aea:07ce)
        this.audio.play(SND.PICK_POTION); return true;
      }
      case 'MAGICEYE': if (inv.eye >= 100) return false; inv.eye = Math.min(100, inv.eye + 20); this.audio.play(SND.PICK_EYE); this.say('Magické oko (Tab = mapa)'); return true;
      case 'CRYSTALB': if (inv.ball >= 100) return false; inv.ball = Math.min(100, inv.ball + 20); this.audio.play(SND.PICK_BALL); this.say('Křišťálová koule (F10 = radar)'); return true;
      case 'PENTAGRAM': if (key) { this.pentagrams.add(key); this.say(`Pentagram (${this.pentagrams.size}/4)`); this.audio.play(SND.PICK_KEY); } return true;
      case 'SCROLL': { const code = nm.match(/"(\d+)"/)?.[1]; this.say(`Svitek: „${code ?? '?'}“`, 8); this.audio.play(SND.PICK_KEY); return true; }
      case 'AMMO': {
        const pool = /bullet/i.test(d.image) || /silver/i.test(nm) ? 2 : /spbook|spell/i.test(d.image + nm) ? 1 : 0;
        if (inv.ammo[pool] >= 100) return false;
        inv.ammo[pool] = Math.min(100, inv.ammo[pool] + 20);
        this.audio.play(SND.PICK_AMMO); return true;
      }
      case 'WEAPON': {
        const w = /wand/i.test(nm) ? Weapon.Wand : /pistol/i.test(nm) && !/plasma/i.test(nm) ? Weapon.Silver : /multi/i.test(nm) ? Weapon.AutoLaser : Weapon.Laser;
        const had = inv.weapons[w];
        inv.weapons[w] = true;
        const pool = AMMO_POOL[w];
        inv.ammo[pool] = 50; // zbraň nastaví zásobník na 50 (183d:0ba6)
        if (inv.weapon < 0) inv.weapon = w; // vybere se jen bez jiné zbraně v ruce (183d:0cac)
        if (!had) this.say(`${WEAPON_NAMES[w]} (${w + 1})`);
        this.audio.play(SND.PICK_WEAPON); return true;
      }
    }
    return false;
  }

  private triggers() {
    const i = idx(Math.floor(this.player.x), Math.floor(this.player.z));
    const d = this.level.def(this.level.tiles[i]);
    if (!d) return;
    // skriptované dlaždice TRIGGER1/TRIGGER2 (183d:2250), každá událost jednou za level (DS:430A/430B)
    const g1 = d.type === 'TRIGGER1', g2 = d.type === 'TRIGGER2', E = this.episode, L = this.levelNum;
    if (!g1 && !g2) return;
    if (E === 1 && L === 7 && g1 && this.stormState === 0) {         // 183d:216e
      this.stormState = 1; this.dark = true; this.level.setDark(true, this.wallTexDark);
      this.audio.play(98); // událost 0x42
      this.say('Ale ne! Bouřka asi vyhodila pojistky!', 4);
    } else if (E === 1 && L === 9) {                                   // zaseknutí a uvolnění zbraní (DS:4198)
      if (g1 && !this.jammed) { this.jammed = true; this.audio.play(SND.JAM); }
      else if (g2 && this.jammed) { this.jammed = false; this.audio.play(SND.JAM); }
    } else if (E === 1 && L === 10 && g1 && !this.oneShotA) {          // 183d:2198: doktor zmrazí hráče a zabije ho
      this.oneShotA = true; this.audio.play(50); // událost 0x12
      this.frozen = true; this.cheats.omnipotent = false; this.drhFury = true;
      this.say('Tak! Objevil jsi mě!', 6);
      this.say('Blázne! Opravdu sis myslel, že mě porazíš? Nemáš ponětí o mé moci!', 8);
      this.say('Sbohem, příteli! Tohle je tvůj konec!', 10);
    } else if (E === 1 && L === 10 && g2 && !this.oneShotB) {          // 183d:21e8
      this.oneShotB = true; this.say('Podívej se tam! Penelope a zlý Dr. Hamerstein!', 6);
    } else if (E === 2 && L === 10 && g1 && !this.oneShotA) {          // 183d:221c
      this.oneShotA = true; this.say('RYCHLE! Znič plazmové jádro!', 6);
    } else if (E === 3 && L === 1 && g1 && !this.oneShotA) {           // 183d:2236
      this.oneShotA = true;
      this.say('Probíráš se a vidíš, jak zbytkové záření zničeného plazmového jádra pomalu slábne.', 10);
      this.say('Když se jádro zhroutilo do jiné dimenze, výbuch zablokoval automatické dveře a rozházel tvé věci. Zdá se, že odsud nevede žádná cesta ven!', 12);
    } else if (E === 3 && L === 10 && g1 && !this.oneShotA) {          // 183d:2202
      this.oneShotA = true; this.say('Podívej! To je Penelope! Kde je Dr. Hamerstein?', 6);
    }
  }
  private radioOn = false;
  private oneShotA = false;
  private tuneBefore = 0;
  private oneShotB = false;
  /** hráč se nemůže hýbat (DS:4154) */
  frozen = false;
  /** E1L10: doktor ubírá 100 (příznak DS:430A v 183d:0408) */
  drhFury = false;
  /** E1L7: 0 světla svítí, 1 bouřka vyhodila pojistky, 2 opraveno (DS:430A) */
  private stormState = 0;

  // ------------------------------------------------------------------ použití (mezerník)
  use() { this.useAhead(); }

  private useTile(i: number): boolean {
    const L = this.level, x = i % SIZE, z = Math.floor(i / SIZE);
    // rekvizity
    const prop = this.props.find((q) => q.alive && q.i === i && /^(SAFE|TRUNK|ACTION|PUSH)$/.test(q.def.type));
    if (prop) return this.useProp(prop);
    const door = L.doors.get(i);
    if (door) {
      if (door.remote) { this.say('Tyhle dveře se otevírají z ovládacího panelu.'); return true; }
      if (door.lock && !this.keys.has(door.lock)) { this.say(`Potřebuješ ${KEY_CZ[door.lock]} klíč.`); return true; }
      if (door.card && !this.cards.has(door.card)) { this.say(`Potřebuješ ${door.card === 'red' ? 'červenou' : 'žlutou'} ID kartu.`); return true; }
      // dveře se použitím přepínají (1000:0598): otevřené nebo otevírající se zavře, zavřené otevře.
      // Při zhasnutých světlech (DS:430E) se dveře neovládají vůbec.
      if (this.dark) return true;
      // dvojice dveří a závěsů se ovládá společně, aby se rozevřela od středu
      const pair = [door, L.partner(door)].filter((q): q is NonNullable<typeof q> => !!q);
      if ((door.open > 0 && door.dir >= 0) && !pair.some((q) => this.occupiedForDoor(q.i))) {
        for (const q of pair) { q.dir = -1; q.holdTimer = 0; }
        this.audio.play(SND.DOOR_CLOSE);
      } else if (pair.map((q) => L.openDoor(q)).some(Boolean)) this.audio.play(SND.DOOR);
      return true;
    }
    const sl = L.sliders.get(i);
    if (sl && sl.kind === 'panel') {
      if (L.openSlider(sl)) { this.audio.play(SND.PANEL); this.say('Tajný panel!', 1.5); }
      return true;
    }
    const d = L.def(L.tiles[i]);
    if (!d) return false;
    const t = d.type;
    if (t === 'LEVEL_UP' || t === 'LEVEL_UP2') {
      const skip = t === 'LEVEL_UP2' ? 2 : 1;
      this.finishLevel(this.levelNum + skip);
      return true;
    }
    const cls = this.ep.tileClass[L.tiles[i]] ?? 0, id = L.tiles[i];
    if (cls >= 0x0d && cls <= 0x14) {
      // schody a dumb waiter (1d29:1bd4): nabídka Climb up / Climb down, cíl je dlaždice s číslem o 1 vyšším / nižším
      const [first, last] = this.classRange(cls);
      const options: { label: string; tile: number }[] = [];
      const up = id + 1 <= last ? this.firstTileX(id + 1) : -1, down = id - 1 >= first ? this.firstTileX(id - 1) : -1;
      if (up >= 0) options.push({ label: 'Nahoru', tile: up });
      if (down >= 0) options.push({ label: 'Dolů', tile: down });
      if (options.length === 1) { this.teleportNear(options[0].tile); this.audio.play(SND.DOOR); }
      else if (options.length) this.prompt = { kind: 'elevator', title: 'SCHODY', options, sel: 0 };
      return true;
    }
    if (cls >= 0x1d && cls <= 0x24) {
      // výtah (1d29:1c76): patra jsou dlaždice třídy výtahu v pořadí čísel, předvybrané je aktuální patro
      const [first, last] = this.classRange(cls);
      const options: { label: string; tile: number }[] = [];
      let sel = 0;
      for (let k = first; k <= last; k++) {
        const ti = k === id ? i : this.firstTileX(k);
        if (ti < 0) continue;
        if (k === id) sel = options.length;
        options.push({ label: `Patro ${k - first + 1}`, tile: ti });
      }
      this.prompt = { kind: 'elevator', title: 'VÝTAH – zvol patro', options, sel };
      return true;
    }
    if (cls >= 0x19 && cls <= 0x1c) {
      // zamčené dveře ve zdi (1d29:1e1a): s klíčem projde hráč na druhou stranu téže dlaždice („You use the … key“)
      const lock = (['red', 'green', 'blue', 'yellow'] as KeyColor[])[cls - 0x19];
      if (!this.keys.has(lock)) { this.say(`Potřebuješ ${KEY_CZ[lock]} klíč.`); return true; }
      this.say(`Použil jsi ${KEY_CZ[lock]} klíč.`);
      this.audio.play(82); // 183d:0e6a
      this.teleportNear(i);
      return true;
    }
    if (t === 'WARP_S1') {
      if (this.pentagrams.size < 4) {
        // DS:0F28 a jména pentagramů DS:0E1E
        const names: Record<KeyColor, string> = { red: 'Pentagram dobrého zdraví', green: 'Pentagram síly', blue: 'Pentagram dobrého zraku', yellow: 'Pentagram poznání' };
        const missing = KEY_COLORS_ALL.filter((k) => !this.pentagrams.has(k)).map((k) => names[k]).join(', ');
        this.say(`Tohle je portál na „Druhou stranu“. Neprojdeš, dokud nesebereš všechny 4 pentagramy. Chybí: ${missing}.`, 6);
        return true;
      }
      const dest = this.findTiles((dd) => dd.type === 'WARP_S2')[0];
      if (dest !== undefined) { this.teleportNear(dest); this.mirrorPassed = true; this.audio.play(SND.LEVEL_END); this.say('Zrcadlo puklo odshora dolů!'); }
      return true;
    }
    if (t === 'CONTROL') {
      // ovládací panel (183d:1276): nabídka z 2C08:1000, nabízí jen proveditelné volby
      const id = d.name.match(/#\d/)?.[0] ?? '#1';
      const doorsOpen = this.panelOpen.has(id);
      const options = [
        doorsOpen ? { label: 'Zavřít dálkové dveře', tile: 0x1c } : { label: 'Otevřít dálkové dveře', tile: 0x1b },
        this.power ? { label: 'Vypnout dálková děla', tile: 0x1e } : { label: 'Zapnout dálková děla', tile: 0x1d },
        { label: 'Zrušit', tile: 6 },
      ];
      this.prompt = { kind: 'control', options, id, sel: 0 };
      return true;
    }
    if (t === 'SPECIAL1') {
      L.playWallAnimation(L.tiles[i]);
      // pojistková skříň opraví světla jen po bouřce (183d:2312 → 235c)
      if (/fuse/i.test(d.name) && this.stormState === 1) {
        this.stormState = 2; this.dark = false; this.level.setDark(false, this.wallTexDark);
        this.audio.play(82); // 183d:0e6a, událost 0x32
        this.say('Výborně! Opravil jsi elektřinu!', 4);
      }
      this.audio.play(SND.PANEL);
      return true;
    }
    void x; void z;
    return false;
  }

  private useProp(p: Prop): boolean {
    const d = p.def;
    if (d.type === 'PUSH') return this.push(p);
    if (d.type === 'ACTION') { // rádio v E1L9
      if (this.radioOn) return true;
      this.radioOn = true;                     // 183d:0fa6: zpráva DS:139A, zvuk 0x45, skladba 3
      this.audio.play(SND.RADIO);
      this.tuneBefore = this.audio.currentTrack;
      this.audio.playMusic(3);
      const dancers = [...this.ep.objects.values()].find((d) => d.type === 'GUARD26')?.id ?? 0x8c;
      startDance(this, dancers);
      this.say('Najdeme nějakou taneční hudbu!', 4);
      return true;
    }
    if (p.opened) { this.takeContents(p); return true; }
    if (d.type === 'SAFE') {
      const code = this.nearestSafeCode(p);
      this.prompt = { kind: 'safe', code, entered: '', prop: p };
      return true;
    }
    if (d.type === 'TRUNK') { this.openContainer(p); return true; }
    return false;
  }

  safeInput(ch: string) {
    const pr = this.prompt;
    if (!pr || pr.kind !== 'safe') return;
    if (ch === 'Backspace') { pr.entered = pr.entered.slice(0, -1); return; }
    if (ch === 'Enter') {
      if (pr.entered === pr.code || !pr.code) { this.prompt = null; this.openContainer(pr.prop); }
      else { this.say('Je mi líto, to není správná kombinace.'); this.prompt = null; }
      return;
    }
    if (/^\d$/.test(ch) && pr.entered.length < 8) pr.entered += ch;
  }
  elevatorInput(n: number) {
    const pr = this.prompt;
    if (pr && pr.kind === 'control') { this.controlInput(pr, n); return; }
    if (!pr || pr.kind !== 'elevator') return;
    const o = pr.options[n - 1];
    if (!o) return;
    this.prompt = null;
    const here = idx(Math.floor(this.player.x), Math.floor(this.player.z));
    if (this.exitOf(o.tile)?.i === here) return; // aktuální patro
    this.teleportNear(o.tile);
    this.audio.play(SND.DOOR);
  }
  cancelPrompt() { this.prompt = null; }
  /** Posun výběru v nabídce šipkami (1d29:1946). */
  promptNav(d: number) { const p = this.prompt; if (p && p.kind !== 'safe') p.sel = (p.sel + d + p.options.length) % p.options.length; }
  promptConfirm() { const p = this.prompt; if (p && p.kind !== 'safe') this.elevatorInput(p.sel + 1); }
  /** stav dálkových dveří podle panelu (DS:4308) */
  private panelOpen = new Set<string>();
  private controlInput(pr: { options: { label: string; tile: number }[]; id: string }, n: number) {
    const o = pr.options[n - 1];
    if (!o) return;
    this.prompt = null;
    const L = this.level;
    if (o.tile === 0x1b || o.tile === 0x1c) {
      const open = o.tile === 0x1b;
      for (const door of L.doors.values()) if (door.remote === pr.id) {
        if (open) L.openDoor(door); else if (!this.occupied(door.i)) door.dir = -1;
      }
      if (open) this.panelOpen.add(pr.id); else this.panelOpen.delete(pr.id);
      this.audio.play(open ? SND.DOOR : SND.DOOR_CLOSE);
    } else if (o.tile === 0x1d || o.tile === 0x1e) {
      this.power = !this.power; // 183d:13b8
      this.say(this.power ? 'Dálková děla jsou zapnutá.' : 'Dálková děla jsou vypnutá.', 3);
    }
  }

  /** Otevření truhly nebo trezoru (183d:0eb2): napoprvé se jen otevře, obsah se bere dalším použitím. */
  private openContainer(p: Prop) {
    p.opened = true; p.animStart = this.time;
    this.audio.play(SND.RADIO); // událost 0x45
  }

  /** Vybrání obsahu (183d:0dae). „Pentagram“ v názvu truhly je jen motiv na víku, obsahem není. */
  private takeContents(p: Prop) {
    if (p.emptied) { this.say('Je to prázdné!'); return; }
    p.emptied = true;
    const content = p.def.name.match(/\((.*)\)/)?.[1] ?? '';
    const inv = this.inv, key = this.level.keyFromName(content);
    if (/ID card/i.test(content) && key) { this.cards.add(key); this.say('Uvnitř je ID karta.'); this.audio.play(SND.PICK_KEY); return; }
    if (/Key/i.test(content) && key) { this.keys.add(key); this.say(`Uvnitř je ${KEY_CZ[key]} klíč.`); this.audio.play(SND.PICK_KEY); return; }
    if (/Health/i.test(content)) { inv.health = 100; inv.score += 150; this.say('Zdraví doplněno.'); }
    else if (/Ammo/i.test(content)) {
      // plazma vždy, ostatní zásobníky jen pro zbraně, které hráč má
      inv.ammo[AMMO_POOL[0]] = 100;
      if (inv.weapons[2]) inv.ammo[AMMO_POOL[2]] = 100;
      if (inv.weapons[1]) inv.ammo[AMMO_POOL[1]] = 100;
      inv.score += 100; this.say('Munice doplněna.');
    } else if (/Eyes/i.test(content)) { inv.eye = 100; inv.score += 250; this.say('Magické oko nabito.'); }
    else if (/Balls/i.test(content)) { inv.ball = 100; inv.score += 250; this.say('Křišťálová koule nabita.'); }
    this.audio.play(SND.PICK_HEALTH); // událost 0x30
  }

  private nearestSafeCode(p: Prop): string {
    let best = '', bd = 1e9;
    const L = this.level;
    for (let i = 0; i < SIZE * SIZE; i++) {
      const d = L.def(L.tiles[i]);
      if (d?.type !== 'SAFESPOT') continue;
      const dist = Math.hypot((i % SIZE) + 0.5 - p.x, Math.floor(i / SIZE) + 0.5 - p.z);
      if (dist < bd) { bd = dist; best = d.name.match(/"(\d+)"/)?.[1] ?? ''; }
    }
    return best;
  }

  private push(p: Prop): boolean {
    const ca = Math.cos(this.player.a), sa = Math.sin(this.player.a);
    const dx = Math.abs(ca) > Math.abs(sa) ? Math.sign(ca) : 0, dz = dx ? 0 : Math.sign(sa);
    const nx = Math.floor(p.x) + dx, nz = Math.floor(p.z) + dz;
    const ni = idx(nx, nz);
    if (this.level.solid(nx, nz) || this.level.isDoorTile(this.level.tiles[ni]) || this.guards.some((g) => g.alive && idx(Math.floor(g.x), Math.floor(g.z)) === ni)) {
      this.say('Dál to nejde.'); return true;
    }
    this.level.blockers[p.i]--;
    p.x += dx; p.z += dz;
    this.level.blockers[p.i]++;
    p.bb?.setPos(p.x, p.z);
    this.audio.play(SND.PANEL, 0.5);
    return true;
  }

  private findTiles(pred: (d: DefRow) => boolean): number[] {
    const out: number[] = [];
    const L = this.level;
    for (let i = 0; i < SIZE * SIZE; i++) { const d = L.def(L.tiles[i]); if (d && pred(d)) out.push(i); }
    return out;
  }

  /** Nejnižší a nejvyšší číslo dlaždice dané třídy (10f7:0004, 10f7:00ce). */
  private classRange(cls: number): [number, number] {
    const tc = this.ep.tileClass;
    let first = -1, last = -1;
    for (let t = 1; t < 256; t++) if (tc[t] === cls) { if (first < 0) first = t; last = t; }
    return [first, last];
  }
  /** První výskyt dlaždice v mapě při průchodu po sloupcích, jako 10f7:0484. */
  private firstTileX(id: number): number {
    const T = this.level.tiles;
    for (let x = 0; x < SIZE; x++) for (let z = 0; z < SIZE; z++) if (T[idx(x, z)] === id) return idx(x, z);
    return -1;
  }
  /**
   * Výstupní pole cílové dlaždice (10f7:0354): sever, východ, jih, západ. Volné je pole, které není stěna ani dveře
   * (třídy 1–0x40), nestojí na něm blokující objekt a není to pole hráče. Hráč se otočí od dlaždice (1000:0836).
   */
  private exitOf(i: number): { i: number; deg: number } | null {
    const L = this.level, x = i % SIZE, z = Math.floor(i / SIZE);
    const here = idx(Math.floor(this.player.x), Math.floor(this.player.z));
    for (const [ox, oz, deg] of [[0, -1, 0], [1, 0, 90], [0, 1, 180], [-1, 0, 270]]) {
      const nx = x + ox, nz = z + oz;
      if (nx < 0 || nz < 0 || nx >= SIZE || nz >= SIZE) continue;
      const j = idx(nx, nz), c = this.ep.tileClass[L.tiles[j]] ?? 0;
      if (j === here || (c >= 1 && c <= 0x40 && !L.opened.has(j)) || L.blockers[j] > 0) continue;
      return { i: j, deg };
    }
    return null;
  }
  private teleportNear(i: number) {
    const e = this.exitOf(i);
    if (!e) { this.say('Cesta je zablokovaná.'); return; }
    this.player.x = (e.i % SIZE) + 0.5; this.player.z = Math.floor(e.i / SIZE) + 0.5;
    this.player.a = ((e.deg - 90) * Math.PI) / 180;
    this.exactInit();
  }

  // ------------------------------------------------------------------ střelba
  selectWeapon(w: number) {
    if (this.inv.weapons[w]) { this.inv.weapon = w; return; }
    this.say('Tuhle zbraň ještě nemáš.');
  }

  /** Výstřel (16b0:0b43 → 183d:0c56): odstup v tikách podle zbraně, mimo automatu jen na nový stisk. */
  private fire(pressed: boolean) {
    const inv = this.inv;
    if (inv.weapon < 0) return;
    const w = inv.weapon, pool = AMMO_POOL[w];
    if (this.fireTicks < FIRE_TICKS[w] || !(AUTO_FIRE[w] || pressed)) return;
    this.fireTicks = 0;
    if (this.jammed) { this.say('Tvoje zbraň se zasekla!', 1); this.audio.play(SND.JAM, 0.5); return; }
    if (inv.ammo[pool] <= 0) { this.say(`Došla munice (${['plazma', 'kouzla', 'stříbro'][pool]}).`, 1.2); return; }
    if (!this.cheats.omnipotent) inv.ammo[pool]--;
    this.flashFire = 0.1;
    this.audio.play(SND.FIRE[w]);
    this.noise();
    const p = this.player;
    if (w === Weapon.Silver) { this.hitscan(); return; }
    const fly = this.bank.frames(w === Weapon.Wand ? 0xfd : 0xfb), boom = this.bank.frames(w === Weapon.Wand ? 0xfe : 0xfc);
    if (!fly.length) return;
    const bb = new Billboard(this.bank, fly[0]);
    bb.scale = 0.6;
    bb.set(fly[0]);
    const dx = Math.cos(p.a), dz = Math.sin(p.a);
    const pr: Projectile = { x: p.x + dx * 0.3, z: p.z + dz * 0.3, dx, dz, weapon: w, bb, fly, boom, t: 0, ox: p.x, oz: p.z };
    bb.setPos(pr.x, pr.z, 0.38);
    this.scene.add(bb.mesh);
    this.projectiles.push(pr);
  }

  private hitscan() {
    const p = this.player;
    const dx = Math.cos(p.a), dz = Math.sin(p.a);
    for (let s = 0.2; s < 40; s += 0.05) {
      const x = p.x + dx * s, z = p.z + dz * s;
      const g = this.guardAt(x, z, 0.32);
      if (g) { this.damageGuard(g, Weapon.Silver, s); this.spark(x - dx * 0.2, z - dz * 0.2, 0xfc); return; }
      if (this.level.opaque(Math.floor(x), Math.floor(z))) { this.wallHit(Math.floor(x), Math.floor(z), Weapon.Silver); this.spark(x - dx * 0.1, z - dz * 0.1, 0xfc); return; }
    }
  }

  private guardAt(x: number, z: number, r: number, sameTile = false): Guard | null {
    for (const g of this.guards) if (g.alive && g.n !== 26 && Math.abs(g.x - x) < r && Math.abs(g.z - z) < r && (!sameTile || (g.tx === Math.floor(x) && g.tz === Math.floor(z)))) return g;
    return null;
  }

  private updateProjectiles(dt: number) {
    for (const pr of [...this.projectiles]) {
      pr.t += dt;
      pr.bb.set(pr.fly[Math.floor(pr.t / 0.08) % pr.fly.length]);
      let hit = false;
      const steps = 6;
      for (let s = 0; s < steps && !hit; s++) {
        pr.x += (pr.dx * BOLT_SPEED * dt) / steps; pr.z += (pr.dz * BOLT_SPEED * dt) / steps;
        const g = this.guardAt(pr.x, pr.z, BOLT_HIT, true);
        if (g) { this.damageGuard(g, pr.weapon, Math.hypot(g.x - this.player.x, g.z - this.player.z)); hit = true; break; }
        const tx = Math.floor(pr.x), tz = Math.floor(pr.z);
        if (this.level.opaque(tx, tz)) { this.wallHit(tx, tz, pr.weapon); pr.x -= pr.dx * 0.15; pr.z -= pr.dz * 0.15; hit = true; }
      }
      pr.bb.setPos(pr.x, pr.z, 0.38);
      if (hit || pr.t > 5) {
        this.scene.remove(pr.bb.mesh); pr.bb.dispose();
        this.projectiles.splice(this.projectiles.indexOf(pr), 1);
        if (hit) this.addEffect(pr.x, pr.z, pr.boom, 0.38, 0.6);
      }
    }
  }

  private spark(x: number, z: number, obj: number) { this.addEffect(x, z, this.bank.frames(obj), 0.4, 0.5); }
  private addEffect(x: number, z: number, frames: number[], y: number, scale: number) {
    if (!frames.length) return;
    const bb = new Billboard(this.bank, frames[0]);
    bb.scale = scale; bb.set(frames[0]); bb.setPos(x, z, y);
    this.scene.add(bb.mesh);
    this.effects.push({ bb, frames, t: 0, frameTime: 0.08 });
  }
  private updateEffects(dt: number) {
    for (const e of [...this.effects]) {
      e.t += dt;
      const k = Math.floor(e.t / e.frameTime);
      if (k >= e.frames.length) { this.scene.remove(e.bb.mesh); e.bb.dispose(); this.effects.splice(this.effects.indexOf(e), 1); continue; }
      e.bb.set(e.frames[k]);
    }
  }

  private wallHit(x: number, z: number, weapon: number) {
    const s: Slider | undefined = this.level.sliders.get(idx(x, z));
    if (!s || s.opening || s.progress > 0) return;
    if (s.kind === 'explode') {
      this.level.openSlider(s); this.audio.play(SND.EXPLODE);
      this.addEffect(x + 0.5, z + 0.5, this.bank.frames(0xfc), 0.2, 1.6);
    } else if (s.kind === 'core') {
      s.hp -= 1; // každý 20. zásah jádra spustí výbuch (183d:2512)
      this.addEffect(x + 0.5, z + 0.5, this.bank.frames(0xfc), 0.3, 1);
      if (s.hp <= 0) this.destroyCore();
    }
  }

  private destroyCore() {
    for (const s of this.level.sliders.values()) if ((s.kind === 'core' || s.kind === 'explode') && s.progress === 0) {
      this.level.openSlider(s);
      this.addEffect(s.x + 0.5, s.z + 0.5, this.bank.frames(0xfc), 0.2, 2);
    }
    this.audio.play(SND.EXPLODE);
    this.say('GRATULUJEME! Zničil jsi plazmové jádro!', 6); // DS:11D8, DS:1258
    this.say('Bohužel tě síla výbuchu přemohla… Snad se zotavíš včas na finální souboj v epizodě tři!!!', 8);
    this.episodeEnd(3);
  }

  /** Hluk výstřelu (14c7:08a0): první výstřel v podlahové zóně vzbudí její monstra. */
  private noise() {
    hearShot(this, this.playerZone(), this.heardZones);
  }

  private damageGuard(g: Guard, weapon: number, dist: number) {
    if (!g.alive) return;
    const div = DAMAGE_DIV[g.n] ?? [1, 1, 1, 1];
    let dmg: number;
    if (g.n === 15) dmg = this.episode === 3 ? 3 : 0; // Dr. Hamerstein: silové pole, zranitelný jen v E3
    else {
      // 183d:01c0: raw = 8 × (pata spritu − horizont) + random % 25; pata = 33600 × (šířka/2) / hloubka (1c7d:0004, 1c7d:0128)
      const raw = 8 * Math.floor(FOOT_K / Math.max(0.25, dist)) + rnd(25);
      dmg = div[weapon] ? Math.floor(raw / div[weapon]) : 0;
    }
    if (this.difficulty === 0) dmg *= 2; else if (this.difficulty === 2) dmg = Math.floor(dmg / 2);
    dmg = Math.min(255, dmg);
    if (dmg <= 0) { if (g.n === 14) this.say('Pozor, ty nemehlo! Skoro jsi mě trefil!', 2); return; } // Penelope (183d:0258, DS:1068)
    if (dmg >= g.hp) this.killGuard(g);
    else {
      g.hp -= dmg;
      painGuard(this, g); // zásah, který nezabije, je v originálu bez zvuku (14c7:1304)
    }
  }

  private killGuard(g: Guard) {
    g.hp = 0;
    const death = profileFor(g.n).hurt; // 183d:1922
    if (death.length) this.audio.play(death, this.volumeAt(g.x, g.z));
    if (g.n === 10) { g.transform = true; startDeath(g); return; } // Drákula → netopýr (2. fáze, síla 255)
    startDeath(g);
    this.inv.score += GUARD_SCORE[g.n] ?? 0;
    this.kills++;
    if (g.n === 15 && this.episode === 3) { this.say('Vyhrál jsi! Vyhrál jsi!', 6); this.episodeEnd(4); } // DS:1086
  }

  // ------------------------------------------------------------------ rozhraní pro AI (ai.ts)
  volumeAt(x: number, z: number) { return Math.max(0.15, 1 - Math.hypot(x - this.player.x, z - this.player.z) / 20); }
  playerZone() { return this.level.zoneAt(Math.floor(this.player.x), Math.floor(this.player.z)); }
  guardAlertSound(g: Guard) { const a = profileFor(g.n).alert; if (a.length) this.audio.play(a, this.volumeAt(g.x, g.z)); }
  /** Konec animace smrti: mrtvola, nebo druhá fáze Drákuly. */
  guardDied(g: Guard) {
    if (!g.transform) { g.state = ST.DEAD; return; }
    const slot = 256 + 0x80; // netopýr
    g.transform = false;
    g.n = 13; g.hp = 255; g.attackType = 0; g.strategy = 0;
    g.first = this.ep.img.slotFirst[slot]; g.seq = this.ep.img.seq[slot];
    g.state = ST.ATTACK;
    dirFrames(this, g, true);
  }
  /** Chrlič vystupuje ze zdi – zeď zmizí (14c7:0c6e, tik 8). */
  openGuardWall(g: Guard) {
    const s = this.level.sliders.get(idx(g.tx, g.tz));
    if (s && s.kind === 'oneshot') this.level.openSlider(s);
  }
  endDance() { endDance(this); this.audio.play(SND.RADIO); if (this.tuneBefore) this.audio.playMusic(this.tuneBefore); } // 183d:10da

  hurtPlayer(dmg: number) {
    if (this.cheats.omnipotent || this.dead || dmg <= 0) return;
    this.flashHurt = 0.3;
    if (dmg >= this.inv.health) {
      this.inv.health = 0; this.dead = true;
      this.audio.play(SND.PLAYER_DIE);
      // E1L10: doktorova past je závěr epizody 1 (v originálu následuje smrt hráče)
      if (this.drhFury) { this.say('Dr. Hamerstein tě přemohl… Příběh pokračuje v epizodě 2.', 999); this.dead = false; this.frozen = true; this.episodeEnd(1); return; }
      this.say('Zemřel jsi. Mezerník = znovu od začátku levelu.', 999);
    } else this.inv.health -= dmg;
  }

  /** Živá monstra do statistiky (183d:25de): nepočítá se Penelope, Dr. Hamerstein, dělo a tanečníci. */
  private enemiesLeft() { return this.guards.filter((g) => g.alive && ![14, 15, 18, 26].includes(g.n)).length; }

  /** Oheň na dlaždici hráče ubírá každý tik 100 / 10 / 2 zdraví (183d:20dc, tabulka DS:1516). */
  private caustic() {
    const o = this.level.objects[idx(Math.floor(this.player.x), Math.floor(this.player.z))];
    const d = this.ep.objects.get(o);
    if (!d || d.type !== 'CAUSTIC') return;
    const dmg = /large/i.test(d.name) ? 100 : /medium/i.test(d.name) ? 10 : 2;
    this.hurtPlayer(dmg);
  }

  // ------------------------------------------------------------------ konec levelu a epizody
  finishLevel(next: number) {
    if (this.result || this.endTimer > 0) return;
    this.audio.play(SND.LEVEL_END);
    const enemiesLeft = this.enemiesLeft();
    const panelsLeft = this.level.panelsTotal - this.level.panelsFound;
    const bonus = (enemiesLeft === 0 ? 5000 : 0) + (panelsLeft === 0 ? 5000 : 0); // 1d29:0a7a
    this.inv.score += bonus;
    this.result = { next: next <= 10 ? next : null, episodeDone: next > 10, enemiesLeft, panelsLeft, bonus };
  }
  /** kind: 1 = E1 konec (zrcadlo), 3 = plazmové jádro, 4 = Dr. Hamerstein poražen */
  private episodeEnd(_kind: number) {
    if (this.endTimer > 0 || this.result) return;
    const enemiesLeft = this.enemiesLeft();
    this.pendingResult = { next: null, episodeDone: true, enemiesLeft, panelsLeft: this.level.panelsTotal - this.level.panelsFound, bonus: 0 };
    this.endTimer = 4;
  }

  checkScripted() { /* skripty běží přes dlaždice TRIGGER v triggers() */ }

  // ------------------------------------------------------------------ uložení a načtení hry
  /** Ukládat jde jen během hraní (ne po smrti, na konci levelu ani v ukázce). */
  get canSave() { return !this.dead && !this.result && this.endTimer <= 0 && !this.banner; }

  serialize(carried: Inventory): SaveState {
    const L = this.level, self = this as unknown as Record<string, number | boolean>;
    const seqSlot = (q: unknown) => this.ep.img.seq.indexOf(q as never);
    const flags: Record<string, number | boolean> = {};
    for (const k of FLAG_KEYS) flags[k] = self[k];
    const seen: number[] = [];
    L.seen.forEach((v, i) => { if (v) seen.push(i); });
    const blockers: [number, number][] = [];
    L.blockers.forEach((v, i) => { if (v) blockers.push([i, v]); });
    return {
      v: 1, ep: this.episode, level: this.levelNum, difficulty: this.difficulty, savedAt: new Date().toISOString(),
      carried: JSON.parse(JSON.stringify(carried)), inv: JSON.parse(JSON.stringify(this.inv)),
      keys: [...this.keys], cards: [...this.cards], pentagrams: [...this.pentagrams],
      player: { ...this.player }, time: this.time, flags,
      panelOpen: [...this.panelOpen], heardZones: [...this.heardZones],
      props: this.props.map((p) => [p.alive, p.opened, p.emptied, p.x, p.z]),
      guards: this.guards.map((g) => {
        const o: Record<string, number | boolean | null> = {};
        const gr = g as unknown as Record<string, number | boolean>;
        for (const k of GUARD_KEYS) o[k] = gr[k];
        o.seqSlot = seqSlot(g.seq);
        o.danceFirst = g.danceSaved?.first ?? null; o.danceSeq = g.danceSaved ? seqSlot(g.danceSaved.seq) : null; o.danceStrategy = g.danceSaved?.strategy ?? null;
        return o;
      }),
      doors: [...L.doors.values()].map((d) => [d.i, d.open, d.dir, d.holdTimer]),
      sliders: [...L.sliders.values()].map((q) => [q.i, q.progress, q.opening, q.hp]),
      opened: [...L.opened], seen, blockers, panelsFound: L.panelsFound,
    };
  }

  /** Obnoví stav do čerstvě načteného levelu (stejná epizoda, level a pořadí objektů). */
  applyState(st: SaveState) {
    const L = this.level, self = this as unknown as Record<string, number | boolean>;
    this.inv = JSON.parse(JSON.stringify(st.inv));
    this.keys = new Set(st.keys); this.cards = new Set(st.cards); this.pentagrams = new Set(st.pentagrams);
    Object.assign(this.player, st.player);
    this.time = st.time;
    for (const k of FLAG_KEYS) if (k in st.flags) self[k] = st.flags[k];
    if (this.dark) L.setDark(true, this.wallTexDark);
    this.panelOpen = new Set(st.panelOpen); this.heardZones = new Set(st.heardZones);
    st.props.forEach(([alive, opened, emptied, x, z], k) => {
      const p = this.props[k];
      if (!p) return;
      p.opened = opened; p.emptied = emptied;
      if (opened && p.frames.length > 1) p.animStart = this.time - 10;
      if (p.x !== x || p.z !== z) { p.x = x; p.z = z; p.bb?.setPos(x, z); }
      if (!alive && p.alive) this.removeProp(p);
    });
    L.blockers.fill(0);
    for (const [i, n] of st.blockers) L.blockers[i] = n;
    st.guards.forEach((o, k) => {
      const g = this.guards[k];
      if (!g) return;
      const gr = g as unknown as Record<string, unknown>;
      for (const key of GUARD_KEYS) if (key in o) gr[key] = o[key];
      const seq = this.ep.img.seq[o.seqSlot as number];
      if (seq) g.seq = seq;
      g.danceSaved = o.danceFirst === null || o.danceFirst === undefined ? null
        : { first: o.danceFirst as number, seq: this.ep.img.seq[o.danceSeq as number], strategy: o.danceStrategy as number };
      if (g.state === ST.DEAD && !g.transform) g.bb.set(guardPicture(g));
      g.bb.setPos(g.x, g.z);
    });
    for (const [i, open, dir, hold] of st.doors) {
      const d = L.doors.get(i);
      if (!d) continue;
      d.open = open; d.dir = dir as 0 | 1 | -1; d.holdTimer = hold;
      L.placeDoor(d);
    }
    for (const i of st.opened) L.opened.add(i);
    for (const [i, progress, opening, hp] of st.sliders) {
      const q = L.sliders.get(i);
      if (!q) continue;
      q.progress = progress; q.opening = opening; q.hp = hp;
      L.placeSlider(q);
    }
    L.seen.fill(0);
    for (const i of st.seen) L.seen[i] = 1;
    L.panelsFound = st.panelsFound;
    this.prompt = null; this.messages = [];
  }
}

const KEY_COLORS_ALL: KeyColor[] = ['red', 'green', 'blue', 'yellow'];
