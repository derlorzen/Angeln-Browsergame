import { RULES } from '../data/defs';
import type { ClientState, CBuilding } from '../game/client';
import { isWater, terrainWalkable, T } from '../sim/map';
import { playerColor, type BaseRenderer } from './view';
import { getArtStyle } from './artstyles';
import { buildingSprite, buildingVariant } from './sprites';
import { townProp } from './town';

interface Journey {
  ship: boolean;
  origin: number;
  tiles: number[];
  start: number;
}

/** Nur bekannte Kacheln verwenden, auch im Mehrspieler. Vier Nachbarn verhindern Abkürzungen durch Land. */
export function tradePath(c: ClientState, origin: CBuilding, ship: boolean): number[] {
  const { w, h, terrain } = c.map;
  const own = [...c.buildings.values()].filter(b => b.b && b.o === c.me && b.i !== origin.i);
  const target = ship ? own.find(b => b.t === 'markt') ?? own.find(b => b.t === 'raeucherei')
    : own.find(b => c.bdl(b).process?.output.waren || c.bdl(b).produce?.res === 'waren');
  const end = target ?? own.find(b => b.t === 'dorfzentrum');
  const { w: bw, h: bh } = c.bdl(origin);
  const near = (x: number, y: number) => Math.abs(x - endX) + Math.abs(y - endY);
  const endX = (end?.x ?? origin.x) + 1, endY = (end?.y ?? origin.y) + 1;
  const open = (i: number) => c.vis[i] && !c.occ[i] && (ship ? isWater(terrain[i]) :
    terrainWalkable(terrain[i]) && terrain[i] !== T.WATT && !c.trees[i]);
  const roots: number[] = [];
  for (let y = origin.y - 1; y <= origin.y + bh; y++)
    for (let x = origin.x - 1; x <= origin.x + bw; x++)
      if (x >= 0 && x < w && y >= 0 && y < h && open(y * w + x)) roots.push(y * w + x);
  if (!roots.length || (!ship && !end)) return [];
  const dist = (i: number) => near(i % w, Math.floor(i / w));
  roots.sort((a, b) => dist(a) - dist(b));
  const queue = ship ? [roots[0]] : roots.slice();
  const parent = new Map<number, number>(queue.map(i => [i, -1]));
  let best = -1, score = Infinity;
  for (let j = 0; j < queue.length && j < 2200; j++) {
    const i = queue[j], x = i % w, y = Math.floor(i / w);
    const length = Math.abs(x - roots[0] % w) + Math.abs(y - Math.floor(roots[0] / w));
    if (ship && length > 14) continue;
    const neighbours = [x ? i - 1 : -1, x + 1 < w ? i + 1 : -1, i - w, i + w];
    const landing = neighbours.some(n => c.vis[n] && !isWater(terrain[n]));
    if (!ship && end && neighbours.some(n => c.occ[n] === end.i) && parent.get(i) !== -1) {
      best = i;
      break;
    }
    if (ship && length >= 2 && landing) {
      const value = dist(i) - .8 * length;
      if (value < score) { best = i; score = value; }
    }
    for (const n of neighbours) if (!parent.has(n) && open(n)) {
      parent.set(n, i);
      queue.push(n);
    }
  }
  if (best < 0) return [];
  const tiles = [];
  for (let i = best; i !== -1; i = parent.get(i)!) tiles.push(i);
  // Fuhrwerke kommen vom Lieferanten, Kutter kehren nach der Fahrt zum Anleger zurück.
  return ship ? [...tiles.slice(1).reverse(), ...tiles] : tiles;
}

export class Routes {
  journeys: Journey[] = [];
  private scanned = -1;
  private vehicle?: CanvasRenderingContext2D;

  // Die Handelswege liegen auf einer eigenen Ebene über der Karte. Den
  // Transport separat maskieren, damit weder Dach noch Turm durchscheinen.
  private transportLayer(): CanvasRenderingContext2D {
    if (!this.vehicle) {
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 96;
      this.vehicle = canvas.getContext('2d')!;
    }
    const ctx = this.vehicle;
    ctx.setTransform(2, 0, 0, 2, 64, 80);
    ctx.clearRect(-32, -40, 64, 48);
    return ctx;
  }

  private occlude(ctx: CanvasRenderingContext2D, c: ClientState, r: BaseRenderer, x: number, y: number) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    for (const b of c.buildings.values()) {
      if (!b.b || b.ghost) continue;
      const [sx, sy] = r.toScreen(b.x, b.y);
      const dx = (sx - x) / r.cam.z, dy = (sy - y) / r.cam.z;
      // Größen in logischen Pixeln, Tiefe wie bei der Objektsortierung.
      if (Math.abs(dx) > 144 || dy > 116 || dy + 16 * c.bdl(b).w <= 0) continue;
      const spr = buildingSprite(b.t, playerColor(c, b.o), c.arch(b.o), c.age(b.o), buildingVariant(b.t, b.x, b.y));
      ctx.drawImage(spr.c, dx - spr.ax, dy - spr.ay, spr.c.width / 2, spr.c.height / 2);
    }
    ctx.restore();
  }

  dispatch(c: ClientState, b: CBuilding, ship = false) {
    if (this.journeys.length >= 16 || b.o !== c.me || !b.b ||
      this.journeys.some(j => j.origin === b.i && (ship || c.tick - j.start < 30))) return;
    const tiles = tradePath(c, b, ship);
    if (tiles.length > 1) this.journeys.push({ ship, origin: b.i, tiles, start: c.tick });
  }

  draw(g: CanvasRenderingContext2D, c: ClientState, r: BaseRenderer, time: number, selected: Set<number>) {
    const scan = Math.floor(c.tick / 40);
    if (scan !== this.scanned) {
      this.scanned = scan;
      for (const b of c.buildings.values())
        if (b.o === c.me && b.ac && c.bdl(b).produce?.res === 'fisch') this.dispatch(c, b, true);
    }
    const w = c.map.w;
    const at = (i: number) => r.toScreen(i % w + .5, Math.floor(i / w) + .5);
    this.journeys = this.journeys.filter(({ ship, origin, tiles, start }) => {
      const p = Math.max(0, time - start / RULES.tickRate) * (ship ? 1.05 : 1.45);
      const n = Math.floor(p);
      if (n >= tiles.length - 1 || !c.buildings.has(origin)) return false;
      const a = tiles[n], b = tiles[n + 1];
      if (!c.vis[a] || !c.vis[b] || c.occ[b] || c.trees[b]) return false;
      if (selected.has(origin)) {
        g.save();
        g.strokeStyle = ship ? '#e5faffac' : '#ffe4a0ce';
        g.setLineDash([4, 5]);
        g.lineWidth = 2;
        g.beginPath();
        for (const tile of tiles) g.lineTo(...at(tile));
        g.stroke();
        g.restore();
      }
      const [x, y] = at(a), [ex, ey] = at(b);
      if (x < -65 || x > r.vw + 65 || y < 0 || y > r.vh + 60) return true;
      const px = x + (ex - x) * (p - n), py = y + (ey - y) * (p - n);
      const ctx = getArtStyle() === 'modern' ? this.transportLayer() : g;
      ctx.save();
      if (ctx === g) {
        ctx.translate(px, py);
        ctx.scale(r.cam.z, r.cam.z);
      }
      ctx.scale(Math.sign(ex - x), 1);
      ctx.fillStyle = '#17262666';
      ctx.beginPath();
      ctx.ellipse(0, 0, 17, 5, 0, 0, 2 * Math.PI);
      ctx.fill();
      if (ship) drawBoat(ctx, time);
      else {
        ctx.translate(0, Math.sin(p * 14) * .55);
        townProp(ctx, 'cart', 0, 2, 20);
        ctx.fillStyle = '#dca459';
        ctx.strokeStyle = '#54371e';
        ctx.fillRect(-7, -18, 12, 8);
        ctx.strokeRect(-7, -18, 12, 8);
        ctx.fillStyle = '#754c27';
        ctx.fillRect(-2, -18, 2, 8);
      }
      ctx.restore();

      if (ctx !== g) {
        this.occlude(ctx, c, r, px, py);
        const z = r.cam.z;
        g.drawImage(ctx.canvas, px - 32 * z, py - 40 * z, 64 * z, 48 * z);
      }
      return true;
    });
  }
}

function drawBoat(g: CanvasRenderingContext2D, time: number) {
  g.strokeStyle = '#d5fcf6ab';
  g.beginPath();
  g.moveTo(-26, 4);
  g.lineTo(13, 0);
  g.lineTo(-27, -4);
  g.stroke();
  g.translate(0, .85 * Math.sin(time * 3));
  g.rotate(.055 * Math.sin(time * 2));
  g.fillStyle = '#713a20';
  g.strokeStyle = '#39261c';
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(-16, -6);
  g.quadraticCurveTo(0, -3, 17, -8);
  g.lineTo(11, 0);
  g.lineTo(-11, 0);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = '#422f21';
  g.fillRect(-2, -33, 2, 28);
  g.fillStyle = '#e9d8b0';
  g.beginPath();
  g.moveTo(0, -31);
  g.quadraticCurveTo(11, -23, 14, -11);
  g.lineTo(0, -9);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = '#b3452a';
  g.fillRect(-11, -33, 9, 4);
}
