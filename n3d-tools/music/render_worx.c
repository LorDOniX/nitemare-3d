/*
 * render_worx.c – vyrenderuje hudbu Nitemare 3D (DOS v2.0) tak, jak ji hrál AdLib ovladač WORX Toolkit 2.1.
 *
 * Model ovladače podle disassembleru N3D.EXE (rozbalený obraz, segment 25BF):
 *   37D1  nahrání nástroje do hlasu (11 bajtů IBK: 20/40/60/80/E0 pro modulátor a nosnou, C0)
 *   3A4D  rozcestník MIDI zpráv     3B5B  nota zap./vyp., přidělení hlasu
 *   3CB9  frekvence + hlasitost      3941  ovladače (CC7 hlasitost, CC103 rytmický režim, CC123)
 *   5973  načtení banky IBK ze SND.DAT (položka 0)
 * Vlastnosti: 9 melodických hlasů (6 v rytmickém režimu), bicí na kanálu 10 přes rytmickou sekci OPL2,
 * transpozice −12, hlasitost jen z CC7 (rychlost úhozu a pitch bend se ignorují), při nedostatku hlasů
 * se tón zahodí, na konci skladby reset čipu a smyčka.
 *
 * Použití: render_worx SND.DAT <číslo skladby 1–15> výstup.wav
 * Emulace čipu: Nuked OPL3 (LGPL 2.1, nuked_opl3/), v režimu OPL2.
 */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "nuked_opl3/opl3.h"

static const uint16_t FNUM[12] = {0x16b, 0x181, 0x198, 0x1b0, 0x1ca, 0x1e5, 0x202, 0x220, 0x241, 0x263, 0x287, 0x2ae};
static const uint8_t MOD_OFF[9] = {0, 1, 2, 8, 9, 10, 16, 17, 18};
static const uint8_t CAR_OFF[9] = {3, 4, 5, 11, 12, 13, 19, 20, 21};
/* DS 25BF:2A93 – mapa bicích (nota − 35 → bit registru BD); čte se i za koncem tabulky jako originál */
static const uint8_t DRUM[256] = {
  0x10, 0x10, 0x01, 0x08, 0x01, 0x08, 0x10, 0x01, 0x10, 0x01, 0x04, 0x01, 0x04, 0x04, 0x02, 0x04,
  0x02, 0x01, 0x01, 0x04, 0x04, 0x01, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04, 0x01, 0x01, 0x01, 0x01,
  0x04, 0x04, 0x01, 0x01, 0x01, 0x01, 0x04, 0x04, 0xe0, 0xbd, 0x00, 0x08, 0x38, 0xa6, 0x09, 0xb6,
  0x0b, 0x50, 0x00, 0xc6, 0xa8, 0x70, 0x4c, 0x90, 0x00, 0x30, 0x00, 0xf0, 0x04, 0x53, 0xd6, 0x73,
  0x4f, 0x93, 0x00, 0x33, 0x00, 0xf3, 0xe0, 0xbd, 0x00, 0x08, 0xe0, 0xbd, 0x00, 0x08, 0x03, 0xa7,
  0x0a, 0xb7, 0x0d, 0x51, 0x01, 0xc7, 0xfa, 0x71, 0x8c, 0x91, 0x01, 0x31, 0x00, 0xf1, 0xe0, 0xbd,
  0x00, 0x08, 0xe0, 0xbd, 0x00, 0x08, 0x57, 0xa8, 0x09, 0xb8, 0x00, 0x52, 0x01, 0xc8, 0xf7, 0x72,
  0xb5, 0x92, 0x04, 0x32, 0x00, 0xf2, 0xe0, 0xbd, 0x00, 0x08, 0xe0, 0xbd, 0x00, 0x08, 0x07, 0x54,
  0xf8, 0x74, 0x47, 0x94, 0x0c, 0x34, 0x00, 0xf4, 0xe0, 0xbd, 0x00, 0x08, 0xe0, 0xbd, 0x00, 0x08,
  0x0d, 0x55, 0xf5, 0x75, 0xa5, 0x95, 0x01, 0x35, 0x00, 0xf5, 0xe0, 0xbd, 0x00, 0x08, 0xff, 0xff,
  0x0b, 0x50, 0x0b, 0x50, 0x04, 0x53, 0x04, 0x53, 0x0d, 0x51, 0x0d, 0x51, 0x00, 0x52, 0x00, 0x52,
  0x07, 0x54, 0x07, 0x54, 0x0d, 0x55, 0x0d, 0x55, 0xff, 0xff, 0x00, 0x6b, 0x01, 0x81, 0x01, 0x98,
  0x01, 0xb0, 0x01, 0xca, 0x01, 0xe5, 0x01, 0x02, 0x02, 0x20, 0x02, 0x41, 0x02, 0x63, 0x02, 0x87,
  0x02, 0xae, 0x02, 0x00, 0x01, 0x02, 0x08, 0x09, 0x0a, 0x10, 0x11, 0x12, 0x03, 0x04, 0x05, 0x0b,
  0x0c, 0x0d, 0x13, 0x14, 0x15, 0x16, 0x16, 0x16, 0x16, 0x16, 0x16, 0x16, 0x16, 0x16, 0x16, 0x16,
  0x16, 0x16, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
};
/* 25BF:2ABB – registry nastavené při zapnutí rytmického režimu (vyšší bajt registr, nižší hodnota) */
static const uint16_t RHYTHM_INIT[] = { 0xbde0, 0x0800, 0xa638, 0xb609, 0x500b, 0xc600, 0x70a8, 0x904c, 0x3000, 0xf000, 0x5304, 0x73d6, 0x934f, 0x3300, 0xf300, 0xbde0, 0x0800, 0xbde0, 0x0800, 0xa703, 0xb70a, 0x510d, 0xc701, 0x71fa, 0x918c, 0x3101, 0xf100, 0xbde0, 0x0800, 0xbde0, 0x0800, 0xa857, 0xb809, 0x5200, 0xc801, 0x72f7, 0x92b5, 0x3204, 0xf200, 0xbde0, 0x0800, 0xbde0, 0x0800, 0x5407, 0x74f8, 0x9447, 0x340c, 0xf400, 0xbde0, 0x0800, 0xbde0, 0x0800, 0x550d, 0x75f5, 0x95a5, 0x3501, 0xf500, 0xbde0, 0x0800 };
/* 25BF:2B33 – úrovně rytmických operátorů pro CC7 na kanálu 10 */
static const uint16_t RHYTHM_LEVEL[6] = {0x500b, 0x5304, 0x510d, 0x5200, 0x5407, 0x550d};

static opl3_chip chip;
static uint8_t inst[128][11];
static struct { uint8_t patch, ch; } voice[9];
static uint8_t vnote[9], cartl[9], prog[16], vol[16], bd = 0xc0, rhythm = 0;

static int st_on, st_drop, st_drum, st_off_miss;
static void wr(uint8_t reg, uint8_t val) { OPL3_WriteReg(&chip, reg, val); }

static void load_inst(int v, int p) {
    const uint8_t *i = inst[p & 127];
    wr(0x20 + MOD_OFF[v], i[0]); wr(0x20 + CAR_OFF[v], i[1]);
    wr(0x40 + MOD_OFF[v], i[2]); wr(0x40 + CAR_OFF[v], i[3]); cartl[v] = i[3];
    wr(0x60 + MOD_OFF[v], i[4]); wr(0x60 + CAR_OFF[v], i[5]);
    wr(0x80 + MOD_OFF[v], i[6]); wr(0x80 + CAR_OFF[v], i[7]);
    wr(0xe0 + MOD_OFF[v], i[8]); wr(0xe0 + CAR_OFF[v], i[9]);
    wr(0xc0 + v, i[10]);
}

static void reset_driver(void) { /* 3DDD */
    wr(0x00, 0); bd = 0xc0; wr(0xbd, 0xc0);
    for (int v = 0; v < 9; v++) load_inst(v, 0);
    memset(prog, 0, sizeof prog); memset(vnote, 0, sizeof vnote);
    for (int v = 0; v < 9; v++) voice[v].patch = voice[v].ch = 0xff;
    if (rhythm) bd = 0xe0;
}

/* 3CB9: nota na hlas – frekvence, klíč, hlasitost nosné */
static void play(int v, int ch, uint8_t note, int keyon) {
    vnote[v] = note;
    uint8_t n = (uint8_t)(note - 1);
    int oct = n / 12, semi = n % 12;
    uint16_t f = FNUM[semi];
    wr(0xa0 + v, f & 0xff);
    uint8_t b = (uint8_t)(oct << 2);
    if (keyon && !(rhythm && ch >= 9)) b |= 0x20;
    b |= (f >> 8) & 3;
    wr(0xb0 + v, b);
    unsigned x = ((unsigned)(63 - (cartl[v] & 0x3f)) * vol[ch]) >> 8;
    wr(0x40 + CAR_OFF[v], (uint8_t)(63 - x * 2));
}

static void note_event(int hi, int ch, uint8_t note, uint8_t vel) { /* 3B5B */
    int nv = 9;
    if (bd & 0x20) {
        nv = 6;
        if (rhythm && ch == 9) { st_drum++; bd ^= DRUM[(uint8_t)(note - 0x23)]; wr(0xbd, bd); return; }
        if (ch >= 11) { bd ^= (uint8_t)(0x10 >> (ch - 11)); wr(0xbd, bd); return; }
    }
    if (hi == 0x80 || vel == 0) {
        for (int v = 0; v < nv; v++)
            if (voice[v].ch == ch && vnote[v] == note) { play(v, ch, note, 0); vnote[v] = 0; return; }
        st_off_miss++;
        return;
    }
    for (int pass = 0; pass < 2; pass++) {
        int pick = -1;
        for (int v = 0; v < nv && pick < 0; v++) if (voice[v].ch == ch && !vnote[v]) pick = v;      /* hlas téhož kanálu */
        for (int v = 0; v < nv && pick < 0; v++) if (voice[v].ch == 0xff && !vnote[v]) pick = v;    /* volný hlas */
        if (pick >= 0) {
            if (voice[pick].patch != prog[ch]) { voice[pick].patch = prog[ch]; voice[pick].ch = ch; load_inst(pick, prog[ch]); }
            play(pick, ch, note, 1); st_on++;
            return;
        }
        int idle = -1;                                                                              /* uvolnit první tichý hlas */
        for (int v = 0; v < nv && idle < 0; v++) if (!vnote[v]) idle = v;
        if (idle < 0) { st_drop++; return; }                                                       /* vše hraje → tón se zahodí */
        voice[idle].patch = voice[idle].ch = 0xff;
    }
}

static void controller(int ch, uint8_t c, uint8_t val) { /* 3941 */
    if (c == 0x7b) {
        for (int v = 0; v < 9; v++) if (voice[v].ch == ch) { wr(0xa0 + v, 0); wr(0xb0 + v, 0); vnote[v] = 0; }
    } else if (c == 7) {
        vol[ch] = val;
        if (rhythm && ch == 9)
            for (int i = 0; i < 6; i++) {
                uint8_t orig = RHYTHM_LEVEL[i] & 0xff, reg = RHYTHM_LEVEL[i] >> 8;
                unsigned x = ((unsigned)(63 - orig) * val) >> 8;
                wr(reg, (uint8_t)(63 - x * 2));
            }
    } else if (c == 0x67) {
        if (val == 0) { bd = 0xc0; rhythm = 0; wr(0xbd, 0xc0); for (int v = 6; v < 9; v++) voice[v].patch = voice[v].ch = 0xff; }
        else if (val == 1) {
            bd = 0xe0; rhythm = 1; wr(0xbd, 0xe0);
            for (int v = 6; v < 9; v++) { voice[v].patch = 0xff; voice[v].ch = 0x10; }
            for (size_t i = 0; i < sizeof RHYTHM_INIT / 2; i++) wr(RHYTHM_INIT[i] >> 8, RHYTHM_INIT[i] & 0xff);
            wr(0xbd, 0xe0); wr(0x08, 0); bd = 0xe0;
        }
    }
}

static void midi_event(uint8_t st, uint8_t d1, uint8_t d2) { /* 3A4D */
    int hi = st & 0xf0, ch = st & 15;
    if (hi > 0x90) {
        if (hi == 0xb0) controller(ch, d1, d2);
        else if (hi == 0xc0) prog[ch] = d1;
        return;
    }
    uint8_t note = d1;
    int skip = (bd & 0x20) && (rhythm ? ch == 9 : ch >= 11);
    if (!skip) note = (uint8_t)(note + 0xf4); /* DS 2DA3 = −12 */
    note_event(hi, ch, note, d2);
}

/* ------------------------------------------------------------------ SMF */
typedef struct { uint32_t tick; int trk, idx; uint8_t st, d1, d2; uint32_t tempo; } Ev;
static Ev *evs; static int nev, cap;
static void push(Ev e) { if (nev == cap) { cap = cap ? cap * 2 : 4096; evs = realloc(evs, cap * sizeof(Ev)); } evs[nev++] = e; }
static uint32_t vlq(const uint8_t *m, size_t *p) { uint32_t v = 0; uint8_t c; do { c = m[(*p)++]; v = (v << 7) | (c & 127); } while (c & 128); return v; }
static int cmp(const void *a, const void *b) {
    const Ev *x = a, *y = b;
    if (x->tick != y->tick) return x->tick < y->tick ? -1 : 1;
    if (x->trk != y->trk) return x->trk - y->trk;
    return x->idx - y->idx;
}

static void wav_header(FILE *f, uint32_t frames, uint32_t rate) {
    uint32_t data = frames * 2, riff = 36 + data, sixteen = 16, br = rate * 2; uint16_t pcm = 1, mono = 1, ba = 2, bits = 16;
    fwrite("RIFF", 1, 4, f); fwrite(&riff, 4, 1, f); fwrite("WAVEfmt ", 1, 8, f); fwrite(&sixteen, 4, 1, f);
    fwrite(&pcm, 2, 1, f); fwrite(&mono, 2, 1, f); fwrite(&rate, 4, 1, f); fwrite(&br, 4, 1, f); fwrite(&ba, 2, 1, f); fwrite(&bits, 2, 1, f);
    fwrite("data", 1, 4, f); fwrite(&data, 4, 1, f);
}

int main(int argc, char **argv) {
    if (argc < 4) { fprintf(stderr, "render_worx SND.DAT tune out.wav\n"); return 1; }
    FILE *f = fopen(argv[1], "rb"); if (!f) { perror(argv[1]); return 1; }
    fseek(f, 0, SEEK_END); long sz = ftell(f); fseek(f, 0, SEEK_SET);
    uint8_t *dat = malloc(sz); fread(dat, 1, sz, f); fclose(f);
    int tune = atoi(argv[2]);
    uint32_t off0; memcpy(&off0, dat + 2, 4);
    int n = off0 / 6;
    uint32_t offs[512]; for (int i = 0; i < n; i++) memcpy(&offs[i], dat + i * 6 + 2, 4);
    /* banka IBK: 4 B hlavička, 128 × 16 B, z každého 11 B (5973) */
    if (memcmp(dat + offs[0], "IBK\x1a", 4)) { fprintf(stderr, "IBK nenalezena\n"); return 1; }
    for (int i = 0; i < 128; i++) memcpy(inst[i], dat + offs[0] + 4 + i * 16, 11);
    const uint8_t *m = dat + offs[tune];
    if (memcmp(m, "MThd", 4)) { fprintf(stderr, "skladba %d není MIDI\n", tune); return 1; }
    int ntr = m[10] << 8 | m[11], div = m[12] << 8 | m[13];
    size_t p = 14; uint32_t endtick = 0;
    for (int t = 0; t < ntr; t++) {
        uint32_t len = (uint32_t)m[p + 4] << 24 | m[p + 5] << 16 | m[p + 6] << 8 | m[p + 7];
        size_t q = p + 8, end = q + len; uint32_t tick = 0; uint8_t st = 0; int idx = 0;
        while (q < end) {
            tick += vlq(m, &q);
            if (m[q] & 0x80) st = m[q++];
            if (st == 0xff) {
                uint8_t type = m[q++]; uint32_t l = vlq(m, &q);
                if (type == 0x51) push((Ev){tick, t, idx++, 0xff, 0, 0, (uint32_t)m[q] << 16 | m[q + 1] << 8 | m[q + 2]});
                q += l; continue;
            }
            if (st == 0xf0 || st == 0xf7) { q += vlq(m, &q); continue; }
            int hi = st & 0xf0; uint8_t a = m[q++], b = 0;
            if (hi != 0xc0 && hi != 0xd0) b = m[q++];
            push((Ev){tick, t, idx++, st, a, b, 0});
        }
        if (tick > endtick) endtick = tick;
        p = end;
    }
    qsort(evs, nev, sizeof(Ev), cmp);

    const uint32_t RATE = 49716;
    OPL3_Reset(&chip, RATE);
    for (int r = 0; r < 256; r++) wr(r, 0);   /* inicializace ovladače: vynulovat čip, zapnout průběhy (reg 1 = 20h) */
    wr(0x01, 0x20);
    memset(vol, 127, sizeof vol);
    reset_driver();

    FILE *o = fopen(argv[3], "wb"); wav_header(o, 0, RATE);
    double tempo = 500000, now = 0; uint32_t lasttick = 0; uint64_t frames = 0;
    int16_t buf[2];
    for (int i = 0; i <= nev; i++) {
        uint32_t tick = i < nev ? evs[i].tick : endtick;
        now += (double)(tick - lasttick) * tempo / div / 1e6; lasttick = tick;
        uint64_t target = (uint64_t)(now * RATE + 0.5);
        while (frames < target) { OPL3_Generate(&chip, buf); fwrite(&buf[0], 2, 1, o); frames++; }
        if (i == nev) break;
        if (evs[i].st == 0xff) tempo = evs[i].tempo;
        else midi_event(evs[i].st, evs[i].d1, evs[i].d2);
    }
    fseek(o, 0, SEEK_SET); wav_header(o, (uint32_t)frames, RATE); fclose(o);
    printf("skladba %d: %.2f s, %d událostí, not %d, zahozeno %d, bicí %d, vyp. bez hlasu %d\n", tune, frames / (double)RATE, nev, st_on, st_drop, st_drum, st_off_miss);
    return 0;
}
