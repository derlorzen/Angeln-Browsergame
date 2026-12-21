import { sound } from '../audio/sound';
import { RULES } from '../data/defs';
import type { ClientState } from '../game/client';
import { isWater } from '../sim/map';
import { Routes } from './routes';
import type { BaseRenderer } from './view';

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const key = 'angeln-küste-v1';

export function climate(seconds: number, seed: number) {
  const hour = (8 + seconds / 20) % 24;
  const sun = Math.sin((hour - 6) * Math.PI / 12);
  const night = clamp(.4 - sun * 1.8);
  const warm = clamp(1 - Math.abs(sun - .14) * 2.4);
  const period = Math.floor(seconds / 75);
  const phase = seconds % 75;
  const strength = clamp(Math.min(phase, 75 - phase) / 12);
  const kind = period % 3 === 0 ? 0 : Math.abs(seed % 2) ? 3 - period % 3 : period % 3;
  const rain = kind === 1 ? strength : 0;
  const mist = kind === 2 ? strength : 0;
  const name = rain ? 'Regen' : mist ? 'Seenebel' : 'Klar';
  return { hour, night, warm, rain, mist, name };
}

export class Coast {
  readonly routes = new Routes();
  private canvas = document.createElement('canvas');
  private g = this.canvas.getContext('2d')!;
  private last = -Infinity;
  private lastSound = -Infinity;
  private reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  weather = true;
  ambient = true;
  label = '';

  constructor(view: HTMLCanvasElement) {
    this.canvas.className = 'coast';
    this.canvas.setAttribute('aria-hidden', 'true');
    view.after(this.canvas);
    try {
      const o = JSON.parse(localStorage.getItem(key) ?? '{}');
      this.weather = o.weather !== false;
      this.ambient = o.ambient !== false;
    } catch { /* Standardwerte */ }
  }

  toggle(option: 'weather' | 'ambient') {
    this[option] = !this[option];
    this.lastSound = -Infinity;
    try { localStorage.setItem(key, JSON.stringify({ weather: this.weather, ambient: this.ambient })); } catch { /* Sitzung */ }
  }

  destroy() {
    this.canvas.remove();
    sound.stopAmbience();
  }

  draw(c: ClientState, r: BaseRenderer, now: number, paused: boolean, selected: Set<number>) {
    if (now - this.last < 30) return;
    this.last = now;
    const { vw: w, vh: h } = r;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const g = this.g;
    g.clearRect(0, 0, w, h);
    const time = c.tick / RULES.tickRate + (paused ? 0 : Math.min(.1, Math.max(0, now - c.snapTime) / 1000));
    const { hour, night, warm, rain, mist, name } = climate(time, c.map.seed);
    this.label = this.weather ? Math.floor(hour) + ' Uhr · ' + name : 'Tageslicht';
    this.routes.draw(g, c, r, time, selected);
    if (this.weather) {
      g.fillStyle = `rgba(255,157,72,${warm * .15})`;
      if (warm) g.fillRect(0, 0, w, h);
      if (night || rain) {
        g.fillStyle = `rgba(12,28,69,${night * .37 + rain * .115})`;
        g.fillRect(0, 0, w, h);
      }
      if (mist) {
        const x = w * (.5 + (this.reduced ? 0 : .35 * Math.sin(time / 19)));
        const fog = g.createRadialGradient(x, h / 2, 0, x, h / 2, w * .72);
        fog.addColorStop(0, `rgba(215,232,225,${mist * .24})`);
        fog.addColorStop(1, `rgba(201,218,216,${mist * .045})`);
        g.fillStyle = fog;
        g.fillRect(0, 0, w, h);
      }
      if (rain && !this.reduced) {
        g.strokeStyle = `rgba(211,235,248,${rain * .39})`;
        g.beginPath();
        for (let i = 0; i < Math.min(260, w * h / 4200); i++) {
          const x = ((i * 193.1 - time * 107) % w + w) % w;
          const y = (i * 97.3 + time * (375 + i % 7 * 33)) % h;
          g.moveTo(x, y);
          g.lineTo(x - 2, y + 9);
        }
        g.stroke();
      }
    }
    const mix = now - this.lastSound > 350;
    let homes = false;
    if (mix || (night && this.weather)) for (const b of c.buildings.values()) {
      if (!b.b || b.ghost || b.o < 0 || !c.vis[b.y * c.map.w + b.x]) continue;
      const def = c.bd(b.o, b.t);
      const [x, y] = r.toScreen(b.x + def.w * .69, b.y + def.h * .76);
      if (x < 0 || x > w || y < r.playTop || y > (r.playBottom ?? h)) continue;
      homes = true;
      if (!night || !this.weather) break;
      const cy = y - r.cam.z * 14;
      const glow = g.createRadialGradient(x, cy, 0, x, cy, 22 * r.cam.z);
      glow.addColorStop(0, `rgba(255,218,124,${night * .82})`);
      glow.addColorStop(1, 'rgba(255,157,51,0)');
      g.fillStyle = glow;
      g.fillRect(x - 24 * r.cam.z, cy - 24 * r.cam.z, 48 * r.cam.z, 48 * r.cam.z);
    }
    if (mix) {
      this.lastSound = now;
      let water = 0;
      for (let y = 1; y <= 6; y++) for (let x = 1; x <= 8; x++) {
        const [tx, ty] = r.toTile(w * x / 9, r.playTop + ((r.playBottom ?? h) - r.playTop) * y / 7);
        const i = Math.floor(ty) * c.map.w + Math.floor(tx);
        if (tx >= 0 && tx < c.map.w && c.vis[i] && isWater(c.map.terrain[i])) water++;
      }
      sound.landscape(this.ambient && !paused && !document.hidden, clamp(water / 14), homes, this.weather ? rain : 0, this.weather ? night : 0);
    }
  }
}
