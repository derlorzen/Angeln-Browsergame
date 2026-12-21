/** Läuft nur während einer Partie. Das Meer ist ein gefiltertes Rauschband mit langsamem Wellengang. */
export class Ambience {
  private bus: GainNode;
  private surf: GainNode;
  private noise: AudioBufferSourceNode;
  private filter: BiquadFilterNode;
  private village: AudioBuffer[] = [];
  private nextBird = 0;
  private nextVillage = 0;

  constructor(private ctx: AudioContext, master: GainNode) {
    this.bus = ctx.createGain();
    this.bus.connect(master);
    this.surf = ctx.createGain();
    this.surf.gain.value = 0;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.noise = ctx.createBufferSource();
    const buf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const samples = buf.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    this.noise.buffer = buf;
    this.noise.loop = true;
    this.noise.connect(this.filter).connect(this.surf).connect(this.bus);
    this.noise.start();
    for (const name of ['creak1', 'metalPot1', 'doorOpen_1']) {
      void fetch('./kenney/audio/' + name + '.ogg')
        .then(async r => { if (r.ok) this.village.push(await ctx.decodeAudioData(await r.arrayBuffer())); })
        .catch(() => { /* Wasser und Möwen bleiben auch ohne Ogg erhalten. */ });
    }
  }

  update(active: boolean, water: number, homes: boolean, rain: number, night: number) {
    const c = this.ctx, t = c.currentTime;
    this.bus.gain.setTargetAtTime(active ? 1 : 0, t, .04);
    if (!active) return;
    const wave = .72 + .2 * Math.sin(t * 1.21) + .08 * Math.cos(t * 2.8);
    this.filter.frequency.setTargetAtTime(600 + wave * 760 + rain * 2400, t, .5);
    this.surf.gain.setTargetAtTime(.23 * wave * water + .09 * rain, t, .6);
    if (water > .14 && t > this.nextBird && night < .35) {
      this.nextBird = t + 17 + Math.random() * 21;
      for (const delay of [0, .37]) {
        const at = t + delay;
        const bird = c.createOscillator(), gain = c.createGain();
        bird.frequency.setValueAtTime(780, at);
        bird.frequency.exponentialRampToValueAtTime(1330 - delay * 310, at + .07);
        bird.frequency.exponentialRampToValueAtTime(580, at + .31);
        gain.gain.setValueAtTime(.0001, at);
        gain.gain.exponentialRampToValueAtTime(.022 * water, at + .07);
        gain.gain.exponentialRampToValueAtTime(.0001, at + .32);
        bird.connect(gain).connect(this.bus);
        bird.start(at);
        bird.stop(at + .33);
      }
    }
    if (homes && this.village.length && t > this.nextVillage && night < .65) {
      this.nextVillage = t + 8 + Math.random() * 14;
      const source = c.createBufferSource(), gain = c.createGain();
      source.buffer = this.village[Math.floor(Math.random() * this.village.length)];
      gain.gain.value = .105;
      source.connect(gain).connect(this.bus);
      source.start();
    }
  }

  destroy() {
    this.noise.stop();
    this.bus.disconnect();
  }
}
