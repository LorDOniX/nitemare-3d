// Zvukové efekty ze SND.DAT (VOC) a hudba.
// Hudba: předem vyrenderované MP3 (n3d-tools/music/render_worx.c – emulace OPL2 + model AdLib ovladače
// WORX 2.1 z N3D.EXE) v public/original/music. Když chybí, nastoupí jednoduchá syntéza MIDI přes Web Audio.
import type { GameData } from '../data/gamedata';
import { MidiEvent, parseMidi } from '../data/formats';

export class AudioSystem {
  ctx: AudioContext | null = null;
  private buffers = new Map<number, AudioBuffer>();
  private sfx!: GainNode;
  private musicBus!: GainNode;
  private noise!: AudioBuffer;
  private music: { events: MidiEvent[]; duration: number; pos: number; start: number; timer: number; track: number } | null = null;
  private voices = new Map<string, { osc: AudioScheduledSourceNode; gain: GainNode }>();
  private programs = new Array(16).fill(0);
  private chanVol = new Array(16).fill(1);
  musicOn = true;
  private musicSrc: AudioBufferSourceNode | null = null;
  private musicCache = new Map<number, Promise<AudioBuffer | null>>();
  private loopLen: Promise<Record<string, number>> | null = null;
  private musicToken = 0;
  private musicTrack = 0;
  sfxOn = true;

  constructor(private gd: GameData) {}

  /** Volat z uživatelské akce (politika autoplay). */
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.sfx = ctx.createGain(); this.sfx.gain.value = 0.9; this.sfx.connect(ctx.destination);
    this.musicBus = ctx.createGain(); this.musicBus.gain.value = 0.7; this.musicBus.connect(ctx.destination);
    for (const [slot, s] of this.gd.sounds) {
      const b = ctx.createBuffer(1, s.samples.length, s.rate);
      b.copyToChannel(s.samples as Float32Array<ArrayBuffer>, 0);
      this.buffers.set(slot, b);
    }
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const n = this.noise.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
  }

  play(slot: number | number[], volume = 1, pan = 0) {
    if (!this.ctx || !this.sfxOn) return;
    const s = Array.isArray(slot) ? slot[(Math.random() * slot.length) | 0] : slot;
    const buf = this.buffers.get(s);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain(); g.gain.value = volume;
    const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan));
    src.connect(g).connect(p).connect(this.sfx);
    src.start();
  }

  // ------------------------------------------------------------------ hudba
  playMusic(track: number) {
    this.stopMusic();
    if (!this.ctx || !this.musicOn) return;
    const ctx = this.ctx, token = ++this.musicToken;
    this.musicTrack = track;
    Promise.all([this.loadTrack(track), this.loopTable()]).then(([buf, loops]) => {
      if (token !== this.musicToken || !this.musicOn) return;
      this.musicBus.gain.value = buf ? 0.7 : 0.16;
      if (!buf) { this.playSynth(track); return; }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;                      // WORX na konci skladby resetuje čip a hraje od začátku
      const len = loops[track];
      if (len && len < buf.duration) { src.loopStart = 0; src.loopEnd = len; }
      src.connect(this.musicBus);
      src.start();
      this.musicSrc = src;
    });
  }

  private loadTrack(track: number) {
    let p = this.musicCache.get(track);
    if (!p) {
      const name = `original/music/tune${String(track).padStart(2, '0')}.mp3`;
      p = fetch(name)
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((b) => (b ? this.ctx!.decodeAudioData(b) : null))
        .catch(() => null);
      this.musicCache.set(track, p);
    }
    return p;
  }
  private loopTable() {
    if (!this.loopLen) this.loopLen = fetch('original/music/music.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    return this.loopLen;
  }

  /** Náhradní syntéza, když MP3 chybí. */
  private playSynth(track: number) {
    if (!this.ctx) return;
    const data = this.gd.music.get(track);
    if (!data) return;
    const { events, duration } = parseMidi(data);
    this.programs.fill(0); this.chanVol.fill(1);
    this.music = { events, duration, pos: 0, start: this.ctx.currentTime + 0.1, timer: 0, track };
    this.music.timer = window.setInterval(() => this.schedule(), 100);
    this.schedule();
  }
  stopMusic() {
    this.musicToken++;
    if (this.musicSrc) { try { this.musicSrc.stop(); } catch { /* už zastaveno */ } this.musicSrc.disconnect(); this.musicSrc = null; }
    this.musicTrack = 0;
    if (this.music) clearInterval(this.music.timer);
    this.music = null;
    for (const v of this.voices.values()) { try { v.osc.stop(); } catch { /* už zastaveno */ } }
    this.voices.clear();
  }
  get currentTrack() { return this.musicTrack || this.music?.track || 0; }

  private schedule() {
    const m = this.music, ctx = this.ctx;
    if (!m || !ctx) return;
    const horizon = ctx.currentTime + 0.6;
    while (true) {
      if (m.pos >= m.events.length) { m.pos = 0; m.start += m.duration + 1; }
      const e = m.events[m.pos];
      const t = m.start + e.time;
      if (t > horizon) break;
      m.pos++;
      if (t < ctx.currentTime - 0.05) continue;
      this.midiEvent(e, t);
    }
  }

  private midiEvent(e: MidiEvent, t: number) {
    const ctx = this.ctx!;
    const key = `${e.ch}:${e.a}`;
    if (e.type === 'prog') { this.programs[e.ch] = e.a; return; }
    if (e.type === 'ctrl') { if (e.a === 7) this.chanVol[e.ch] = e.b / 127; return; }
    if (e.type === 'off') {
      const v = this.voices.get(key);
      if (v) { v.gain.gain.setTargetAtTime(0, t, 0.08); v.osc.stop(t + 0.5); this.voices.delete(key); }
      return;
    }
    if (e.type !== 'on') return;
    const vel = (e.b / 127) * this.chanVol[e.ch];
    if (e.ch === 9) { this.drum(e.a, vel, t); return; }
    const old = this.voices.get(key);
    if (old) { old.gain.gain.setTargetAtTime(0, t, 0.02); old.osc.stop(t + 0.1); }
    const prog = this.programs[e.ch];
    const osc = ctx.createOscillator();
    osc.type = prog < 8 ? 'triangle' : prog < 32 ? 'square' : prog < 40 ? 'sawtooth' : prog < 56 ? 'sawtooth' : prog < 80 ? 'square' : 'triangle';
    osc.frequency.value = 440 * Math.pow(2, (e.a - 69) / 12);
    const filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = prog >= 32 && prog < 40 ? 600 : 2400;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(vel * 0.5, t + 0.01);
    gain.gain.setTargetAtTime(vel * 0.32, t + 0.02, 0.3);
    osc.connect(filt).connect(gain).connect(this.musicBus);
    osc.start(t);
    osc.stop(t + 8);
    this.voices.set(key, { osc, gain });
  }

  private drum(note: number, vel: number, t: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    if (note === 35 || note === 36) {
      const o = ctx.createOscillator(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
      g.gain.setValueAtTime(vel, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      o.connect(g).connect(this.musicBus); o.start(t); o.stop(t + 0.3);
      return;
    }
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    const hat = note === 42 || note === 44 || note === 46 || note >= 49;
    f.type = hat ? 'highpass' : 'bandpass'; f.frequency.value = hat ? 7000 : 1800;
    const len = note === 46 || note >= 49 ? 0.3 : hat ? 0.05 : 0.15;
    g.gain.setValueAtTime(vel * 0.6, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    src.connect(f).connect(g).connect(this.musicBus); src.start(t); src.stop(t + len + 0.05);
  }
}
