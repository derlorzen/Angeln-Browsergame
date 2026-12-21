import { Ambience } from './ambience';
// WebAudio mit lokalen Kenney-Samples und synthetischen Klängen als Rückfall.
type SoundName =
  | 'page' | 'click' | 'chop' | 'build' | 'built' | 'hit' | 'shot' | 'die' | 'alarm' | 'trained' | 'error' | 'coin' | 'win' | 'lose'
  | 'select' | 'order' | 'discover' | 'musket' | 'cannon' | 'laser' | 'age';

// Kleine Ereignisse bleiben deutlich leiser als Warnungen und Abschlussmeldungen.
const samples: Partial<Record<SoundName, [string, number]>> = {
  click: ['click_003', .32], select: ['select_002', .28], error: ['error_003', .28],
  built: ['confirmation_001', .4], page: ['bookFlip1', .4], coin: ['handleCoins', .44],
  build: ['bookPlace1', .38], order: ['footstep01', .36], chop: ['chop', .23],
  hit: ['metalLatch', .2], shot: ['knifeSlice', .2], trained: ['drawKnife1', .34],
};
const audioKey = 'angeln-audio-v1';

export class Sound {
  private buffers = new Map<SoundName, AudioBuffer>();
  private loading = false;

  constructor() {
    try {
      const prefs = JSON.parse(localStorage.getItem(audioKey) ?? '{}');
      if (Number.isFinite(prefs.volume)) this.volume = Math.max(0, Math.min(1, prefs.volume));
      this.muted = prefs.muted === true;
    } catch { /* Auch ohne lokalen Speicher spielbar. */ }
  }

  private prepare(c: AudioContext): void {
    if (this.loading || this.muted || !this.volume) return;
    this.loading = true;
    for (const [key, [file]] of Object.entries(samples)) {
      void fetch(`./kenney/audio/${file}.ogg`).then(async (response) => {
        if (response.ok) this.buffers.set(key as SoundName, await c.decodeAudioData(await response.arrayBuffer()));
      }).catch(() => { /* z. B. Safari ohne Ogg-Unterstützung: Synthese bleibt verfügbar. */ });
    }
  }

  private save(): void {
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
    try {
      localStorage.setItem(audioKey, JSON.stringify({ volume: this.volume, muted: this.muted }));
    } catch { /* Die aktuelle Partie behält die Einstellung. */ }
  }

  setVolume(volume: number): void {
    if (!Number.isFinite(volume)) return;
    this.volume = Math.min(1, Math.max(0, volume));
    this.muted = this.volume === 0;
    this.save();
  }

  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private last = new Map<SoundName, number>();
  muted = false;
  volume = 0.5;

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 0.5;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch {
      this.ctx = null;
    }
    return this.ctx;
  }

  private ambient?: Ambience;
  landscape(active: boolean, water: number, homes: boolean, rain: number, night: number) {
    const enabled = active && !this.muted && !!this.volume;
    if (enabled && this.ctx?.state === 'running' && this.master) this.ambient ??= new Ambience(this.ctx, this.master);
    this.ambient?.update(enabled, water, homes, rain, night);
  }

  stopAmbience() {
    this.ambient?.destroy();
    this.ambient = undefined;
  }

  unlock(): void {
    const c = this.ensure();
    if (!c) return;
    if (c.state === 'suspended') void c.resume().catch(() => {});
    this.prepare(c);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (!m && !this.volume) this.volume = .5;
    this.save();
    if (!m) this.unlock();
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, when = 0, slide = 0): void {
    const c = this.ctx!;
    const t = c.currentTime + when;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private burst(dur: number, freq: number, q: number, vol: number, when = 0): void {
    const c = this.ctx!;
    const t = c.currentTime + when;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master!);
    s.start(t);
    s.stop(t + dur + 0.02);
  }

  play(name: SoundName, minGapMs = 60): void {
    if (this.muted || !this.volume) return;
    const c = this.ensure();
    if (!c || c.state !== 'running') return;
    const now = performance.now();
    if (now - (this.last.get(name) ?? 0) < minGapMs) return;
    this.last.set(name, now);
    const clip = this.buffers.get(name);
    if (clip) {
      const source = c.createBufferSource();
      source.buffer = clip;
      const gain = c.createGain();
      gain.gain.value = samples[name]![1];
      source.connect(gain).connect(this.master!);
      source.start();
      return;
    }
    switch (name) {
      case 'page': this.burst(.15, 1100, 1, .12); break;
      case 'click': this.tone(660, 0.05, 'square', 0.05); break;
      case 'select': this.tone(520, 0.06, 'triangle', 0.08); this.tone(780, 0.06, 'triangle', 0.06, 0.05); break;
      case 'order': this.tone(440, 0.07, 'triangle', 0.08); break;
      case 'chop': this.burst(0.08, 1800, 3, 0.25); this.tone(180, 0.06, 'square', 0.05); break;
      case 'build': this.burst(0.05, 2500, 6, 0.2); this.tone(300, 0.05, 'square', 0.04); break;
      case 'built': [523, 659, 784].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.1, i * 0.09)); break;
      case 'hit': this.burst(0.09, 3200, 8, 0.25); this.tone(900, 0.05, 'sawtooth', 0.03, 0, -400); break;
      case 'shot': this.burst(0.14, 900, 1.5, 0.18); break;
      case 'musket': this.burst(0.35, 300, 0.7, 0.45); this.tone(90, 0.25, 'sawtooth', 0.12, 0, -50); break;
      case 'cannon': this.burst(0.5, 160, 0.5, 0.55); this.tone(60, 0.4, 'sawtooth', 0.14, 0, -30); break;
      case 'laser': this.tone(1400, 0.16, 'sine', 0.06, 0, -1100); this.tone(2100, 0.08, 'square', 0.02); break;
      case 'age': [262, 330, 392, 523, 659, 784].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.09, i * 0.13)); break;
      case 'die': this.tone(220, 0.35, 'sawtooth', 0.06, 0, -150); break;
      case 'alarm': [0, 0.25, 0.5].forEach((d) => this.tone(330, 0.2, 'sawtooth', 0.07, d, 60)); break;
      case 'trained': this.tone(392, 0.1, 'triangle', 0.08); this.tone(587, 0.15, 'triangle', 0.08, 0.1); break;
      case 'error': this.tone(180, 0.15, 'square', 0.06); this.tone(140, 0.18, 'square', 0.05, 0.12); break;
      case 'coin': this.tone(1320, 0.08, 'square', 0.04); this.tone(1760, 0.12, 'square', 0.04, 0.07); break;
      case 'discover': [440, 554, 659, 880].forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.08, i * 0.12)); break;
      case 'win': [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.4, 'triangle', 0.1, i * 0.18)); break;
      case 'lose': [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.45, 'sawtooth', 0.06, i * 0.25)); break;
    }
  }
}

export const sound = new Sound();
