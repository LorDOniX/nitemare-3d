// Generátor náhody Borland C (21ee:31f8): seed = seed × 0x343FD + 0x269EC3, výsledek = bity 16–30.
// Ukázka (1d29:26fc) volá před spuštěním srand(1), takže je přehrávání opakovatelné.
let seed = (Date.now() ^ (performance.now() * 1000)) >>> 0;

export function srand(s: number) { seed = s >>> 0; }
export function rand(): number {
  seed = (Math.imul(seed, 0x343fd) + 0x269ec3) >>> 0;
  return (seed >>> 16) & 0x7fff;
}
