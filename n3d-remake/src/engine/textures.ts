import * as THREE from 'three';
import type { Picture } from '../data/formats';

export const TRANSPARENT = 31; // index 31 (bílá) = průhledný pixel spritů

/** Převod indexovaného obrázku do RGBA (řádky shora dolů). */
export function toRGBA(pic: { w: number; h: number; px: Uint8Array }, pal32: Uint32Array, transparent = -1): Uint8ClampedArray {
  const out = new Uint32Array(pic.w * pic.h);
  for (let i = 0; i < out.length; i++) {
    const c = pic.px[i];
    out[i] = c === transparent ? 0 : pal32[c];
  }
  return new Uint8ClampedArray(out.buffer);
}

export function pictureCanvas(pic: Picture, pal32: Uint32Array, transparent = TRANSPARENT): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = pic.w; cv.height = pic.h;
  cv.getContext('2d')!.putImageData(new ImageData(toRGBA(pic, pal32, transparent) as Uint8ClampedArray<ArrayBuffer>, pic.w, pic.h), 0, 0);
  return cv;
}

/** DataTexture: three.js čte řádky odspodu, proto je obracíme. */
export function pictureTexture(pic: Picture, pal32: Uint32Array, opts: { transparent?: number; x0?: number; w?: number } = {}): THREE.DataTexture {
  const x0 = opts.x0 ?? 0, w = opts.w ?? pic.w, h = pic.h;
  const tr = opts.transparent ?? -1;
  const data = new Uint8Array(w * h * 4);
  const view = new Uint32Array(data.buffer);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = pic.px[y * pic.w + x0 + x];
      view[(h - 1 - y) * w + x] = c === tr ? 0 : pal32[c];
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function paletteColor(palette: Uint8Array, index: number): THREE.Color {
  return new THREE.Color().setRGB(palette[index * 3] / 255, palette[index * 3 + 1] / 255, palette[index * 3 + 2] / 255, THREE.SRGBColorSpace);
}
