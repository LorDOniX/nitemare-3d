// HUD postavený z originálních obrazovek UIF.DAT a ikon „All the uif objects“ (objekt 0xFF v IMG).
import type { GameData } from '../data/gamedata';
import type { Picture } from '../data/formats';
import { pictureCanvas, toRGBA } from '../engine/textures';
import type { Game } from '../game/game';
import { AMMO_POOL, KEY_COLORS } from '../game/defs';
import { SIZE, idx } from '../game/level';

export const VIEW = { x: 8, y: 4, w: 304, h: 152 };
export const BAR_Y = 156;
const S = 3; // vnitřní rozlišení HUD = 3× 320×200 kvůli čitelnému textu
const HUD_BLUE = '#a6cdfd', HUD_EDGE = '#0d365f', HUD_BLUE2 = '#93ace9', HUD_EDGE2 = '#232c7c';

export class Hud {
  readonly canvas = document.createElement('canvas');
  readonly ctx: CanvasRenderingContext2D;
  private frame: HTMLCanvasElement;
  private screens = new Map<number, HTMLCanvasElement>();
  private icons: HTMLCanvasElement[] = [];
  private pentas: HTMLCanvasElement[] = [];
  private muzzle: HTMLCanvasElement[] = [];
  wide = false;

  constructor(private gd: GameData) {
    this.canvas.width = 320 * S; this.canvas.height = 200 * S;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.imageSmoothingEnabled = false;
    // rám s průhledným výřezem pro 3D pohled
    const ui5 = gd.ui.get(5)!;
    const rgba = toRGBA(ui5, gd.pal32);
    // černou plochu výřezu najdeme vyplněním od středu, aby černé pixely ozdob zůstaly
    const stack = [(VIEW.y + VIEW.h / 2) * ui5.w + 160];
    const done = new Uint8Array(ui5.w * ui5.h);
    while (stack.length) {
      const i = stack.pop()!;
      if (done[i] || ui5.px[i] !== 0) continue;
      done[i] = 1; rgba[i * 4 + 3] = 0;
      const x = i % ui5.w, y = (i / ui5.w) | 0;
      if (x > VIEW.x) stack.push(i - 1);
      if (x < VIEW.x + VIEW.w - 1) stack.push(i + 1);
      if (y > VIEW.y) stack.push(i - ui5.w);
      if (y < VIEW.y + VIEW.h - 1) stack.push(i + ui5.w);
    }
    this.frame = document.createElement('canvas');
    this.frame.width = 320; this.frame.height = 200;
    this.frame.getContext('2d')!.putImageData(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, 320, 200), 0, 0);
    const ep = gd.episodes.find((e) => e)!;
    const objFrames = (id: number): Picture[] => {
      const first = ep.img.slotFirst[256 + id];
      if (first < 0) return [];
      return ep.img.pictures.slice(first, first + Math.max(1, ep.img.seq[256 + id].frames));
    };
    this.icons = objFrames(0xff).map((p) => pictureCanvas(p, gd.pal32));
    this.pentas = [0x1f, 0x20, 0x21, 0x22].map((id) => pictureCanvas(objFrames(id)[0], gd.pal32));
    this.muzzle = [...objFrames(0xfb), ...objFrames(0xfd)].map((p) => pictureCanvas(p, gd.pal32));
  }

  screen(i: number): HTMLCanvasElement {
    let c = this.screens.get(i);
    if (!c) {
      const p = this.gd.ui.get(i)!;
      c = document.createElement('canvas'); c.width = p.w; c.height = p.h;
      c.getContext('2d')!.putImageData(new ImageData(toRGBA(p, this.gd.pal32) as Uint8ClampedArray<ArrayBuffer>, p.w, p.h), 0, 0);
      this.screens.set(i, c);
    }
    return c;
  }

  clear() { this.ctx.setTransform(1, 0, 0, 1, 0, 0); this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height); this.ctx.setTransform(S, 0, 0, S, 0, 0); }

  text(str: string, x: number, y: number, o: { size?: number; color?: string; align?: CanvasTextAlign; shadow?: boolean; bold?: boolean } = {}) {
    const c = this.ctx;
    c.font = `${o.bold === false ? '' : 'bold '}${o.size ?? 7}px "Courier New", monospace`;
    c.textAlign = o.align ?? 'left';
    c.textBaseline = 'middle';
    if (o.shadow !== false) { c.fillStyle = '#000'; c.fillText(str, x + 0.6, y + 0.6); }
    c.fillStyle = o.color ?? '#f0c040';
    c.fillText(str, x, y);
  }
  private icon(i: number, cx: number, cy: number, scale = 1) {
    const c = this.icons[i];
    if (c) this.ctx.drawImage(c, Math.round(cx - (c.width * scale) / 2), Math.round(cy - (c.height * scale) / 2), c.width * scale, c.height * scale);
  }

  // ------------------------------------------------------------------ herní HUD
  draw(g: Game) {
    this.clear();
    const c = this.ctx;
    const vy = this.wide ? 0 : VIEW.y, vh = this.wide ? BAR_Y : VIEW.h, vx = this.wide ? 0 : VIEW.x, vw = this.wide ? 320 : VIEW.w;
    // záblesky
    if (g.flashHurt > 0) { c.fillStyle = `rgba(200,0,0,${g.flashHurt})`; c.fillRect(vx, vy, vw, vh); }
    if (g.flashPick > 0) { c.fillStyle = `rgba(255,220,120,${g.flashPick})`; c.fillRect(vx, vy, vw, vh); }
    if (g.dead) { c.fillStyle = 'rgba(120,0,0,0.45)'; c.fillRect(vx, vy, vw, vh); }
    // zbraň v ruce
    const w = g.inv.weapon;
    if (w >= 0 && !g.dead && !g.showMap) {
      const hand = this.icons[24 + w];
      const bob = g.player.moving ? Math.abs(Math.sin(g.player.bob * 6)) * 4 : 0;
      const hx = 160 - hand.width / 2 + (g.player.moving ? Math.sin(g.player.bob * 3) * 3 : 0);
      const hy = vy + vh - hand.height + 6 + bob - (g.flashFire > 0 ? 4 : 0);
      if (g.flashFire > 0) {
        const m = this.muzzle[w === 1 ? 2 : 0];
        if (m) c.drawImage(m, 160 - m.width / 2, hy - m.height + 8);
      }
      c.drawImage(hand, Math.round(hx), Math.round(hy));
    }
    if (g.showMap) this.automap(g, vx, vy, vw, vh);
    // zprávy
    g.messages.forEach((m, k) => this.text(m.text, 160, vy + (this.wide ? 8 : 26) + k * 9, { align: 'center', size: 7 }));
    if (g.prompt) this.prompt(g, vx, vy, vw, vh);
    if (g.banner) this.text(g.banner, 160, vy + vh - 8, { align: 'center', size: 8, color: '#ffffff' });
    // rám
    if (this.wide) c.drawImage(this.frame, 0, BAR_Y, 320, 44, 0, BAR_Y, 320, 44);
    else c.drawImage(this.frame, 0, 0);
    this.statusBar(g);
  }

  /** Číslice HUD: světle modrá výplň s tmavě modrým obrysem (barvy změřené z videa originálu). */
  private lcd(str: string, x: number, y: number, size: number, align: CanvasTextAlign, color = HUD_BLUE, edge = HUD_EDGE) {
    const c = this.ctx;
    c.font = `bold ${size}px "Courier New", monospace`;
    c.textAlign = align; c.textBaseline = 'middle';
    c.lineWidth = 1.2; c.strokeStyle = edge; c.lineJoin = 'round';
    c.strokeText(str, x, y);
    c.fillStyle = color; c.fillText(str, x, y);
  }

  private statusBar(g: Game) {
    const inv = g.inv;
    // obličej podle zdraví (RE: snímek = 13 + (zdraví + 9) / 10)
    const face = 13 + Math.floor((Math.min(100, inv.health) + 9) / 10);
    this.icon(face, 23.5, 178.5);
    // čísla jako v originálu (video DOSBoxu): světle modrá s tmavým okrajem, zarovnaná vpravo
    this.lcd(`${inv.health}%`, 4, 195, 5.5, 'left', inv.health > 25 ? HUD_BLUE : '#ff6060', HUD_EDGE2);
    this.lcd(`${g.episode}:${g.levelNum}`, 82, 173.5, 9, 'right');
    this.lcd(String(inv.score), 82, 192.5, 7, 'right');
    // munice: stříbro, plazma, kouzla
    const rows: [number, number][] = [[2, 166.5], [0, 179.5], [1, 192.5]];
    for (const [pool, y] of rows) {
      const active = inv.weapon >= 0 && AMMO_POOL[inv.weapon] === pool;
      this.lcd(String(inv.ammo[pool]), 131, y, 9, 'right', active ? '#d8ecff' : HUD_BLUE);
    }
    if (inv.weapon >= 0) this.icon(inv.weapon, 148.5, 173.5);
    this.lcd(`${Math.floor(g.player.x)},${Math.floor(g.player.z)}`, 148.5, 194.5, 6, 'center', HUD_BLUE2, HUD_EDGE2);
    // klíče
    const keySlots: [number, number][] = [[176, 169], [197, 169], [176, 189], [197, 189]];
    KEY_COLORS.forEach((k, j) => { if (g.keys.has(k)) this.icon(4 + j, keySlots[j][0], keySlots[j][1]); });
    if (g.cards.has('red')) this.icon(8, 219.5, 169);
    if (g.cards.has('yellow')) this.icon(9, 241.5, 169);
    // energie oka a koule
    const bar = (x: number, v: number, col: string) => { this.ctx.fillStyle = '#111'; this.ctx.fillRect(x, 181, 18, 6); this.ctx.fillStyle = col; this.ctx.fillRect(x, 181, (18 * Math.min(100, v)) / 100, 6); };
    bar(211, inv.eye, g.showMap ? '#60a0ff' : '#3060c0');
    bar(233, inv.ball, g.showRadar ? '#e0e0e0' : '#909090');
    // pentagramy v pravém poli
    KEY_COLORS.forEach((k, j) => {
      if (!g.pentagrams.has(k)) return;
      const p = this.pentas[j];
      this.ctx.drawImage(p, 260 + j * 14.5, 167, p.width * 0.7, p.height * 0.7);
    });
    if (g.jammed) this.text('ZASEKLÁ', 286, 190, { align: 'center', size: 6, color: '#ff6040' });
  }

  private automap(g: Game, vx: number, vy: number, vw: number, vh: number) {
    const c = this.ctx, L = g.level;
    const sc = Math.min(vw, vh) / SIZE;
    const ox = vx + (vw - SIZE * sc) / 2, oy = vy + (vh - SIZE * sc) / 2;
    c.fillStyle = 'rgba(0,0,0,0.85)'; c.fillRect(vx, vy, vw, vh);
    for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) {
      const i = idx(x, z);
      if (!L.seen[i] && !g.cheats.omniscient) continue;
      const t = L.tiles[i];
      if (L.doors.has(i)) c.fillStyle = '#c08030';
      else if (L.isWallTile(t) && !L.opened.has(i)) c.fillStyle = '#7080a0';
      else continue;
      c.fillRect(ox + x * sc, oy + z * sc, sc, sc);
    }
    if (g.showRadar) {
      c.fillStyle = '#ff3030';
      for (const m of g.guards) if (m.hostile) c.fillRect(ox + m.x * sc - 0.8, oy + m.z * sc - 0.8, 1.6, 1.6);
    }
    const px = ox + g.player.x * sc, pz = oy + g.player.z * sc;
    c.fillStyle = Math.floor(g.time * 4) % 2 ? '#ffffff' : '#ffff80';
    c.fillRect(px - 1, pz - 1, 2, 2);
    c.strokeStyle = '#ffff00'; c.lineWidth = 0.6;
    c.beginPath(); c.moveTo(px, pz); c.lineTo(px + Math.cos(g.player.a) * 4, pz + Math.sin(g.player.a) * 4); c.stroke();
  }

  private prompt(g: Game, vx: number, vy: number, vw: number, vh: number) {
    const p = g.prompt!;
    const c = this.ctx;
    const bw = 170, bh = p.kind === 'safe' ? 46 : 22 + p.options.length * 10;
    const bx = vx + (vw - bw) / 2, by = vy + (vh - bh) / 2;
    c.fillStyle = 'rgba(20,10,10,0.92)'; c.fillRect(bx, by, bw, bh);
    c.strokeStyle = '#c09040'; c.lineWidth = 1; c.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    if (p.kind === 'safe') {
      this.text('TREZOR – zadej kombinaci', bx + bw / 2, by + 10, { align: 'center' });
      this.text((p.entered + '_').padEnd(8, ' '), bx + bw / 2, by + 24, { align: 'center', size: 10, color: '#ffffff' });
      this.text('číslice, Enter, Esc', bx + bw / 2, by + 38, { align: 'center', size: 5.5, color: '#a09080' });
    } else {
      this.text(p.kind === 'control' ? 'OVLÁDACÍ PANEL' : p.title, bx + bw / 2, by + 9, { align: 'center' });
      p.options.forEach((o, k) => this.text(`${k === p.sel ? '▶' : ' '} ${k + 1}  ${o.label}`, bx + 14, by + 20 + k * 10, { size: 7, color: k === p.sel ? '#ffe070' : '#ffffff' }));
    }
  }

  // ------------------------------------------------------------------ menu a obrazovky
  menu(bg: number, title: string | null, items: string[], sel: number, footer?: string) {
    this.clear();
    this.ctx.drawImage(this.screen(bg), 0, 0);
    if (title) this.text(title, 160, 34, { align: 'center', size: 9 });
    const y0 = 62 + Math.max(0, 6 - items.length) * 6;
    // položky jako v originálu (video DOSBoxu): tmavě zelené se světlým obrysem, vybraná žlutá, bez šipky
    const c = this.ctx;
    c.font = 'bold 8.5px "Arial Black", "Arial", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    items.forEach((it, k) => {
      const on = k === sel, y = y0 + k * 14;
      c.lineWidth = 1.6; c.strokeStyle = on ? '#4a4a08' : '#b8d07c'; c.strokeText(it, 160, y);
      c.fillStyle = on ? '#f4f048' : '#2e6c1c'; c.fillText(it, 160, y);
    });
    if (footer) this.text(footer, 160, 186, { align: 'center', size: 5.5, color: '#3a2a10', shadow: false });
  }

  title(blink: boolean) {
    this.clear();
    this.ctx.drawImage(this.screen(3), 0, 0);
    if (blink) this.text('Stiskni libovolnou klávesu', 160, 112, { align: 'center', size: 8, color: '#ffffff' });
  }

  levelComplete(g: Game, totalScore: number) {
    this.clear();
    this.ctx.drawImage(this.screen(14), 0, 0);
    const r = g.result!;
    const vals = [`E${g.episode}L${g.levelNum}`, String(r.enemiesLeft), String(r.panelsLeft), String(r.bonus), String(totalScore)];
    vals.forEach((v, k) => this.text(v, 238.5, 63.5 + k * 20, { align: 'center', size: 7, color: '#ffffff' }));
  }

  picture(cv: HTMLCanvasElement) { this.clear(); this.ctx.drawImage(cv, 0, 0, 320, 200); }
}
