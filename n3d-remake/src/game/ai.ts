// AI monster podle dekompilace N3D.EXE (DOS v2.0), viz nitemare-3d-ai-dekompilace.md.
// Jednotky: pozice v 1/64 pole, čas v tikách (8 Hz). Adresy v komentářích = rozbalený obraz EXE.
import { rand } from './rand';
import type { DefRow, SeqDef, SeqRange } from '../data/formats';
import type { Billboard } from './sprites';
import { SIZE, idx } from './level';
import type { Game } from './game';

export const TICK = 1 / 8; // 1bde:00d4 – ms × 8 / 1000

/** Stavy rozcestníku 14c7:0d80 (+ vlastní DEAD pro mrtvolu). */
export const ST = {
  ANIM: 0x00, DELAY: 0x01, ALERT: 0x02, ATTACK: 0x03, FIRE: 0x04, DECIDE: 0x05, MOVE: 0x06, IDLE: 0x07, PATROL: 0x08,
  CANNON_OFF: 0x0e, CANNON_ON: 0x0f, CANNON_FIRE: 0x10, DOOR_RUN: 0x11, DYING: 0x12, EMERGE: 0x13, DANCE: 0x14, PAIN: 0x15,
  DEAD: 0x40,
} as const;

/** Tabulky z datového segmentu (DS:0AC2, 0ACA, 0AD4, 0ADC). Oktant 0 = sever, po směru hodin. */
const OCT_DX = [0, 1, 1, 1, 0, -1, -1, -1];
const OCT_DZ = [-1, -1, 0, 1, 1, 1, 0, -1];
const EMERGE_DX = [0, 8, 8, 0, 0, -8, -8, 0];
const EMERGE_DZ = [-8, 0, 0, 8, 8, 0, 0, -8];

const rnd = () => rand();
const sign = (v: number) => (v > 0 ? 1 : v < 0 ? -1 : 0);

export class Guard {
  wx: number; wz: number;   // pozice v 1/64 pole
  px: number; pz: number;   // pozice v minulém tiku (interpolace vykreslení)
  hp = 255;
  strategy = 0;             // 0 pronásleduje, 1 utíká ke dveřím, 2 bloudí, 3 chrlič ve zdi, 4 dělo
  attackType = 1;           // 0 zblízka, 1 na dálku
  state: number = ST.IDLE;
  next: number = ST.ALERT;
  timer = 0;
  oct = 0;
  vx = 0; vz = 0;
  zone = -1;
  seen = false;
  melee = false;
  rangeStart = 0; rangeCount = 1; frame = 0; view = -1;
  first = 0;
  seq!: SeqDef;
  transform = false;        // Drákula → netopýr
  /** výška nad podlahou v jednotkách (objekt +0x1A): létající monstra houpou mezi 10 a 35, při smrti padají o 5 za tik */
  elev = 0;
  /** směr houpání (monstrum +0x15) */
  bob = 0;
  danceSaved: { first: number; seq: SeqDef; strategy: number } | null = null;
  constructor(public id: number, public n: number, public def: DefRow, public bb: Billboard, wx: number, wz: number) {
    this.wx = this.px = wx; this.wz = this.pz = wz;
  }
  get x() { return this.wx / 64; }
  get z() { return this.wz / 64; }
  get tx() { return this.wx >> 6; }
  get tz() { return this.wz >> 6; }
  get alive() { return this.state !== ST.DYING && this.state !== ST.DEAD; }
  /** Penelope a tanečníci nejsou nepřátelé. */
  get hostile() { return this.alive && this.n !== 14 && this.n !== 26; }
}

// ---------------------------------------------------------------------- inicializace (183d:117a, 14c7:1660)
export function initGuard(G: Game, g: Guard, dirIndex: number, moving: boolean) {
  g.oct = (dirIndex & 3) * 2;
  if (moving) { g.vx = OCT_DX[g.oct] * 8; g.vz = OCT_DZ[g.oct] * 8; }
  const n = g.n;
  if ([1, 2, 3, 10, 13, 19].includes(n)) g.attackType = 0;
  if (n === 11 || n === 12) { g.attackType = 0; g.strategy = 3; }
  if (n === 14 || n === 15) g.next = ST.ANIM;
  if (n === 18) { g.strategy = 4; g.state = ST.CANNON_OFF; }
  if (n === 26) { g.state = ST.ANIM; g.next = ST.ANIM; }
  if (g.vx || g.vz) g.state = ST.PATROL;
  const cls = G.level.tileClass(g.tx, g.tz);
  if (cls === 'B' || cls === 'F') g.strategy = 2;
  else if (cls === 'C') g.strategy = 1;
  g.zone = G.level.zoneAt(g.tx, g.tz);
  dirFrames(G, g, true);
  if (g.state === ST.ANIM) { g.timer = g.rangeCount - 1; }
}

// ---------------------------------------------------------------------- pomocné funkce
const pwx = (G: Game) => G.player.x * 64;
const pwz = (G: Game) => G.player.z * 64;

/** Směr k hráči v 8 oktantech (1aea:0c0a, režim 1). */
function octToPlayer(G: Game, g: Guard) {
  const dx = pwx(G) - g.wx, dz = pwz(G) - g.wz, ax = Math.abs(dx), az = Math.abs(dz);
  if (az * 2 < ax) return dx < 1 ? 6 : 2;
  if (ax * 2 < az) return dz > 0 ? 4 : 0;
  if (dx > 0) return dz < 1 ? 1 : 3;
  return dz > 0 ? 5 : 7;
}

/** Výběr rozsahu snímků podle úhlu pohledu a stavu (14c7:012a). */
export function dirFrames(G: Game, g: Guard, force: boolean) {
  const s = g.seq;
  if (!s) return;
  const view = (4 + g.oct - octToPlayer(G, g)) & 7;
  if (view === g.view && !force) return;
  g.view = view;
  let list = s.stand;
  if (g.state === ST.MOVE) list = g.strategy !== 2 ? s.walk2 : s.stand;
  else if (g.state === ST.PATROL || g.state === ST.CANNON_FIRE || g.state === ST.DOOR_RUN) list = s.walk;
  setRange(g, list[view]);
}
function setRange(g: Guard, r: SeqRange) {
  g.rangeStart = r.start; g.rangeCount = Math.max(1, r.count); g.frame = r.start;
}
/** Spuštění animace s návratem do stavu next (14c7:0868). */
function anim(g: Guard, r: SeqRange, next: number) {
  setRange(g, r);
  g.timer = r.count - 1;
  g.state = ST.ANIM;
  g.next = next;
}

/** Zrak: max. 8 polí v ose, zorné pole ±1 oktant, přímá viditelnost (14c7:06d2). */
function sight(G: Game, g: Guard, fov: boolean) {
  if (G.dead) return false;
  const ptx = Math.floor(G.player.x), ptz = Math.floor(G.player.z);
  if (Math.abs(ptx - g.tx) > 8 || Math.abs(ptz - g.tz) > 8) return false;
  if (fov) {
    const rel = (octToPlayer(G, g) - g.oct + 8) & 7;
    if (rel !== 0 && rel !== 1 && rel !== 7) return false;
  }
  return G.level.los(g.x, g.z, G.player.x, G.player.z);
}
/** Může útočit? (14c7:07d2) */
function canAttack(G: Game, g: Guard) {
  g.seen = sight(G, g, false);
  g.melee = Math.abs(pwx(G) - g.wx) < 0x41 && Math.abs(pwz(G) - g.wz) < 0x41;
  return g.attackType === 0 ? g.melee : g.seen;
}

/** Průchodnost bodu (14c7:0254): hráč, stěny, objekty, dveře (odemčené monstrum otevře). */
function blocked(G: Game, g: Guard, x: number, z: number) {
  if (Math.abs(x - pwx(G)) < 0x2a && Math.abs(z - pwz(G)) < 0x2a && !G.dead) return true;
  const tx = x >> 6, tz = z >> 6;
  if (tx < 0 || tz < 0 || tx >= SIZE || tz >= SIZE) return true;
  const L = G.level, i = idx(tx, tz);
  const door = L.doors.get(i);
  if (door) {
    if (door.open >= 0.85) return false;
    if (door.lock || door.card || door.remote) return true;
    if (g.strategy === 1 && g.state !== ST.DOOR_RUN) doorRun(g, door);
    L.openDoor(door);
    return true;
  }
  if (L.isWallTile(L.tiles[i]) && !L.opened.has(i)) return true;
  if (L.blockers[i] > 0) return true;
  for (const o of G.guards) if (o !== g && o.alive && o.tx === tx && o.tz === tz) return true;
  return false;
}

/** Útěk dveřmi (14c7:0309): zarovnat se na osu dveří a 32 tiků jimi běžet. */
function doorRun(g: Guard, d: { x: number; z: number; alongX: boolean }) {
  const cx = d.x * 64 + 32, cz = d.z * 64 + 32;
  g.timer = 0x20;
  g.vx = 0; g.vz = 0;
  if (d.alongX) { g.vz = sign(cz - g.wz) * 8; g.wx = cx; } // průchod ve směru z
  else { g.vx = sign(cx - g.wx) * 8; g.wz = cz; }
  octFromVel(g);
  g.state = ST.DOOR_RUN;
}

function octFromVel(g: Guard) {
  if (!g.vx && !g.vz) return;
  const sx = sign(g.vx), sz = sign(g.vz);
  for (let k = 0; k < 8; k++) if (OCT_DX[k] === sx && OCT_DZ[k] === sz) { g.oct = k; return; }
}

/** Pohyb s kolizními sondami ±16 jednotek (14c7:0422). */
function move(G: Game, g: Guard) {
  // houpání netopýrů a ducha (183d:19e4, voláno na začátku 14c7:0422): ±1 jednotka za tik mezi 10 a 35
  if (g.n === 1 || g.n === 13 || g.n === 19) {
    if (!g.bob) g.bob = 1;
    g.elev += g.bob;
    if (g.elev <= 10) { g.elev = 10; g.bob = -g.bob; }
    if (g.elev >= 35) { g.elev = 35; g.bob = -g.bob; }
  }
  const nx = g.wx + g.vx + sign(g.vx) * 16, nz = g.wz + g.vz + sign(g.vz) * 16;
  const bx = g.vx !== 0 && (blocked(G, g, nx, g.wz - 16) || blocked(G, g, nx, g.wz + 16));
  const bz = g.vz !== 0 && (blocked(G, g, g.wx - 16, nz) || blocked(G, g, g.wx + 16, nz));
  const mx = bx ? 0 : g.vx, mz = bz ? 0 : g.vz;
  if (g.state !== ST.PATROL || (!bx && !bz)) { g.wx += mx; g.wz += mz; }
  if (g.state === ST.MOVE && bx && bz) { if (rnd() & 1) g.vx = -g.vx; else g.vz = -g.vz; }
  if (mx || mz) { g.frame++; if (g.frame >= g.rangeStart + g.rangeCount) g.frame = g.rangeStart; }
  octFromVel(g);
  const z = G.level.zoneAt(g.tx, g.tz);
  if (z >= 0) g.zone = z;
}

function setVelFromOct(g: Guard) {
  const sh = g.strategy === 2 ? 16 : 8;
  g.vx = OCT_DX[g.oct] * sh; g.vz = OCT_DZ[g.oct] * sh;
}

/** Značky TURN (A) a RETREAT (B) na středu dlaždice (14c7:0b4c). */
function patrolMarkers(G: Game, g: Guard) {
  if ((g.wx & 63) !== 32 || (g.wz & 63) !== 32) return;
  const L = G.level, t = L.tiles[idx(g.tx, g.tz)], cls = L.classOf(t);
  if (cls === 'A') { g.oct = (t - L.firstOfClass('A')) & 7; setVelFromOct(g); return; }
  if (cls !== 'B') return;
  if (g.vx || g.vz) { g.vx = 0; g.vz = 0; g.state = ST.ATTACK; g.oct = (g.oct + 4) & 7; return; }
  const c = t - L.firstOfClass('B');
  if (c === 8) { g.state = ST.ATTACK; return; }
  g.oct = c & 7; setVelFromOct(g);
}

/** Rozhodnutí o pohybu: pronásledování / útěk / bloudění (14c7:0938). */
function decide(G: Game, g: Guard) {
  if (g.strategy === 2) {
    g.timer = (rnd() % 8) + 8;
  } else if (g.strategy === 1 && g.hp < 0x7f) {
    const d = nearestDoor(G, g);
    if (d) {
      const ex = d.x * 64 + 32 - g.wx + 0x20, ez = d.z * 64 + 32 - g.wz + 0x20;
      g.vx = ex < 0 ? -8 : ex < 1 ? 0 : 8;
      g.vz = ez < 0 ? -8 : ez < 1 ? 0 : 8;
    }
    g.timer = 0x10;
  } else {
    const dx = Math.trunc((pwx(G) - g.wx) / 32), dz = Math.trunc((pwz(G) - g.wz) / 32);
    const r = rnd() & (g.seen ? 7 : 3);
    if (r === 0) { if (dx === 0) g.vx = 8; if (dz === 0) g.vz = 8; }
    else if (r === 1) { if (dx === 0) g.vx = -8; if (dz === 0) g.vz = -8; }
    else { g.vx = sign(dx) * 8; g.vz = sign(dz) * 8; }
    if (g.melee) g.timer = 8;
    else if (!g.seen) g.timer = 0x18;
    else {
      g.timer = (rnd() % 8) + 8;
      if (G.difficulty === 2) g.timer >>= 1; else if (G.difficulty === 0) g.timer <<= 1;
    }
  }
  g.state = ST.MOVE;
  octFromVel(g);
  dirFrames(G, g, true);
  move(G, g);
}

function nearestDoor(G: Game, g: Guard) {
  let best: { x: number; z: number } | null = null, bd = 0x7fff;
  for (const d of G.level.doors.values()) {
    const dist = Math.abs(d.x - g.tx) + Math.abs(d.z - g.tz);
    if (dist < bd && G.level.los(g.x, g.z, d.x + 0.5, d.z + 0.5)) { bd = dist; best = d; }
  }
  return best;
}

// ---------------------------------------------------------------------- útok na hráče
/** Zvuk útoku podle třídy (183d:1866); vrací SND slot (událost + 32) nebo -1. */
function attackSound(n: number): number {
  let ev = 0;
  if (n === 2 || n === 3) ev = 0x41;
  else if (n === 4 || n === 19) ev = 0x4e;
  else if (n === 5 || n === 6 || n === 7 || n === 17) ev = 0x20;
  else if (n === 8 || n === 9 || n === 15) ev = 0x17 + (rnd() % 3);
  else if (n === 11) ev = 0x3e;
  else if (n === 12) ev = 0x40;
  else if (n === 16) ev = 0x1f;
  else if (n === 18) ev = 0x1d;
  else if (n >= 20 && n <= 24) ev = 0x4b + (rnd() % 4);
  return ev ? ev + 32 : -1;
}

/** Poškození hráče podle třídy (183d:0408). */
function playerDamage(G: Game, g: Guard): number {
  const dx = g.tx - Math.floor(G.player.x), dz = g.tz - Math.floor(G.player.z);
  const dist = Math.floor(Math.sqrt(dx * dx + dz * dz));
  let d = dist < 1 ? 100 : Math.floor(100 / dist);
  switch (g.n) {
    case 1: d = rnd() & 7; break;
    case 2: case 3: d = rnd() & 15; break;
    case 4: d >>= 2; break;
    case 5: case 22: case 23: break;
    case 10: case 11: case 12: case 13: d = rnd() & 31; break;
    case 15: d = G.episode === 3 || G.drhFury ? 100 : 33; break; // DS:430A v E1L10
    case 18: d = 100; break;
    default: d >>= 1;
  }
  if (G.difficulty === 2) d *= 2; else if (G.difficulty === 0) d >>= 1;
  return d;
}

function fire(G: Game, g: Guard) {
  const snd = attackSound(g.n);
  if (snd >= 0) G.audio.play(snd, G.volumeAt(g.x, g.z));
  G.hurtPlayer(playerDamage(G, g));
}

// ---------------------------------------------------------------------- jeden tik monstra (14c7:0d80)
export function tickGuard(G: Game, g: Guard) {
  g.px = g.wx; g.pz = g.wz;
  const s = g.seq;
  switch (g.state) {
    case ST.ANIM:
      g.frame++;
      if (g.frame >= g.rangeStart + g.rangeCount) g.frame = g.rangeStart;
      g.timer--;
      if (g.timer < 1) g.state = g.next;
      break;
    case ST.DELAY: {
      const t = g.timer--;
      if (t <= 0) g.state = ST.ALERT;
      break;
    }
    case ST.ALERT:
      G.guardAlertSound(g);
      anim(g, s.alert, ST.ATTACK);
      break;
    case ST.ATTACK:
      if (canAttack(G, g)) anim(g, s.windup, ST.FIRE);
      else decide(G, g);
      break;
    case ST.FIRE:
      if (canAttack(G, g)) fire(G, g);
      if (G.dead) return;
      anim(g, s.strike, ST.DECIDE); // rozsah C (+56)
      break;
    case ST.DECIDE:
      decide(G, g);
      break;
    case ST.MOVE:
      dirFrames(G, g, false);
      move(G, g);
      if (--g.timer === 0) g.state = ST.ATTACK;
      break;
    case ST.IDLE:
      dirFrames(G, g, false);
      if (G.cheats.omnificent) break;
      if (sight(G, g, true)) {
        if (g.strategy === 3) startEmerge(g);
        else g.state = ST.ALERT;
      }
      break;
    case ST.PATROL:
      patrolMarkers(G, g);
      if (g.state !== ST.PATROL) break;
      move(G, g);
      dirFrames(G, g, false);
      if (g.next === ST.ALERT && !G.cheats.omnificent && sight(G, g, true)) g.state = ST.ALERT;
      break;
    case ST.CANNON_OFF:
      dirFrames(G, g, false);
      if (G.power) { g.timer = 0; g.state = ST.CANNON_ON; }
      break;
    case ST.CANNON_ON: {
      dirFrames(G, g, false);
      if (!G.power) { g.state = ST.CANNON_OFF; break; }
      const t = g.timer--;
      if (t === 0) {
        if (g.zone === G.playerZone()) { const snd = attackSound(g.n); if (snd >= 0) G.audio.play(snd, G.volumeAt(g.x, g.z)); }
        g.state = ST.CANNON_FIRE;
        dirFrames(G, g, true);
        g.timer = g.rangeCount;
        g.state = ST.ANIM; g.next = ST.CANNON_FIRE;
      }
      break;
    }
    case ST.CANNON_FIRE: {
      dirFrames(G, g, false);
      const t = g.timer--;
      if (t !== 0) break;
      if (canAttack(G, g)) G.hurtPlayer(playerDamage(G, g));
      g.timer = 8; g.state = ST.CANNON_ON;
      dirFrames(G, g, true);
      break;
    }
    case ST.DOOR_RUN:
      dirFrames(G, g, false);
      move(G, g);
      if (--g.timer === 0) {
        g.oct = octToPlayer(G, g); g.vx = 0; g.vz = 0; g.strategy = 0; g.state = ST.IDLE;
        dirFrames(G, g, true);
      }
      break;
    case ST.DYING:
      g.elev = Math.max(0, g.elev - 5); // padá k zemi (14c7:121a)
      if (g.frame < g.rangeStart + g.rangeCount - 1) g.frame++;
      else if (g.elev === 0) G.guardDied(g);
      break;
    case ST.EMERGE:
      tickEmerge(G, g);
      break;
    case ST.DANCE:
      if (g.timer < 1) { G.endDance(); break; }
      g.timer--;
      if (g.timer < 0x60) move(G, g);
      break;
    case ST.PAIN:
      if (g.frame < g.rangeStart + g.rangeCount - 1) g.frame++;
      else { g.state = g.next; g.view = -1; dirFrames(G, g, true); } // zpět na snímky pohybu
      break;
  }
}

/** Chrlič ve zdi zahlédl hráče (14c7:0c30). */
function startEmerge(g: Guard) {
  g.timer = (rnd() % 0x50) + 8;
  g.state = ST.EMERGE;
  g.vx = EMERGE_DX[g.oct]; g.vz = EMERGE_DZ[g.oct];
}
/** Vystupování ze zdi (14c7:0c6e): v tiku 8 zmizí zeď, pak 8 tiků posun o 8 jednotek. */
function tickEmerge(G: Game, g: Guard) {
  const t = g.timer--;
  if (t === 0) { g.strategy = 0; g.state = ST.ALERT; return; }
  if (g.timer === 8) G.openGuardWall(g);
  else if (g.timer < 8) { g.wx += g.vx; g.wz += g.vz; }
}

/** Výstřel hráče: první výstřel v zóně vzbudí čekající a hlídkující monstra této zóny (14c7:08a0). */
export function hearShot(G: Game, zone: number, heard: Set<number>) {
  if (zone < 0 || heard.has(zone)) return;
  heard.add(zone);
  for (const g of G.guards) {
    if (g.strategy !== 0 || g.zone !== zone) continue;
    if (g.state === ST.IDLE || g.state === ST.PATROL) { g.timer = rnd() % 8; g.state = ST.DELAY; }
  }
}

/** Zásah, který monstrum nezabil (14c7:1304, rozskok 14c7:1442). */
export function painGuard(G: Game, g: Guard) {
  if (g.state === ST.IDLE) G.guardAlertSound(g);
  if (g.strategy === 4 || !g.seq || !g.alive) return;
  const r = g.seq.hurt;
  if (g.strategy === 2) { if (r.count) anim(g, r, ST.PATROL); return; } // bloudící: zásah, pak dál hlídkuje
  switch (g.state) {
    case ST.ATTACK: case ST.FIRE: case 0x0b:
      return;                                  // útočící monstrum zásah ignoruje
    case ST.IDLE: case ST.PATROL: case ST.PAIN:
      g.seen = sight(G, g, false);             // nic netušící monstrum: zásah a hned pronásledování
      if (r.count) anim(g, r, ST.DECIDE); else g.state = ST.DECIDE;
      return;
    default:
      if (!r.count) return;                    // ostatní stavy: přerušit a pak pokračovat
      setRange(g, r);
      if (g.state !== ST.ANIM) g.next = g.state;
      g.state = ST.PAIN;
  }
}

/** Smrtelný zásah – animace smrti (rozsah E, +76). */
export function startDeath(g: Guard) {
  const r = g.seq.death.count ? g.seq.death : g.seq.stand[4];
  setRange(g, r);
  g.state = ST.DYING;
}

/** Rádio v E1L9 (183d:0fa6): monstra na dlaždicích ACTIONSPOT (F) tančí 112 tiků. */
export function startDance(G: Game, dancersObj: number) {
  const L = G.level;
  const first = G.ep.img.slotFirst[256 + dancersObj], seq = G.ep.img.seq[256 + dancersObj];
  if (first < 0) return 0;
  let n = 0;
  for (const g of G.guards) {
    if (!g.alive || L.tileClass(g.tx, g.tz) !== 'F') continue;
    g.danceSaved = { first: g.first, seq: g.seq, strategy: g.strategy };
    g.first = first; g.seq = seq;
    // Frankenstein: stání[0], kostlivec: chůze2[0], Mrs. H: chůze[0] (podle třídy originálu)
    setRange(g, g.n === 2 ? seq.stand[0] : g.n === 4 ? seq.walk2[0] : seq.walk[0]);
    g.state = ST.DANCE; g.timer = 0x70; g.vx = 3; g.vz = 0;
    n++;
  }
  return n;
}
export function endDance(G: Game) {
  for (const g of G.guards) {
    if (g.state !== ST.DANCE || !g.danceSaved) continue;
    g.first = g.danceSaved.first; g.seq = g.danceSaved.seq; g.strategy = g.danceSaved.strategy;
    g.danceSaved = null;
    g.state = ST.MOVE; g.timer = 1;
    setRange(g, g.seq.walk2[g.oct & 7]);
  }
}

/** Index obrázku pro vykreslení. */
export const guardPicture = (g: Guard) => g.first + g.frame;
