// Billboard sprity (objekty, monstra, střely) s cache textur podle indexu obrázku v IMG.
import * as THREE from 'three';
import type { EpisodeData } from '../data/gamedata';
import type { Picture } from '../data/formats';
import { TRANSPARENT, pictureTexture } from '../engine/textures';

const PLANE = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);

export class SpriteBank {
  private cache = new Map<number, THREE.DataTexture>();
  constructor(readonly ep: EpisodeData, readonly pal32: Uint32Array) {}
  /** Snímky objektu podle slotu (256 + ID objektu). */
  frames(objId: number): number[] {
    const slot = 256 + objId;
    const first = this.ep.img.slotFirst[slot];
    if (first < 0) return [];
    const n = Math.max(1, this.ep.img.seq[slot]?.frames ?? 1);
    return Array.from({ length: n }, (_, k) => first + k).filter((k) => k < this.ep.img.pictures.length);
  }
  picture(i: number): Picture { return this.ep.img.pictures[i]; }
  texture(i: number): THREE.DataTexture {
    let t = this.cache.get(i);
    if (!t) { t = pictureTexture(this.ep.img.pictures[i], this.pal32, { transparent: TRANSPARENT }); this.cache.set(i, t); }
    return t;
  }
  dispose() { this.cache.forEach((t) => t.dispose()); this.cache.clear(); }
}

export class Billboard {
  readonly mesh: THREE.Mesh;
  private mat: THREE.MeshBasicMaterial;
  private current = -1;
  /** visí od stropu: spodní hrana ve výšce 1 − h (třída ELEVATED a dělo, 1aea:0b80) */
  elevated = false;
  /** vznáší se uprostřed výšky: (1 − h) / 2 (magické oko, třída 0x3B) */
  mid = false;
  scale = 1;
  constructor(private bank: SpriteBank, picture: number) {
    this.mat = new THREE.MeshBasicMaterial({ alphaTest: 0.5, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(PLANE, this.mat);
    this.set(picture);
  }
  set(picture: number) {
    if (picture === this.current || picture < 0) return;
    this.current = picture;
    const p = this.bank.picture(picture);
    this.mat.map = this.bank.texture(picture);
    this.mat.needsUpdate = true;
    this.mesh.scale.set((p.w / 64) * this.scale, (p.h / 64) * this.scale, 1);
    this.place();
  }
  private y = 0;
  setPos(x: number, z: number, y = 0) { this.mesh.position.x = x; this.mesh.position.z = z; this.y = y; this.place(); }
  private place() { this.mesh.position.y = this.elevated ? 1 - this.mesh.scale.y : this.mid ? (1 - this.mesh.scale.y) / 2 : this.y; }
  face(yaw: number) { this.mesh.rotation.y = yaw; }
  dispose() { this.mat.dispose(); }
}
