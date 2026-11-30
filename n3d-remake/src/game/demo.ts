// Přehrávání ukázek DEMO.1–3 podle originálu (16b0:0204, 16b0:05d6, 1d29:26fc).
//
// Soubor: hlavička 3 × int16 (krok za snímek DS:455C, otočení DS:455E, krok běhu DS:4560), pak záznamy po 8 B:
// klávesa z BIOSu (scan << 8 | ASCII), stav držených kláves DS:3F50 a číslo snímku DS:4540.
// V režimu ukázky běží hra po snímcích: AI tik v každém lichém snímku, hráč se posouvá o pevný krok z hlavičky.
import type { Demo } from '../data/formats';
import type { Game } from './game';
import { srand } from './rand';

/** Bity DS:3F50 (16b0:07a0–0a20). */
export const DB = { FWD: 0x02, BACK: 0x04, LEFT: 0x08, RIGHT: 0x10, RUN: 0x20, SLOW: 0x40, FIRE: 0x80, STRAFE: 0x100, USE: 0x200 } as const;
/** Herní čas jednoho snímku ukázky: AI tik (1/8 s) připadá na dva snímky. */
export const DEMO_DT = 1 / 16;
/** Skladby ukázek: tabulka DS:15E6, index se při každém spuštění posune (183d:288c). */
export const DEMO_TUNES = [13, 8, 15, 1];

export class DemoPlayer {
  /** DS:4540 – počítadlo snímků */
  frame = 0;
  private i = 0;
  private bits = 0;
  private prevFire = false;
  private prevUse = false;
  private endIn = -1;
  done = false;
  /** ms na snímek: rychlost, jakou měl počítač při nahrávání (krok = ms / 4), nejvýš 25 snímků/s (DS:3CC2) */
  readonly interval: number;

  constructor(readonly game: Game, readonly demo: Demo) {
    srand(1); // 1d29:271c → 1fba:01a6
    game.exactInit();
    this.interval = Math.max(40, demo.step * 4);
  }

  /** Jeden snímek originálu (1bde:03c8). Vrací false, když ukázka skončila. */
  step(): boolean {
    if (this.done) return false;
    const g = this.game, d = this.demo;
    // AI tik jen v lichém snímku, pak posun počítadla a svět (dveře, střely)
    const tick = (this.frame & 1) === 1;
    this.frame++;
    g.update(DEMO_DT, { forward: 0, strafe: 0, turn: 0, mouseDX: 0, fire: false, run: false },
      { ticks: tick ? 1 : 0, exact: true, boltDt: (2 * d.step) / 500 });
    // vstup (16b0:05d6): nejvýš jeden záznam za snímek
    const r = d.recs[this.i];
    let key = 0;
    if (r && r.frame <= this.frame) { key = r.key; this.bits = r.bits; this.i++; }
    if (key) this.key(key);
    this.move();
    // záznamy se stejným číslem snímku spotřebovalo v originálu modální okno (zpráva, trezor)
    while (this.i < d.recs.length && d.recs[this.i].frame <= this.frame) {
      const q = d.recs[this.i++];
      if (q.key && g.prompt) this.promptKey(q.key);
      this.bits = q.bits;
    }
    // konec: smrt, konec levelu, nebo 3 s po posledním záznamu (originál pak opakuje poslední stav)
    if (this.endIn < 0 && (g.dead || g.result || this.i >= d.recs.length)) this.endIn = g.result ? 1 : 75;
    if (this.endIn > 0 && --this.endIn === 0) this.done = true;
    return !this.done;
  }

  private move() {
    const g = this.game, d = this.demo, b = this.bits;
    if (g.dead || g.prompt) { this.prevFire = false; this.prevUse = false; return; }
    let si = d.step, di = d.turn;
    if (b & DB.RUN) { si *= 2; di *= 2; }
    if (b & DB.SLOW) { si = 1; di = 1; }
    const e = g.ex;
    if (b & DB.FWD) g.exactMove(e.deg, false, si);
    if (b & DB.BACK) g.exactMove((e.deg + 180) % 360, false, si);
    if (b & DB.LEFT) { if (b & DB.STRAFE) g.exactMove((e.deg + 270) % 360, true, si); else g.exactSetAngle(e.deg - di); }
    if (b & DB.RIGHT) { if (b & DB.STRAFE) g.exactMove((e.deg + 90) % 360, true, si); else g.exactSetAngle(e.deg + di); }
    if (b & (DB.FWD | DB.BACK) || (b & (DB.LEFT | DB.RIGHT) && b & DB.STRAFE)) { g.player.moving = true; g.player.bob += DEMO_DT; }
    else g.player.moving = false;
    const fire = (b & DB.FIRE) !== 0, use = (b & DB.USE) !== 0;
    if (fire) g.fireDemo(!this.prevFire);          // 16b0:0b43
    if (use && !this.prevUse) g.useAhead();       // 16b0:0b6f → 1000:0704, jen nový stisk (DS:0B5D)
    this.prevFire = fire; this.prevUse = use;
  }

  /** Klávesy mimo pohyb (16b0:0624): 1–4 zbraně, F9 automapa, F10 radar. Šipky a mezerník se řídí jen bity DS:3F50. */
  private key(k: number) {
    const g = this.game, ascii = k & 0xff, scan = k >> 8;
    if (g.prompt) { this.promptKey(k); return; }
    if (ascii >= 0x31 && ascii <= 0x34) { const w = ascii - 0x31; if (g.inv.weapons[w]) g.selectWeapon(w); return; }
    if (ascii === 0 && scan === 0x43) { if (g.showMap || g.inv.eye > 0) g.showMap = !g.showMap; return; }     // 183d:1ef2
    if (ascii === 0 && scan === 0x44) { if (g.showRadar || g.inv.ball > 0) g.showRadar = !g.showRadar; }     // 183d:1f14
  }

  private promptKey(k: number) {
    const g = this.game, ascii = k & 0xff, pr = g.prompt;
    if (!pr) return;
    if (ascii === 0x1b) { g.cancelPrompt(); return; }
    if (pr.kind === 'safe') {
      if (ascii === 0x0d) g.safeInput('Enter');
      else if (ascii === 0x08) g.safeInput('Backspace');
      else if (ascii >= 0x30 && ascii <= 0x39) g.safeInput(String.fromCharCode(ascii));
    } else if (ascii >= 0x31 && ascii <= 0x39) g.elevatorInput(ascii - 0x30);
    else if (ascii === 0xe0 || ascii === 0) { if (k >> 8 === 0x48) g.promptNav(-1); else if (k >> 8 === 0x50) g.promptNav(1); } // šipky (1d29:1946)
    else if (ascii === 0x20 || ascii === 0x0d) g.promptConfirm();
  }
}
