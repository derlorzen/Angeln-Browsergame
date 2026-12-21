// Bäume nach Arten: Buche, Eiche, Birke, Kiefer, Fichte, Kopfweide, Obstbaum und Erle – je in drei Wuchsformen.
// Gemalt mit Licht von links oben (helle Kronenseite, dunkle Unterseite), Rinde je Art und weichem Schlagschatten.
// Welche Art wo wächst, ergibt sich aus dem Standort (Ufer, Heide/Moor, Waldbestand, Einzelbaum).
import type { GameMap } from '../sim/map';
import { T, isWater } from '../sim/map';
import { S, canvas, shade, type Ctx } from './draw';
import { getArtStyle, tagArtCanvas } from './artstyles';
import { fbm, hash3 } from './noise';
import type { Sprite } from './sprites';

import { modernTree, TREE_SPECIES } from './modern';
export { TREE_SPECIES };
export type TreeSpecies = (typeof TREE_SPECIES)[number];
export const TREE_FORMS = 3;

const rnd = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
};

function groundShadow(g: Ctx, bx: number, by: number, rx: number, ry: number): void {
  // Licht von links oben: Schatten fällt nach rechts hinten
  const gr = g.createRadialGradient(bx + rx * 0.45, by - ry * 0.2, 1, bx + rx * 0.45, by - ry * 0.2, rx);
  gr.addColorStop(0, 'rgba(18,28,10,0.42)');
  gr.addColorStop(0.7, 'rgba(18,28,10,0.22)');
  gr.addColorStop(1, 'rgba(18,28,10,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.ellipse(bx + rx * 0.45, by - ry * 0.2, rx, ry, -0.12, 0, Math.PI * 2);
  g.fill();
}

type Bark = 'glatt' | 'rau' | 'birke' | 'kiefer';
function trunk(g: Ctx, bx: number, by: number, w0: number, w1: number, h: number, col: string, bark: Bark, r: () => number): void {
  const gr = g.createLinearGradient(bx - w0, 0, bx + w0, 0);
  gr.addColorStop(0, shade(col, 0.22));
  gr.addColorStop(0.45, col);
  gr.addColorStop(1, shade(col, -0.45));
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(bx - w0 - 1.5, by + 1); // Stammfuß leicht ausgestellt
  g.quadraticCurveTo(bx - w0, by - h * 0.3, bx - w1, by - h);
  g.lineTo(bx + w1, by - h);
  g.quadraticCurveTo(bx + w0, by - h * 0.3, bx + w0 + 1.5, by + 1);
  g.closePath();
  g.fill();
  if (bark === 'birke') {
    for (let k = 0; k < 9; k++) {
      const y = by - r() * h;
      g.fillStyle = 'rgba(30,28,26,0.85)';
      g.fillRect(bx - w0 + r() * w0, y, 1.5 + r() * 3, 1.2);
    }
  } else if (bark === 'rau' || bark === 'kiefer') {
    g.strokeStyle = bark === 'kiefer' ? 'rgba(90,40,20,0.5)' : 'rgba(30,20,12,0.45)';
    g.lineWidth = 0.8;
    for (let k = 0; k < 6; k++) {
      const x = bx + (r() - 0.5) * w0 * 1.4, y = by - r() * h * 0.9;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (r() - 0.5), y - 4 - r() * 5);
      g.stroke();
    }
  }
}

function branch(g: Ctx, x0: number, y0: number, x1: number, y1: number, w: number, col: string): void {
  g.strokeStyle = col;
  g.lineWidth = w;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x0, y0);
  g.quadraticCurveTo((x0 + x1) / 2 + (x1 - x0) * 0.1, (y0 + y1) / 2 - 3, x1, y1);
  g.stroke();
}

/** Ein Laubbüschel: Schattenkern, Mittelton, Lichtkante; light −1 (Schatten) … +1 (Licht). */
function clump(g: Ctx, x: number, y: number, rr: number, col: string, light: number, r: () => number, leafy = true): void {
  g.fillStyle = shade(col, -0.26 + light * 0.08);
  g.beginPath();
  g.ellipse(x + rr * 0.1, y + rr * 0.14, rr, rr * 0.86, 0, 0, Math.PI * 2);
  g.fill();
  const gr = g.createRadialGradient(x - rr * 0.35, y - rr * 0.4, rr * 0.1, x, y, rr * 1.05);
  gr.addColorStop(0, shade(col, 0.18 + light * 0.2));
  gr.addColorStop(0.65, shade(col, light * 0.1));
  gr.addColorStop(1, shade(col, -0.22 + light * 0.08));
  g.fillStyle = gr;
  g.beginPath();
  g.ellipse(x - rr * 0.05, y - rr * 0.06, rr * 0.92, rr * 0.8, 0, 0, Math.PI * 2);
  g.fill();
  if (!leafy) return;
  // Blattzeichnung: kleine Lichttupfer oben links, Schattentupfer unten rechts
  for (let k = 0; k < rr * 1.4; k++) {
    const a = r() * Math.PI * 2, d = r() * rr * 0.85;
    const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d * 0.8;
    const up = Math.cos(a) < 0 && Math.sin(a) < 0;
    g.fillStyle = up ? shade(col, 0.4 + light * 0.15) : shade(col, -0.35);
    g.fillRect(px, py, 1.6, 1.3);
  }
}

/** Krone aus vielen Büscheln innerhalb einer Ellipse, von hinten oben nach vorne unten gezeichnet. */
function crown(g: Ctx, cx: number, cy: number, rx: number, ry: number, col: string, r: () => number, n: number, size: number): void {
  const pts: [number, number, number][] = [];
  for (let k = 0; k < n * 1.5; k++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r());
    pts.push([cx + Math.cos(a) * d * rx, cy + Math.sin(a) * d * ry, size * (0.55 + r() * 0.4)]);
  }
  pts.sort((a, b) => a[1] - b[1]);
  for (const [x, y, rr] of pts) {
    // Licht: links oben hell, rechts unten dunkel
    const light = -((x - cx) / rx) * 0.5 - ((y - cy) / ry) * 0.7;
    clump(g, x, y, rr, col, Math.max(-1, Math.min(1, light)), r);
  }
}

function makeTree(sp: TreeSpecies, form: number): Sprite {
  const r = rnd(1000 + TREE_SPECIES.indexOf(sp) * 37 + form * 11);
  const scale = 0.88 + form * 0.1 + r() * 0.06;
  const dims: Record<TreeSpecies, [number, number]> = {
    buche: [86, 100], eiche: [94, 96], birke: [60, 100], kiefer: [72, 110], fichte: [62, 110], weide: [66, 74], obst: [64, 70], erle: [66, 96],
  };
  const [w1, h1] = dims[sp];
  const w = Math.round(w1 * S), h = Math.round(h1 * S);
  const [c, g] = canvas(w, h);
  const bx = w / 2, by = h - 8 * S;
  g.save();
  g.translate(bx, by);
  g.scale(scale, scale);
  g.translate(-bx, -by);
  const X = (v: number) => bx + v * S, Y = (v: number) => by - v * S; // Maße in 1x-Pixeln ab Stammfuß
  switch (sp) {
    case 'buche': {
      groundShadow(g, bx, by, 30 * S, 9 * S);
      trunk(g, bx, by, 2.6 * S, 1.8 * S, 30 * S, '#8b8a7f', 'glatt', r);
      branch(g, X(0), Y(24), X(-9), Y(36), 2.4, '#6f6e64');
      branch(g, X(0), Y(26), X(8), Y(38), 2.4, '#6f6e64');
      crown(g, X(0), Y(48), 25 * S, 19 * S, form === 2 ? '#56803a' : '#4a7832', r, 30, 9 * S);
      break;
    }
    case 'eiche': {
      groundShadow(g, bx, by, 34 * S, 10 * S);
      trunk(g, bx, by, 3.6 * S, 2.6 * S, 26 * S, '#5d4632', 'rau', r);
      for (const [dx, dy] of [[-14, 34], [13, 36], [-3, 40]]) branch(g, X(0), Y(22), X(dx), Y(dy), 3.2, '#4f3b2a');
      // mehrere Teilkronen: knorrig und unregelmäßig
      const col = form === 1 ? '#3e6a2b' : '#456f2e';
      crown(g, X(-12), Y(44), 15 * S, 11 * S, col, r, 12, 8 * S);
      crown(g, X(12), Y(46), 15 * S, 12 * S, col, r, 12, 8 * S);
      crown(g, X(0), Y(54), 16 * S, 11 * S, col, r, 13, 8.5 * S);
      break;
    }
    case 'birke': {
      groundShadow(g, bx, by, 18 * S, 6 * S);
      trunk(g, bx, by, 1.8 * S, 1.1 * S, 52 * S, '#ece9df', 'birke', r);
      branch(g, X(0), Y(40), X(-6), Y(52), 1.2, '#4a4640');
      branch(g, X(0), Y(44), X(6), Y(58), 1.2, '#4a4640');
      // lockere, hängende Krone mit Lücken
      const pts: [number, number][] = [];
      for (let k = 0; k < 22; k++) pts.push([X((r() - 0.5) * 24), Y(44 + r() * 30)]);
      pts.sort((a, b) => a[1] - b[1]);
      for (const [x, y] of pts) clump(g, x, y, (4 + r() * 3) * S, '#7aa548', (bx - x) / (14 * S) * 0.5 + 0.2, r);
      break;
    }
    case 'kiefer': {
      groundShadow(g, bx, by, 24 * S, 7 * S);
      trunk(g, bx, by, 2.4 * S, 1.5 * S, 64 * S, '#94603f', 'kiefer', r);
      branch(g, X(0), Y(56), X(-12), Y(66), 1.8, '#6b3f25');
      branch(g, X(0), Y(60), X(11), Y(70), 1.8, '#6b3f25');
      // flache, büschelige Schirmkrone
      for (const [dx, dy, rx] of [[-13, 64, 12], [12, 68, 13], [0, 77, 15], [-5, 71, 10]] as const)
        crown(g, X(dx), Y(dy), rx * S, 6.5 * S, '#3f5e36', r, 9, 6 * S);
      break;
    }
    case 'fichte': {
      groundShadow(g, bx, by, 20 * S, 7 * S);
      trunk(g, bx, by, 2 * S, 1 * S, 16 * S, '#5a4230', 'rau', r);
      // gestufte Kegel von unten nach oben
      const layers = 6;
      for (let k = 0; k < layers; k++) {
        const t = k / layers;
        const yb = Y(12 + t * 66), wid = (20 - t * 16) * S, ht = 22 * S;
        g.fillStyle = shade('#2f5130', -0.3);
        g.beginPath();
        g.moveTo(bx - wid - 2, yb + 3);
        g.lineTo(bx, yb - ht);
        g.lineTo(bx + wid + 2, yb + 3);
        g.quadraticCurveTo(bx, yb - 3, bx - wid - 2, yb + 3);
        g.fill();
        const gr = g.createLinearGradient(bx - wid, 0, bx + wid, 0);
        gr.addColorStop(0, shade('#355a33', 0.25));
        gr.addColorStop(0.5, '#2f5130');
        gr.addColorStop(1, shade('#2f5130', -0.4));
        g.fillStyle = gr;
        g.beginPath();
        g.moveTo(bx - wid, yb);
        g.lineTo(bx, yb - ht);
        g.lineTo(bx + wid, yb);
        g.quadraticCurveTo(bx, yb - 5, bx - wid, yb);
        g.fill();
        for (let n = 0; n < 10; n++) {
          g.fillStyle = 'rgba(150,190,130,0.35)';
          g.fillRect(bx - wid * 0.8 + r() * wid * 0.9, yb - r() * ht * 0.6, 1.5, 1.2);
        }
      }
      break;
    }
    case 'weide': {
      // Kopfweide: kurzer dicker Stamm mit knorrigem Kopf und vielen aufrechten Ruten
      groundShadow(g, bx, by, 22 * S, 7 * S);
      trunk(g, bx, by, 4.5 * S, 4 * S, 20 * S, '#6b5a48', 'rau', r);
      g.fillStyle = '#5a4a3a';
      g.beginPath();
      g.ellipse(bx, Y(21), 6.5 * S, 3.5 * S, 0, 0, Math.PI * 2);
      g.fill();
      for (let k = 0; k < 26; k++) {
        const x0 = bx + (r() - 0.5) * 9 * S, ang = (r() - 0.5) * 1.1, len = (18 + r() * 16) * S;
        const x1 = x0 + Math.sin(ang) * len, y1 = Y(21) - Math.cos(ang) * len;
        g.strokeStyle = r() < 0.5 ? '#7a6a44' : '#6a5a3a';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(x0, Y(22));
        g.quadraticCurveTo(x0 + (x1 - x0) * 0.3, y1 + len * 0.3, x1, y1);
        g.stroke();
        for (let l = 0; l < 12; l++) {
          const t = 0.25 + r() * 0.75;
          const lx = x0 + (x1 - x0) * t + (r() - 0.5) * 4, ly = Y(22) + (y1 - Y(22)) * t;
          // silbrig-grüne Weidenblätter, links heller
          g.fillStyle = r() < 0.45 ? (lx < bx ? '#b9cfa0' : '#a3bb89') : '#7a9862';
          g.beginPath();
          g.ellipse(lx, ly, 2.8, 1.3, ang + 0.5, 0, Math.PI * 2);
          g.fill();
        }
      }
      break;
    }
    case 'obst': {
      groundShadow(g, bx, by, 20 * S, 7 * S);
      trunk(g, bx, by, 2.4 * S, 1.8 * S, 18 * S, '#6a5038', 'rau', r);
      // gekalkter Stamm gegen Frostrisse
      g.fillStyle = 'rgba(238,234,222,0.92)';
      g.fillRect(bx - 2.6 * S, by - 8 * S, 5.2 * S, 7 * S);
      crown(g, X(0), Y(32), 17 * S, 12 * S, '#5b8a3a', r, 16, 7 * S);
      const fruit = form === 1 ? '#e3c43a' : '#c8392d';
      for (let k = 0; k < 14; k++) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r());
        g.fillStyle = fruit;
        g.beginPath();
        g.arc(X(Math.cos(a) * d * 15), Y(32 + Math.sin(a) * d * 10), 1.9, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = 'rgba(255,255,255,0.6)';
        g.fillRect(X(Math.cos(a) * d * 15) - 0.8, Y(32 + Math.sin(a) * d * 10) - 1, 0.9, 0.9);
      }
      break;
    }
    case 'erle': {
      groundShadow(g, bx, by, 24 * S, 8 * S);
      trunk(g, bx, by, 2.4 * S, 1.6 * S, 34 * S, '#4a443c', 'rau', r);
      crown(g, X(0), Y(50), 17 * S, 22 * S, '#3c5f34', r, 26, 7.5 * S);
      break;
    }
  }
  g.restore();
  // Anker: Stammfuß (bei der Skalierung um den Fuß bleibt er an Ort und Stelle)
  return { c: tagArtCanvas(c, 'foliage'), ax: bx / S, ay: by / S };
}

let modernCache: Sprite[] | null = null;
let cache: Sprite[] | null = null;
/** Alle Baumbilder, Reihenfolge: Art * TREE_FORMS + Form. */
export function makeTreeSet(): Sprite[] {
  if (getArtStyle() === 'modern') {
    return modernCache ??= TREE_SPECIES.flatMap(sp => Array.from({ length: TREE_FORMS }, (_, f) =>
      modernTree(sp, f) ?? makeTree(sp, f)));
  }
  if (!cache) cache = TREE_SPECIES.flatMap((sp) => Array.from({ length: TREE_FORMS }, (_, f) => makeTree(sp, f)));
  return cache;
}
/** Neu erzeugen (z. B. nach einem Wechsel des Grafikstils, der die Zeichnung beeinflusst). */
export function resetTreeSet(): void {
  cache = modernCache = null;
}

/** Baumart für eine Kachel: Ufer → Kopfweide/Erle, Heide/Moor → Birke/Kiefer, sonst Bestände aus Buche/Eiche mit Nadelinseln. */
export function treeIndex(map: GameMap, i: number): number {
  const { w, h, terrain, variant, seed } = map;
  const x = i % w, y = (i / w) | 0;
  const v = variant[i];
  const form = v % TREE_FORMS;
  const pick = (sp: TreeSpecies) => TREE_SPECIES.indexOf(sp) * TREE_FORMS + form;
  let water = 0, trees = 0;
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const t = terrain[yy * w + xx];
      if (isWater(t) || t === T.GRABEN) water++;
      if (map.trees[yy * w + xx]) trees++;
    }
  const r = hash3(x, y, seed + 101);
  if (water >= 2) return pick(r < 0.55 ? 'weide' : r < 0.85 ? 'erle' : 'birke');
  const t = terrain[i];
  if (t === T.HEIDE || t === T.MOOR) return pick(r < 0.55 ? 'birke' : 'kiefer');
  if (trees <= 2) return pick(r < 0.4 ? 'obst' : r < 0.75 ? 'eiche' : 'buche'); // Einzelbäume
  // Waldbestände: Arten in zusammenhängenden Flächen
  const stand = fbm(x / 7, y / 7, seed + 55, 2);
  if (r < 0.09) return pick('birke');
  if (trees < 8 && r > .78) return pick(r > .88 ? 'eiche' : 'kiefer');
  if (stand < 0.3) return pick(r < 0.5 ? 'fichte' : 'kiefer');
  if (stand < 0.62) return pick('buche');
  return pick(r < 0.8 ? 'eiche' : 'buche');
}

/** Jungwuchs und hohe Kronen, unabhängig von der abbaubaren Holzmenge. */
export function treeScale(variant: number, amount: number) {
  return (.78 + ((variant * 29) % 31) / 92) * (amount < 15 ? .75 : 1);
}
