// Stav levelu: mapa, stěny (statická geometrie), dveře, tajné panely, výbušné zdi, viditelnost a hledání cest.
import * as THREE from 'three';
import type { DefRow, Picture } from '../data/formats';
import type { EpisodeData, GameData } from '../data/gamedata';
import { pictureTexture } from '../engine/textures';
import { CEIL_COLOR_INDEX, FLOOR_COLOR_INDEX, KEY_COLORS, KeyColor } from './defs';
// světla: setDark() přepne stěny na ztmavenou paletu (1201:057e) a podlahu se stropem na černou
import { paletteColor } from '../engine/textures';

export const SIZE = 64;
export const idx = (x: number, z: number) => z * SIZE + x;

export interface Door {
  i: number; x: number; z: number; def: DefRow;
  alongX: boolean;          // rovina dveří leží podél osy X (průchod sever–jih)
  open: number;             // 0 zavřeno … 1 otevřeno
  dir: 0 | 1 | -1;          // směr pohybu
  holdTimer: number;
  lock: KeyColor | null;
  card: KeyColor | null;    // dveře transportní komory: 1 = červená, 2 = žlutá ID karta
  remote: string | null;    // "#1" / "#2" – dálkově ovládané
  mesh: THREE.Mesh;
  /** směr ujetí po ose dveří: dvojice dveří (1000:0212, příznak 0x20) se rozevírá od středu */
  sign: 1 | -1;
  /** závěs (třídy 0x3F/0x40): neujíždí do zdi, ale shrne se ke své straně */
  curtain: boolean;
}
export interface Slider {
  i: number; x: number; z: number; t: number;
  kind: 'panel' | 'explode' | 'core' | 'oneshot';
  mesh: THREE.Mesh;
  progress: number;         // 0..1 animace otevření
  opening: boolean;
  slideX: number; slideZ: number;
  hp: number;
}

/**
 * Textury stěn sdílené napříč levely jedné epizody.
 * Obrázek 128 px široký je motiv přes dvě sousední pole (krb, knihovna, obraz): `light` = levá polovina,
 * `dark` = pravá polovina. Názvy zůstaly z doby, kdy remake půlky považoval za světlou a tmavou variantu.
 */
export class WallTextures {
  private cache = new Map<number, { light: THREE.DataTexture[]; dark: THREE.DataTexture[]; period: number }>();
  constructor(private ep: EpisodeData, private pal32: Uint32Array) {}
  pictures(slot: number): Picture[] {
    const first = this.ep.img.slotFirst[slot];
    if (first < 0) return [];
    const n = Math.max(1, this.ep.img.seq[slot]?.frames ?? 1);
    return this.ep.img.pictures.slice(first, first + n);
  }
  get(t: number) {
    let e = this.cache.get(t);
    if (!e) {
      const pics = this.pictures(t);
      const light: THREE.DataTexture[] = [], dark: THREE.DataTexture[] = [];
      for (const p of pics) {
        if (p.w >= 128) {
          light.push(pictureTexture(p, this.pal32, { x0: 0, w: 64, transparent: 31 }));
          dark.push(pictureTexture(p, this.pal32, { x0: 64, w: 64, transparent: 31 }));
        } else {
          const tex = pictureTexture(p, this.pal32, { transparent: 31 });
          light.push(tex); dark.push(tex);
        }
      }
      e = { light, dark, period: this.ep.img.seq[t]?.period ?? 0 };
      this.cache.set(t, e);
    }
    return e;
  }
}

export class Level {
  readonly tiles: Uint8Array;
  readonly objects: Uint8Array;
  readonly group = new THREE.Group();
  readonly doors = new Map<number, Door>();
  readonly sliders = new Map<number, Slider>();
  readonly opened = new Set<number>();          // průchozí: otevřené panely, vybuchlé zdi
  readonly blockers = new Int16Array(SIZE * SIZE); // pevné objekty (rekvizity)
  readonly seen = new Uint8Array(SIZE * SIZE);  // automapa
  panelsTotal = 0;
  panelsFound = 0;
  private animated: { mats: THREE.MeshBasicMaterial[]; frames: THREE.DataTexture[][]; period: number; once?: boolean; start?: number; t?: number; dark?: boolean; shade?: boolean }[] = [];
  private wallMats: { mat: THREE.MeshBasicMaterial; t: number; dark: boolean; shade?: boolean }[] = [];
  private planes: THREE.Mesh[] = [];
  private isDark = false;
  private jambT = 0;
  private flow = new Int16Array(SIZE * SIZE);
  private flowOrigin = -1;

  /** textury ztmavené tabulkou D20C úrovně 2 pro jednu orientaci stěn (1201:057e) */
  shadeTex: WallTextures | null = null;
  constructor(readonly ep: EpisodeData, readonly num: number, readonly gd: GameData, readonly wallTex: WallTextures, shadeTex?: WallTextures) {
    this.shadeTex = shadeTex ?? null;
    const raw = ep.maps[num - 1];
    this.tiles = raw.tiles.slice();
    this.objects = raw.objects.slice();
    for (const [id, d] of ep.walls) if (d.type === 'JAMB' && d.image !== 'NULL' && ep.img.slotFirst[id] >= 0) { this.jambT = id; break; }
    this.build();
  }

  def(t: number) { return this.ep.walls.get(t); }
  objDef(o: number) { return this.ep.objects.get(o); }

  /** Pevná stěna z pohledu mapy (bez ohledu na otevřené panely). */
  isWallTile(t: number): boolean {
    if (!t) return false;
    const d = this.def(t);
    if (!d) return t < 0xb0 && this.ep.img.slotFirst[t] >= 0;
    return d.image !== 'NULL' && !d.type.startsWith('DOOR');
  }
  isDoorTile(t: number) { return !!this.def(t)?.type.startsWith('DOOR'); }

  /** Blokuje pohyb (stěny, zavřené dveře, neotevřené panely, pevné objekty). */
  solid(x: number, z: number, ignoreObjects = false): boolean {
    if (x < 0 || z < 0 || x >= SIZE || z >= SIZE) return true;
    const i = idx(x, z);
    const door = this.doors.get(i);
    if (door) return door.open < 0.85;
    if (this.isWallTile(this.tiles[i]) && !this.opened.has(i)) return true;
    return !ignoreObjects && this.blockers[i] > 0;
  }
  /** Blokuje pohled / střely. */
  opaque(x: number, z: number): boolean {
    if (x < 0 || z < 0 || x >= SIZE || z >= SIZE) return true;
    const i = idx(x, z);
    const door = this.doors.get(i);
    if (door) return door.open < 0.5;
    return this.isWallTile(this.tiles[i]) && !this.opened.has(i);
  }

  // ------------------------------------------------------------------ stavba scény
  private build() {
    const { tiles, objects } = this;
    const SECRET = [...this.ep.objects.values()].find((d) => d.type === 'SECRET')?.id ?? 0x62;
    // dynamické dlaždice
    for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) {
      const i = idx(x, z), t = tiles[i], d = this.def(t);
      if (!t) continue;
      if (d?.type.startsWith('DOOR')) this.makeDoor(i, x, z, d);
      else if (this.isWallTile(t)) {
        if (objects[i] === SECRET) { this.makeSlider(i, x, z, t, 'panel'); this.panelsTotal++; objects[i] = 0; }
        else if (d?.type.startsWith('WALL_EX')) this.makeSlider(i, x, z, t, 'explode');
        else if (d && /^Plasma core - main/i.test(d.name)) this.makeSlider(i, x, z, t, 'core');
        // chrlič ukrytý ve zdi (ONE_SHOT): zeď zmizí, když monstrum ožije
        else if (this.objDef(objects[i])?.type.startsWith('GUARD')) this.makeSlider(i, x, z, t, 'oneshot');
      }
    }
    // tajné panely a výbušné zdi: materiály až teď, kdy jsou známé všechny dveře a panely (polovina motivu)
    for (const sl of this.sliders.values()) sl.mesh.material = this.boxMaterials(sl.t, sl.x, sl.z);
    // statické stěny – plošky jen tam, kde sousedí s průchozím polem
    const groups = new Map<string, { pos: number[]; uv: number[]; t: number; dark: boolean; shade: boolean }>();
    const openForFaces = (x: number, z: number) => {
      if (x < 0 || z < 0 || x >= SIZE || z >= SIZE) return false;
      const i = idx(x, z);
      return !this.isWallTile(tiles[i]) || this.sliders.has(i);
    };
    const quad = (t: number, dark: boolean, shade: boolean, a: number[], b: number[]) => {
      const key = `${t}:${dark ? 1 : 0}:${shade ? 1 : 0}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { pos: [], uv: [], t, dark, shade }));
      // a = levý dolní, b = pravý dolní roh (z pohledu diváka)
      g.pos.push(a[0], 0, a[1], b[0], 0, b[1], b[0], 1, b[1], a[0], 0, a[1], b[0], 1, b[1], a[0], 1, a[1]);
      g.uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
    };
    for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) {
      const i = idx(x, z), t = tiles[i];
      if (!this.isWallTile(t) || this.sliders.has(i)) continue;
      // ostění jen u skutečných dveří, závěsy visí mezi obyčejnými stěnami (video originálu)
      const faceT = (nx: number, nz: number) => { const d = this.doors.get(idx(nx, nz)); const j = d && !d.curtain ? this.jambFor(d.def.id) : 0; return j || t; };
      const half = (lx: number, lz: number, fx: number, fz: number, ft: number) => this.motifHalf(x, z, t, lx, lz, fx, fz, ft);
      let ft: number;
      if (openForFaces(x, z - 1)) { ft = faceT(x, z - 1); quad(ft, half(1, 0, 0, -1, ft), true, [x + 1, z], [x, z]); }           // sever
      if (openForFaces(x, z + 1)) { ft = faceT(x, z + 1); quad(ft, half(-1, 0, 0, 1, ft), true, [x, z + 1], [x + 1, z + 1]); }     // jih
      if (openForFaces(x - 1, z)) { ft = faceT(x - 1, z); quad(ft, half(0, -1, -1, 0, ft), false, [x, z], [x, z + 1]); }          // západ
      if (openForFaces(x + 1, z)) { ft = faceT(x + 1, z); quad(ft, half(0, 1, 1, 0, ft), false, [x + 1, z + 1], [x + 1, z]); }     // východ
    }
    for (const g of groups.values()) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.uv, 2));
      const mat = this.wallMaterial(g.t, g.dark, g.shade);
      this.group.add(new THREE.Mesh(geo, mat));
    }
    // podlaha a strop
    const plane = (y: number, colorIndex: number, flip: boolean) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE), new THREE.MeshBasicMaterial({ color: paletteColor(this.gd.palette, colorIndex) }));
      m.rotation.x = flip ? Math.PI / 2 : -Math.PI / 2;
      m.position.set(SIZE / 2, y, SIZE / 2);
      this.group.add(m);
      this.planes.push(m);
    };
    plane(0, FLOOR_COLOR_INDEX, false);
    plane(1, CEIL_COLOR_INDEX, true);
  }

  private wallMaterial(t: number, dark: boolean, shade = false): THREE.MeshBasicMaterial {
    const tx = (shade && this.shadeTex ? this.shadeTex : this.wallTex).get(t);
    const frames = dark ? tx.dark : tx.light;
    const mat = new THREE.MeshBasicMaterial({ map: frames[0] ?? null, color: frames[0] ? 0xffffff : 0x808080, alphaTest: 0.5 });
    if (frames.length > 1 && tx.period > 0) this.animated.push({ mats: [mat], frames: [frames], period: tx.period, t, dark, shade });
    this.wallMats.push({ mat, t, dark, shade });
    return mat;
  }

  /** Zhasnutá světla (pojistková skříň): stěny ztmavené o krok 30, podlaha a strop černé (183d:2830). */
  setDark(on: boolean, darkTex: WallTextures) {
    if (on === this.isDark) return;
    this.isDark = on;
    const srcFor = (shade?: boolean) => (on ? darkTex : shade && this.shadeTex ? this.shadeTex : this.wallTex);
    for (const w of this.wallMats) {
      const e = srcFor(w.shade).get(w.t), f = w.dark ? e.dark : e.light;
      if (f[0]) w.mat.map = f[0];
    }
    for (const a of this.animated) if (a.t !== undefined) { const e = srcFor(a.shade).get(a.t); a.frames = [a.dark ? e.dark : e.light]; }
    const [floor, ceil] = this.planes;
    (floor.material as THREE.MeshBasicMaterial).color.copy(on ? new THREE.Color(0) : paletteColor(this.gd.palette, FLOOR_COLOR_INDEX));
    (ceil.material as THREE.MeshBasicMaterial).color.copy(on ? new THREE.Color(0) : paletteColor(this.gd.palette, CEIL_COLOR_INDEX));
  }

  /** Ploška stěny vedle pole (nx, nz): u dveří ostění, jinak dlaždice sama. */
  private faceTile(nx: number, nz: number, t: number) { const d = this.doors.get(idx(nx, nz)); const j = d && !d.curtain ? this.jambFor(d.def.id) : 0; return j || t; }
  private openAt(x: number, z: number) {
    if (x < 0 || z < 0 || x >= SIZE || z >= SIZE) return false;
    const i = idx(x, z);
    return !this.isWallTile(this.tiles[i]) || this.sliders.has(i);
  }
  /**
   * Polovina 128px motivu pro stěnu pole (x, z) viděnou od souseda (x+fx, z+fz): počet stejných polí (stěn i panelů)
   * se stejně otočenou viditelnou stěnou nalevo od diváka (krok lx, lz), modulo 2. Liché = pravá polovina.
   */
  motifHalf(x: number, z: number, t: number, lx: number, lz: number, fx: number, fz: number, ft = this.faceTile(x + fx, z + fz, t)): boolean {
    let n = 0, cx = x, cz = z;
    while (n < 64) {
      cx += lx; cz += lz;
      if (cx < 0 || cz < 0 || cx >= SIZE || cz >= SIZE) break;
      if (this.tiles[idx(cx, cz)] !== t || !this.openAt(cx + fx, cz + fz) || this.faceTile(cx + fx, cz + fz, t) !== ft) break;
      n++;
    }
    return (n & 1) === 1;
  }
  /** Krabice panelu: každá strana nese tu polovinu motivu, která na ni připadá, sever a jih ztmavené jako statické stěny. */
  private boxMaterials(t: number, x: number, z: number): THREE.MeshBasicMaterial[] {
    const cap = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const e = this.wallMaterial(t, this.motifHalf(x, z, t, 0, 1, 1, 0, t), false);   // +x (východ)
    const w = this.wallMaterial(t, this.motifHalf(x, z, t, 0, -1, -1, 0, t), false); // −x (západ)
    const s = this.wallMaterial(t, this.motifHalf(x, z, t, -1, 0, 0, 1, t), true);   // +z (jih)
    const n = this.wallMaterial(t, this.motifHalf(x, z, t, 1, 0, 0, -1, t), true);   // −z (sever)
    return [e, w, cap, cap, s, n];
  }

  /** Ostění k dveřím: nejbližší následující dlaždice typu JAMB v tabulce WALLS (např. 118/119 → 120, 121–128 → 129). */
  private jambCache = new Map<number, number>();
  jambFor(id: number): number {
    let j = this.jambCache.get(id);
    if (j === undefined) {
      j = this.jambT;
      for (let k = id + 1; k < Math.min(256, id + 12); k++) {
        const d = this.ep.walls.get(k);
        if (d?.type === 'JAMB' && d.image !== 'NULL' && this.ep.img.slotFirst[k] >= 0) { j = k; break; }
        if (d && !d.type.startsWith('DOOR') && d.type !== 'JAMB') break;
      }
      this.jambCache.set(id, j);
    }
    return j;
  }
  private makeDoor(i: number, x: number, z: number, def: DefRow) {
    const wallW = this.isWallTile(this.tiles[idx(x - 1, z)]), wallE = this.isWallTile(this.tiles[idx(x + 1, z)]);
    const alongX = wallW || wallE || def.type.startsWith('DOORH');
    // dvojice: soused ve směru osy je taky dveřmi. První pole (západ/sever) ujíždí k západu/severu, druhé k východu/jihu,
    // takže se dvojice otevírá od středu jako v originálu; každé pole nese jednu polovinu 128px obrázku
    const nb = (dx: number, dz: number) => this.isDoorTile(this.tiles[idx(x + dx, z + dz)]);
    const first = alongX ? nb(1, 0) : nb(0, 1), second = alongX ? nb(-1, 0) : nb(0, -1);
    const sign: 1 | -1 = first && !second ? -1 : 1;
    // levá polovina obrázku leží u = 0, tedy na západě (dveře podél X) nebo na jihu (otočené dveře)
    const rightHalf = alongX ? second && !first : first && !second;
    const curtain = /^DOOR[VH]C/.test(def.type);
    const tx = this.wallTex.get(def.id);
    const face = new THREE.MeshBasicMaterial({ map: (rightHalf ? tx.dark[0] : tx.light[0]) ?? tx.light[0] ?? null, alphaTest: 0.5, side: THREE.DoubleSide });
    this.wallMats.push({ mat: face, t: def.id, dark: rightHalf });
    const jamb = curtain ? 0 : this.jambFor(def.id);
    const side = curtain ? face : jamb ? new THREE.MeshBasicMaterial({ map: this.wallTex.get(jamb).dark[0] ?? null }) : new THREE.MeshBasicMaterial({ color: 0x333333 });
    if (jamb) this.wallMats.push({ mat: side, t: jamb, dark: true });
    const geo = new THREE.BoxGeometry(1, 1, 0.06);
    // zadní stěna desky: u ve stejném směru jako přední, takže zezadu je motiv zrcadlově převrácený jako u látky
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let k = 20; k < 24; k++) uv.setX(k, 1 - uv.getX(k));
    const mesh = new THREE.Mesh(geo, [side, side, side, side, face, face]);
    mesh.position.set(x + 0.5, 0.5, z + 0.5);
    if (!alongX) mesh.rotation.y = Math.PI / 2;
    this.group.add(mesh);
    const lockM = def.type.match(/^DOOR[VH]L/) ? def.name.match(/red|green|blue|yellow/i) : null;
    const remote = def.type.match(/^DOOR[VH]R/) ? (def.name.match(/#\d/)?.[0] ?? '#1') : null;
    const card = def.type.match(/^DOOR[VH]I/) ? (/door 2/i.test(def.name) ? 'yellow' : 'red') : null;
    this.doors.set(i, { i, x, z, def, alongX, open: 0, dir: 0, holdTimer: 0, lock: lockM ? (lockM[0].toLowerCase() as KeyColor) : null, card, remote, mesh, sign, curtain });
  }

  private makeSlider(i: number, x: number, z: number, t: number, kind: Slider['kind']) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)); // materiály doplní build() po rozmístění všech panelů
    mesh.position.set(x + 0.5, 0.5, z + 0.5);
    this.group.add(mesh);
    // panel ujíždí do sousední stěny ve směru, kde stěna je
    let sx = 0, sz = 0;
    if (this.isWallTile(this.tiles[idx(x + 1, z)])) sx = 1; else if (this.isWallTile(this.tiles[idx(x - 1, z)])) sx = -1;
    else if (this.isWallTile(this.tiles[idx(x, z + 1)])) sz = 1; else sz = -1;
    this.sliders.set(i, { i, x, z, t, kind, mesh, progress: 0, opening: false, slideX: sx, slideZ: sz, hp: kind === 'core' ? 20 : 1 });
  }

  // ------------------------------------------------------------------ dynamika
  update(dt: number, time: number, occupied: (i: number) => boolean) {
    for (const a of this.animated) {
      const k = Math.floor((time * 1000) / a.period) % a.frames[0].length;
      a.mats.forEach((m, j) => { if (m.map !== a.frames[j][k]) m.map = a.frames[j][k]; });
    }
    for (const d of this.doors.values()) {
      if (d.dir) {
        d.open = Math.min(1, Math.max(0, d.open + d.dir * dt * 1.6));
        if (d.open >= 1 && d.dir > 0) { d.dir = 0; d.holdTimer = 4; }
        if (d.open <= 0 && d.dir < 0) d.dir = 0;
      } else if (d.open >= 1 && !d.remote) {
        d.holdTimer -= dt;
        if (d.holdTimer <= 0) { const p = this.partner(d); if (occupied(d.i) || (p && occupied(p.i))) d.holdTimer = 1; else d.dir = -1; }
      }
      this.placeDoor(d);
    }
    for (const s of this.sliders.values()) {
      if (!s.opening) continue;
      s.progress = Math.min(1, s.progress + dt * (s.kind === 'panel' ? 0.9 : 3));
      this.placeSlider(s);
      if (s.progress >= 1) s.opening = false;
    }
  }
  /** Poloha a viditelnost panelu nebo výbušné zdi podle průběhu otevření (i po načtení uložené hry). */
  placeSlider(s: Slider) {
    if (s.kind === 'panel') s.mesh.position.set(s.x + 0.5 + s.slideX * s.progress * 0.98, 0.5, s.z + 0.5 + s.slideZ * s.progress * 0.98);
    else s.mesh.scale.setScalar(Math.max(0.001, 1 - s.progress));
    if (s.progress >= 0.5) this.opened.add(s.i);
    s.mesh.visible = s.progress < 1;
  }

  /** Spustí jednorázovou animaci stěny (tabule, pojistková skříň). */
  playWallAnimation(t: number) {
    const tx = this.wallTex.get(t);
    if (tx.light.length < 2) return;
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || Array.isArray(m.material)) return;
      const mat = m.material as THREE.MeshBasicMaterial;
      if (tx.light.includes(mat.map as THREE.DataTexture)) {
        let k = 0;
        const step = () => { k++; if (k < tx.light.length) { mat.map = tx.light[k]; setTimeout(step, 180); } };
        step();
      }
    });
  }

  /** Poloha dveří podle otevření: dveře ujíždí do zdi, závěs se shrne na pětinu šířky ke své straně. */
  placeDoor(d: Door) {
    let off: number;
    if (d.curtain) {
      const s = 1 - d.open * 0.8;
      d.mesh.scale.x = s;
      off = (d.sign * (1 - s)) / 2;
    } else off = d.sign * d.open * 0.94;
    d.mesh.position.set(d.x + 0.5 + (d.alongX ? off : 0), 0.5, d.z + 0.5 + (d.alongX ? 0 : off));
  }
  /** Druhé pole dvojice dveří (soused ve směru osy s opačným směrem ujetí). */
  partner(d: Door): Door | null {
    const o = d.alongX ? idx(d.x - d.sign, d.z) : idx(d.x, d.z - d.sign);
    const p = this.doors.get(o);
    return p && p.sign === -d.sign && p.alongX === d.alongX ? p : null;
  }
  openDoor(d: Door) { if (d.open < 1) { d.dir = 1; return true; } return false; }
  openSlider(s: Slider) { if (!s.opening && s.progress === 0) { s.opening = true; if (s.kind === 'panel') this.panelsFound++; return true; } return false; }

  // ------------------------------------------------------------------ dotazy
  /** Přímá viditelnost mezi body (DDA po dlaždicích). */
  los(x0: number, z0: number, x1: number, z1: number): boolean {
    let mx = Math.floor(x0), mz = Math.floor(z0);
    const tx = Math.floor(x1), tz = Math.floor(z1);
    const dx = x1 - x0, dz = z1 - z0;
    const sx = dx < 0 ? -1 : 1, sz = dz < 0 ? -1 : 1;
    const ddx = dx === 0 ? Infinity : Math.abs(1 / dx), ddz = dz === 0 ? Infinity : Math.abs(1 / dz);
    let tmx = (dx < 0 ? x0 - mx : mx + 1 - x0) * ddx, tmz = (dz < 0 ? z0 - mz : mz + 1 - z0) * ddz;
    for (let n = 0; n < 128; n++) {
      if (mx === tx && mz === tz) return true;
      if (tmx < tmz) { tmx += ddx; mx += sx; } else { tmz += ddz; mz += sz; }
      if (mx === tx && mz === tz) return true;
      if (this.opaque(mx, mz)) return false;
    }
    return false;
  }

  /** Mapa vzdáleností od hráče (flow field) pro pronásledování. */
  updateFlow(px: number, pz: number) {
    const o = idx(px, pz);
    if (o === this.flowOrigin) return;
    this.flowOrigin = o;
    this.flow.fill(-1);
    const q = new Int16Array(SIZE * SIZE);
    let h = 0, t = 0;
    q[t++] = o; this.flow[o] = 0;
    while (h < t) {
      const c = q[h++], cx = c % SIZE, cz = (c / SIZE) | 0, d = this.flow[c];
      if (d > 60) continue;
      const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [ox, oz] of nb) {
        const nx = cx + ox, nz = cz + oz;
        if (nx < 0 || nz < 0 || nx >= SIZE || nz >= SIZE) continue;
        const n = idx(nx, nz);
        if (this.flow[n] >= 0) continue;
        const door = this.doors.get(n);
        const passable = door ? !door.lock && !door.card && !door.remote : !(this.isWallTile(this.tiles[n]) && !this.opened.has(n)) && this.blockers[n] === 0;
        if (!passable) continue;
        this.flow[n] = d + 1;
        q[t++] = n;
      }
    }
  }
  flowAt(x: number, z: number) { return x < 0 || z < 0 || x >= SIZE || z >= SIZE ? -1 : this.flow[idx(x, z)]; }

  /** Třída dlaždice z hlavičky MAP ('A' TURN, 'B' RETREAT, 'C' FLEE, 'D' zóna, 'F' ACTIONSPOT…). */
  classOf(t: number) { return String.fromCharCode(this.ep.tileClass[t] ?? 0); }
  tileClass(x: number, z: number) { return x < 0 || z < 0 || x >= SIZE || z >= SIZE ? '' : this.classOf(this.tiles[idx(x, z)]); }
  private firstCache = new Map<string, number>();
  /** První ID dlaždice dané třídy (10f7:0004). */
  firstOfClass(c: string) {
    let v = this.firstCache.get(c);
    if (v === undefined) { v = Math.max(0, this.ep.tileClass.indexOf(c.charCodeAt(0))); this.firstCache.set(c, v); }
    return v;
  }
  /** Podlahová zóna pro sluch (10f7:0176): třída 'D' → dlaždice − první 'D', jinak −1. */
  zoneAt(x: number, z: number) {
    if (x < 0 || z < 0 || x >= SIZE || z >= SIZE) return -1;
    const t = this.tiles[idx(x, z)];
    return this.classOf(t) === 'D' ? t - this.firstOfClass('D') : -1;
  }

  keyFromName(name: string): KeyColor | null {
    const m = name.toLowerCase().match(/red|green|blue|yellow/);
    return m && (KEY_COLORS as readonly string[]).includes(m[0]) ? (m[0] as KeyColor) : null;
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((x) => x.dispose());
      }
    });
  }
}
