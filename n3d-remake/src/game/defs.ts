// Herní konstanty. Zdroj: reverzní analýza marek177/Nitemare3d-reversed
// (docs/COMBAT_DAMAGE_RE.md, GUARD_AI_RE.md, PLAYER_HEALTH_RE.md, SND_DAT mapa) + nápověda HINTS.1–3.

export const Weapon = { Laser: 0, Wand: 1, Silver: 2, AutoLaser: 3 } as const;
export const WEAPON_NAMES = ['Plazmová pistole', 'Kouzelná hůlka', 'Stříbrná pistole', 'Automatická plazma'];
/** zbraň → zásobník (0 = plazma, 1 = hůlka, 2 = stříbro); obě plazmové sdílí zásobu */
export const AMMO_POOL = [0, 1, 2, 0];
export const AMMO_NAMES = ['plazma', 'kouzla', 'stříbro'];
/** prodleva mezi výstřely v tikách 8 Hz (DS:143E, kontrola 183d:0c56) */
export const FIRE_TICKS = [2, 1, 3, 1];
/** jen automatická plazma střílí při drženém tlačítku, ostatní zbraně chtějí nový stisk */
export const AUTO_FIRE = [false, false, false, true];
/** rychlost střel hráče: 2 × krok za snímek = 500 jednotek/s (17ed:0272) */
export const BOLT_SPEED = 500 / 64;
/** zásah střelou: monstrum na stejné dlaždici a v obou osách < 10 jednotek (17ed:00c6) */
export const BOLT_HIT = 10 / 64;
/** pohyb hráče: krok = ms/4 jednotek za snímek, otočení = ms×360/2800 stupňů (1bde:0230); běh ×2 */
export const PLAYER_WALK = 250 / 64;
export const PLAYER_TURN = (360 / 2800) * 1000 * (Math.PI / 180);

/** Skóre za zabití podle čísla GUARDn (1–26), RE: score switch 3:9F10 */
export const GUARD_SCORE: Record<number, number> = {
  1: 25, 2: 75, 3: 50, 4: 100, 5: 250, 6: 150, 7: 200, 8: 100, 9: 100, 10: 0, 11: 150, 12: 150, 13: 200,
  14: -1000, 15: 1000, 16: 100, 17: 200, 18: 0, 19: 25, 20: 100, 21: 100, 22: 250, 23: 250, 24: 200, 26: 0,
};

/**
 * Dělitel poškození [laser, hůlka, stříbro, auto-laser]; 0 = imunní.
 * Přímo z rozskokové tabulky 183d:0206 (třída objektu = GUARDn + 7, index = třída − 0x0C).
 * Třídy 1–4 (netopýr, Frankenstein, mumie, kostlivec) jsou mimo tabulku → plné poškození.
 * Baddie #1/#2: plazma /2, stříbro /2, hůlka /256 – souhlasí s nápovědou HINTS.2.
 */
export const DAMAGE_DIV: Record<number, [number, number, number, number]> = {
  1: [1, 1, 1, 1], 2: [1, 1, 1, 1], 3: [1, 1, 1, 1], 4: [1, 1, 1, 1],
  5: [8, 8, 8, 8], 6: [8, 2, 8, 8], 7: [8, 8, 2, 8], 8: [2, 256, 2, 2], 9: [2, 256, 2, 2],
  10: [8, 8, 2, 8], 11: [4, 4, 4, 4], 12: [4, 4, 4, 4], 13: [8, 8, 2, 8], 14: [0, 0, 0, 0],
  16: [4, 256, 4, 4], 17: [8, 256, 16, 8], 18: [0, 0, 0, 0], 19: [0, 2, 0, 0],
  20: [2, 2, 2, 2], 21: [2, 2, 2, 2], 22: [8, 8, 8, 8], 23: [8, 0, 8, 8], 24: [4, 0, 4, 4], 26: [0, 0, 0, 0],
};

export interface GuardProfile {
  speed: number;       // dlaždice/s
  melee: boolean;
  range: number;       // dosah útoku v dlaždicích
  dmgShift: number;    // 100/vzdálenost >> shift
  rand: number;        // + random() & mask
  alert: number[];     // SND sloty: úlek (183d:1ae4)
  hurt: number[];      // smrt (183d:1922); zásah, který nezabije, je v originálu bez zvuku
  attack: number[];
  stationary?: boolean;
  passive?: boolean;
}
const P = (o: Partial<GuardProfile>): GuardProfile => ({ speed: 1.3, melee: false, range: 9, dmgShift: 3, rand: 7, alert: [], hurt: [], attack: [], ...o });
// SND slot = event + 32 (viz Nitemare3D_SND_DAT_detailna_mapa)
export const GUARD_PROFILES: Record<number, GuardProfile> = {
  1: P({ speed: 2.4, melee: true, range: 1.2, dmgShift: 3, alert: [66], hurt: [67] }),
  2: P({ speed: 1.2, melee: true, range: 1.3, dmgShift: 2, alert: [88, 89, 90], hurt: [40], attack: [97] }),
  3: P({ speed: 1.0, melee: true, range: 1.3, dmgShift: 2, alert: [88, 89, 90], hurt: [39], attack: [97] }),
  4: P({ speed: 1.5, range: 8, alert: [91], hurt: [68], attack: [110] }),
  5: P({ speed: 1.1, range: 8, dmgShift: 2, alert: [52], hurt: [36], attack: [64] }),
  6: P({ speed: 1.1, range: 8, alert: [53], hurt: [51], attack: [64] }),
  7: P({ speed: 1.2, range: 8, alert: [48], hurt: [46], attack: [64] }),
  8: P({ speed: 1.6, range: 10, alert: [86, 87], hurt: [43, 44, 45], attack: [55, 56, 57] }),
  9: P({ speed: 1.6, range: 10, alert: [86, 87], hurt: [43, 44, 45], attack: [55, 56, 57] }),
  10: P({ speed: 1.3, melee: true, range: 1.3, dmgShift: 2, alert: [38], hurt: [], attack: [64] }),
  11: P({ speed: 1.4, range: 8, alert: [95], hurt: [39], attack: [94] }),
  12: P({ speed: 1.4, range: 8, alert: [92], hurt: [39], attack: [96] }),
  13: P({ speed: 2.6, melee: true, range: 1.2, alert: [], hurt: [67] }),
  14: P({ speed: 0.8, passive: true }),
  15: P({ speed: 1.2, range: 10, dmgShift: 1, alert: [50], hurt: [], attack: [55, 56, 57] }),
  16: P({ speed: 1.0, range: 10, alert: [104], hurt: [102], attack: [63] }),
  17: P({ speed: 0.9, range: 10, dmgShift: 2, alert: [103], hurt: [102], attack: [64] }),
  18: P({ speed: 0, range: 12, stationary: true, attack: [61] }),
  19: P({ speed: 1.5, melee: true, range: 1.3, alert: [105], hurt: [106], attack: [110] }),
  20: P({ speed: 1.3, range: 7, alert: [45], hurt: [34], attack: [107, 108, 109, 110] }),
  21: P({ speed: 1.3, range: 7, alert: [45], hurt: [34], attack: [107, 108, 109, 110] }),
  22: P({ speed: 1.2, range: 8, dmgShift: 2, alert: [88], hurt: [41], attack: [107, 108, 109, 110] }),
  23: P({ speed: 1.4, range: 10, dmgShift: 2, alert: [93], hurt: [102], attack: [107, 108, 109, 110] }),
  24: P({ speed: 1.5, range: 10, alert: [93], hurt: [102], attack: [107, 108, 109, 110] }),
  26: P({ speed: 0, passive: true, stationary: true }),
};
export const profileFor = (n: number) => GUARD_PROFILES[n] ?? P({});

export const SND = {
  PLAYER_DIE: 42,
  FIRE: [65, 58, 59, 65],
  DOOR: 69, DOOR_CLOSE: 70, PANEL: 71, EXPLODE: 73,
  // sbírání (183d:1a7e): koule 78, lektvar 79, obsah truhly 80, klíč/karta/pentagram/svitek 81, zbraň 82, oko 83, munice 84
  PICK_BALL: 78, PICK_POTION: 79, PICK_HEALTH: 80, PICK_KEY: 81, PICK_WEAPON: 82, PICK_EYE: 83, PICK_AMMO: 84,
  LEVEL_END: 100, RADIO: 101, JAM: 100,
};

/** obtížnost: 0 snadná, 1 normální, 2 těžká (RE: 0x4C14) */
/** Originál: „Be gentle!“, „I'm tough!“, „Let's party!“ (video DOSBoxu). */
export const DIFFICULTY_NAMES = ['Buď něžný!', 'Jsem tvrďák!', 'Jdeme pařit!'];

/**
 * Podlaha a strop (183d:2830): barva 2 a 7 z palety, pokud je nepřepíší parametry -f/-c na příkazové řádce.
 * Výplň pozadí výřezu (1156:0466) zapisuje tyto indexy přímo do obrazovky. Při zhasnutých světlech jsou obě 0.
 */
export const FLOOR_COLOR_INDEX = 2;
export const CEIL_COLOR_INDEX = 7;
/** Ztmavení stěn (1156:016e): od složek barvy (0–63) se odečte krok a hledá se nejbližší barva palety. */
export const SHADE_STEPS = [0, 4, 8, 12, 16, 20, 30, 40];
/** úroveň ztmavení: běžně 2 (parametr -d), po vypnutí pojistek 6 pro všechny stěny */
export const SHADE_DARK = 6;
export const SHADE_NORMAL = 2;

/** Tabulka přemapování barev jako DS:D20C (1156:016e). */
export function shadeRemap(palette: Uint8Array, level: number): Uint8Array {
  const s = SHADE_STEPS[level] ?? 0, out = new Uint8Array(256);
  const p6 = (i: number) => palette[i] >> 2;
  for (let c = 0; c < 256; c++) {
    const r = Math.max(0, p6(c * 3) - s), g = Math.max(0, p6(c * 3 + 1) - s), b = Math.max(0, p6(c * 3 + 2) - s);
    let best = 0x7fff, bi = 0;
    for (let k = 0; k < 256; k++) {
      const d = Math.abs(p6(k * 3) - r) + Math.abs(p6(k * 3 + 2) - b) + Math.abs(p6(k * 3 + 1) - g);
      if (d < best) { best = d; bi = k; }
    }
    out[c] = bi;
  }
  return out;
}

export const KEY_COLORS = ['red', 'green', 'blue', 'yellow'] as const;
export type KeyColor = typeof KEY_COLORS[number];
export const KEY_CZ: Record<KeyColor, string> = { red: 'červený', green: 'zelený', blue: 'modrý', yellow: 'žlutý' };
