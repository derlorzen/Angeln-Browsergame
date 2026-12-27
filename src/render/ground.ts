// Gelände in gemaltem Stil: Bodentexturen aus mehrlagigem Rauschen, weiche Übergänge zwischen Geländearten
// (ausgefranste Rand- und Eckmasken statt harter Rautenkanten), Wasser mit Tiefe und Brandung, Wege mit
// Fahrspuren sowie kleine Bodendetails (Grasbüschel, Blumen, Steine, Schilf, Heidekraut …).
// Beide Renderer (WebGL und Canvas) nutzen dieselben Bilder und dieselbe Kachelbelegung (layoutGround).
import type { GameMap } from '../sim/map';
import { T, isWater } from '../sim/map';
import { S, TH, TW, canvas, shade, type Ctx } from './draw';
import { getArtStyle, tagArtCanvas } from './artstyles';
import { modernGround, modernRoad } from './modern';

// ------------------------------------------------------------------ Geländearten für die Überblendung
/** Reihenfolge = Vorrang: Höhere Arten überlappen die Ränder niedrigerer (Gras franst über Sand, Sand über Wasser …). */
export const GK = { WATER: 0, SHALLOW: 1, WATT: 2, SAND: 3, MOOR: 4, CLAY: 5, FIELD: 6, HEATH: 7, GRASS: 8 } as const;
export const KINDS = 9;
export const VARIANTS = 4;
/** Masken je Art: 0–3 Kanten (+x, −x, +y, −y), 4–7 dieselben Kanten in zweiter Form, 8–11 Ecken. */
export const MASKS = 12;

const W = TW * S, H = TH * S; // Kachel in Spritepixeln (128 × 64)

export function groundKind(t: number, field: boolean): number {
  if (field) return GK.FIELD;
  switch (t) {
    case T.WASSER: return GK.WATER;
    case T.FLACH: return GK.SHALLOW;
    case T.WATT: return GK.WATT;
    case T.UFER: return GK.SAND;
    case T.MOOR: return GK.MOOR;
    case T.LEHM: return GK.CLAY;
    case T.HEIDE: return GK.HEATH;
    default: return GK.GRASS;
  }
}

// Rauschen: siehe noise.ts (hier für bestehende Importe weitergereicht)
export { fbm, hash3, vnoise } from './noise';
import { clamp01, fbm, hash3, sstep, vnoise } from './noise';
type RGB = [number, number, number];
const hexRGB = (h: string): RGB => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a: RGB, f: number): RGB => [a[0] * f, a[1] * f, a[2] * f];

/** Spritepixel → Kachelkoordinaten (u entlang x, v entlang y; Raute = Einheitsquadrat). */
const toUV = (px: number, py: number): [number, number] => {
  const a = (px + 0.5 - W / 2) / W, b = (py + 0.5) / H;
  return [b + a, b - a];
};
const inDiamond = (u: number, v: number, m = 0.012) => u > -m && u < 1 + m && v > -m && v < 1 + m;

/** Füllt eine Raute pixelweise; col liefert Farbe und Deckkraft (0–1). */
function paintPixels(col: (u: number, v: number, px: number, py: number) => [number, number, number, number]): [HTMLCanvasElement, Ctx] {
  const [c, g] = canvas(W, H);
  const img = g.createImageData(W, H);
  const d = img.data;
  for (let py = 0; py < H; py++)
    for (let px = 0; px < W; px++) {
      const [u, v] = toUV(px, py);
      if (!inDiamond(u, v)) continue;
      const [r, gg, b, a] = col(u, v, px, py);
      if (a <= 0) continue;
      const o = (py * W + px) * 4;
      d[o] = r;
      d[o + 1] = gg;
      d[o + 2] = b;
      d[o + 3] = Math.round(clamp01(a) * 255);
    }
  g.putImageData(img, 0, 0);
  return [c, g];
}
function clipDiamond(g: Ctx): void {
  g.beginPath();
  g.moveTo(W / 2, -1);
  g.lineTo(W + 1, H / 2);
  g.lineTo(W / 2, H + 1);
  g.lineTo(-1, H / 2);
  g.closePath();
  g.clip();
}
const rnd = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
};

// ------------------------------------------------------------------ Bodentexturen
/** Farbe eines Bodenpixels je Art; Texturen sind um ~6 % aufgehellt, die Großflächenfärbung dunkelt ab. */
function groundColor(kind: number, variant: number, u: number, v: number): RGB {
  const sd = kind * 101 + variant * 7;
  const P = 8;
  const n1 = fbm(u * P, v * P, sd, 3, P);
  const n2 = vnoise(u * 32, v * 32, sd + 5, 32);
  const n3 = vnoise(u * 16, v * 16, sd + 9, 16);
  if (getArtStyle() === 'modern') {
    if (kind === GK.GRASS) {
      const pasture = mix(hexRGB('#669d5b'), hexRGB('#afce6a'), n1);
      return mul(pasture, .97 + .052 * n2 + .038 * n3);
    }
    if (kind === GK.SAND) return mul(mix(hexRGB('#d9b06d'), hexRGB('#ffebb9'), n1), .96 + n2 * .09);
    if (kind === GK.WATER || kind === GK.SHALLOW) {
      const shoal = kind === GK.SHALLOW;
      const base = shoal ? mix(hexRGB('#33b1a3'), hexRGB('#97efcf'), n1) : mix(hexRGB('#147e98'), hexRGB('#46c4cc'), n1);
      const wave = vnoise((u + v) * 8, (u - v) * 2, sd + 3, 8);
      const gleam = 1 - Math.abs(wave * 2 - 1);
      return mix(base, hexRGB('#d3fff2'), sstep(.83, 1, gleam) * (shoal ? .37 : .15));
    }
  }
  switch (kind) {
    case GK.GRASS: {
      let c = mix(hexRGB('#598944'), hexRGB('#a6b75f'), n1);
      if (n3 > 0.62) c = mul(c, 1 - (n3 - 0.62) * 0.55); // dunkle Horste
      if (n1 > 0.7) c = mix(c, hexRGB('#a8ab5c'), (n1 - 0.7) * 1.1); // trockene Stellen
      return mul(c, 0.92 + n2 * 0.16);
    }
    case GK.HEATH: {
      let c = mix(hexRGB('#76664d'), hexRGB('#8a7a58'), n1);
      if (n3 > 0.55) c = mix(c, hexRGB('#94607f'), (n3 - 0.55) * 1.6); // blühende Heide
      if (n2 > 0.75) c = mix(c, hexRGB('#5f7341'), 0.6);
      return mul(c, 0.9 + n2 * 0.18);
    }
    case GK.CLAY: {
      let c = mix(hexRGB('#8d6c49'), hexRGB('#a6845c'), n1);
      if (n3 > 0.66) c = mul(c, 0.86);
      if (n2 > 0.8) c = mix(c, hexRGB('#c79e6b'), 0.5);
      return mul(c, 0.94 + n2 * 0.12);
    }
    case GK.FIELD: {
      // Saatreihen parallel zur x-Achse (v konstant), Fruchtart je Variante
      const crop = [hexRGB('#caa64b'), hexRGB('#8eab47'), hexRGB('#8b6a40'), hexRGB('#d3bf45')][variant & 3];
      const rows = 7;
      const row = Math.sin((v * rows + n3 * 0.25) * Math.PI * 2);
      let c = mul(crop, 0.86 + 0.16 * (row * 0.5 + 0.5));
      if (variant === 2) c = mul(c, 0.92 + n2 * 0.18); // gepflügt: Schollen
      else c = mix(c, mul(crop, 1.12), n2 * 0.35);
      return mul(c, 0.96 + n1 * 0.1);
    }
    case GK.MOOR: {
      let c = mix(hexRGB('#4a4430'), hexRGB('#5d5838'), n1);
      if (n3 > 0.58) c = mix(c, hexRGB('#6f7c3c'), (n3 - 0.58) * 1.8); // Torfmoos
      if (n1 < 0.28) c = mix(c, hexRGB('#263330'), (0.28 - n1) * 3); // Torfstiche/Wasser
      return mul(c, 0.92 + n2 * 0.16);
    }
    case GK.SAND: {
      const c = mix(hexRGB('#c7aa72'), hexRGB('#f2d89a'), n1);
      return mul(c, 0.94 + n2 * 0.12);
    }
    case GK.WATT: {
      let c = mix(hexRGB('#7f7765'), hexRGB('#978f7a'), n1);
      const ripple = Math.sin((u + v) * 26 + n3 * 4) * 0.5 + 0.5;
      c = mul(c, 0.9 + ripple * 0.14);
      if (n3 > 0.68) c = mix(c, hexRGB('#8ea2a3'), (n3 - 0.68) * 2); // Pfützen spiegeln den Himmel
      return c;
    }
    case GK.SHALLOW: {
      let c = mix(hexRGB('#499d9b'), hexRGB('#7cbbb1'), n1);
      const caustic = 1 - Math.abs(vnoise(u * 12, v * 12, sd + 3, 12) * 2 - 1);
      c = mix(c, hexRGB('#a9d3cf'), sstep(0.82, 1, caustic) * 0.45);
      return c;
    }
    default: {
      // tiefes Wasser: Grundfarbe, Tiefe kommt über die Einfärbung je Kachel
      let c = mix(hexRGB('#26758b'), hexRGB('#50a1b1'), n1);
      const rip = 1 - Math.abs(vnoise((u + v) * 10, (u - v) * 3, sd + 3, 10) * 2 - 1);
      c = mix(c, hexRGB('#86bccd'), sstep(0.85, 1, rip) * 0.22);
      return c;
    }
  }
}

/** Gerendertes Kachelbild (Rechteck um die Raute) auf die Raute beschnitten. */
function diamondFrom(img: HTMLImageElement, cat: 'terrain' | 'overlay'): HTMLCanvasElement {
  const [c, g] = canvas(W, H);
  g.save();
  clipDiamond(g);
  g.drawImage(img, 0, 0, W, H);
  g.restore();
  return tagArtCanvas(c, cat);
}

function paintGround(kind: number, variant: number): HTMLCanvasElement {
  // Stil Modern: in Blender gerenderte, nahtlos kachelbare Böden (tools/render_modern.py); sonst gemalt
  const rendered = getArtStyle() === 'modern' ? modernGround(kind, variant) : undefined;
  if (rendered) return diamondFrom(rendered, 'terrain');
  const [c, g] = paintPixels((u, v) => {
    const [r, gg, b] = groundColor(kind, variant, u, v);
    return [r, gg, b, 1];
  });
  // feine Zeichnung obendrauf
  const r = rnd(kind * 977 + variant * 13 + 5);
  g.save();
  clipDiamond(g);
  if (kind === GK.GRASS) {
    const modern = getArtStyle() === 'modern';
    if (modern) g.globalAlpha = .5;
    for (let k = 0; k < (modern ? 58 : 110); k++) {
      const x = r() * W, y = r() * H;
      g.strokeStyle = r() < 0.5 ? 'rgba(52,84,30,0.55)' : 'rgba(170,200,110,0.5)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (r() - 0.5) * 2.5, y - 2.5 - r() * 2.5);
      g.stroke();
    }
  } else if (kind === GK.CLAY) {
    // Trockenrisse
    g.strokeStyle = 'rgba(80,52,28,0.45)';
    g.lineWidth = 1;
    for (let k = 0; k < 7; k++) {
      let x = r() * W, y = r() * H;
      g.beginPath();
      g.moveTo(x, y);
      for (let s = 0; s < 4; s++) {
        x += (r() - 0.5) * 18;
        y += (r() - 0.5) * 8;
        g.lineTo(x, y);
      }
      g.stroke();
    }
  } else if (kind === GK.HEATH) {
    for (let k = 0; k < 40; k++) {
      const x = r() * W, y = r() * H;
      g.fillStyle = r() < 0.6 ? 'rgba(160,96,140,0.7)' : 'rgba(96,116,62,0.7)';
      g.fillRect(x, y, 2, 2);
    }
  } else if (kind === GK.SAND) {
    for (let k = 0; k < 26; k++) {
      g.fillStyle = r() < 0.5 ? 'rgba(120,104,74,0.45)' : 'rgba(250,240,210,0.5)';
      g.fillRect(r() * W, r() * H, 1.5, 1.5);
    }
  } else if (kind === GK.FIELD && variant !== 2) {
    // Halme/Ähren als feine Striche entlang der Reihen
    for (let k = 0; k < 70; k++) {
      const x = r() * W, y = r() * H;
      g.strokeStyle = variant === 1 ? 'rgba(70,104,40,0.6)' : 'rgba(250,226,140,0.55)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 0.6, y - 3);
      g.stroke();
    }
  }
  g.restore();
  return tagArtCanvas(c, 'terrain');
}

// ------------------------------------------------------------------ Übergangsmasken
/** Deckkraft einer Übergangsmaske im Punkt (u, v); m = Maskennummer (siehe MASKS). */
function maskAlpha(m: number, u: number, v: number, seed: number): number {
  const width = m < 8 ? (m < 4 ? .45 : .54) : .58;
  let d: number, along: number;
  if (m < 8) {
    const e = m & 3;
    // Abstand zur gemeinsamen Kante: +x → u = 1, −x → u = 0, +y → v = 1, −y → v = 0
    d = e === 0 ? 1 - u : e === 1 ? u : e === 2 ? 1 - v : v;
    along = e < 2 ? v : u;
  } else {
    const e = m - 8;
    // Ecken: 0 = (+x,+y) unten, 1 = (−x,−y) oben, 2 = (+x,−y) rechts, 3 = (−x,+y) links
    const cu = e === 0 || e === 2 ? 1 : 0, cv = e === 0 || e === 3 ? 1 : 0;
    d = Math.hypot(u - cu, v - cv) * 1.04;
    along = Math.atan2(v - cv, u - cu) / 1.6;
  }
  // ausgefranster Rand: großes und feines Rauschen entlang der Kante, am Rand selbst immer voll deckend
  const n = (fbm(along * 5, d * 3, seed, 3) - 0.5) * 0.5 + (vnoise(along * 22, d * 12, seed + 7) - 0.5) * 0.16;
  const curve = m < 8 ? Math.sin(Math.PI * along) * (m < 4 ? .035 : -.055) : 0;
  const e2 = d + (n + curve) * Math.min(1, d * 4);
  return 1 - sstep(width * 0.35, width, e2);
}

/** Übergangsbild: Bodentextur der Art, ausgeschnitten mit Maske m. */
function paintOverlay(kind: number, m: number, base: HTMLCanvasElement): HTMLCanvasElement {
  const [c, g] = canvas(W, H);
  g.drawImage(base, 0, 0);
  const img = g.getImageData(0, 0, W, H);
  const d = img.data;
  const seed = 400 + m * 17 + (m >= 4 && m < 8 ? 991 : 0);
  for (let py = 0; py < H; py++)
    for (let px = 0; px < W; px++) {
      const o = (py * W + px) * 4;
      if (!d[o + 3]) continue;
      const [u, v] = toUV(px, py);
      const a = maskAlpha(m, u, v, seed);
      if (kind === GK.SAND || kind === GK.WATT) {
        const wet = .74 + .26 * sstep(.45, .96, a);
        d[o] *= wet;
        d[o + 1] *= wet;
        d[o + 2] *= .35 + .65 * wet;
      }
      d[o + 3] = Math.round(d[o + 3] * a);
    }
  g.putImageData(img, 0, 0);
  return tagArtCanvas(c, 'overlay');
}

/** Brandung: schmaler, heller Saum entlang der Uferkante (Maske m wie oben). */
function paintFoam(m: number, frame: number): HTMLCanvasElement {
  const seed = 400 + m * 17 + (m >= 4 && m < 8 ? 991 : 0);
  const [c] = paintPixels((u, v) => {
    const a = maskAlpha(m, u, v, seed);
    // Saum dort, wo das Land ins Wasser übergeht (Deckkraft der Landmaske um 0,25)
    const band = Math.exp(-((a - 0.22) ** 2) / 0.006) + 0.5 * Math.exp(-((a - 0.06 - frame * 0.03) ** 2) / 0.002);
    const sp = vnoise(u * 30 + frame * 3, v * 30, seed + frame) > 0.45 ? 1 : 0.55;
    return [236, 244, 240, band * 0.8 * sp];
  });
  return tagArtCanvas(c, 'overlay');
}

// ------------------------------------------------------------------ Wege, Gräben, Wellen
const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
/** Abstand eines Kachelpunkts zum Wegstern (Mitte → verbundene Kantenmitten). */
function starDist(mask: number, u: number, v: number): number {
  let best = Infinity;
  const segs: [number, number][] = [];
  DIRS.forEach(([dx, dy], k) => {
    if (mask & (1 << k)) segs.push([0.5 + dx * 0.62, 0.5 + dy * 0.62]);
  });
  if (!segs.length) return Math.hypot(u - 0.5, v - 0.5) - 0.12;
  for (const [ex, ey] of segs) {
    const ax = 0.5, ay = 0.5, bx = ex - ax, by = ey - ay;
    const t = clamp01(((u - ax) * bx + (v - ay) * by) / (bx * bx + by * by));
    best = Math.min(best, Math.hypot(u - ax - bx * t, v - ay - by * t));
  }
  return best;
}

function paintRoad(mask: number): HTMLCanvasElement {
  const rendered = getArtStyle() === 'modern' ? modernRoad(mask) : undefined;
  if (rendered) return diamondFrom(rendered, 'overlay');
  const [c] = paintPixels((u, v) => {
    const n = fbm(u * 6, v * 6, 77, 3, 6);
    const d = starDist(mask, u, v) + (n - 0.5) * 0.08;
    const a = 1 - sstep(0.15, 0.31, d);
    if (a <= 0) return [0, 0, 0, 0];
    let col = mix(hexRGB('#9d7951'), hexRGB('#d1ac76'), vnoise(u * 20, v * 20, 78, 20));
    // Fahrspuren links und rechts der Mitte, Grasstreifen in der Mitte
    const rut = Math.exp(-((d - 0.095) ** 2) / 0.0004);
    col = mul(col, 1 - rut * 0.22);
    if (d < 0.03 && vnoise(u * 18, v * 18, 79) > 0.5) col = mix(col, hexRGB('#7f9a4a'), 0.55);
    if (vnoise(u * 40, v * 40, 80, 40) > 0.86) col = mix(col, hexRGB('#d5c9ad'), 0.6); // Kiesel
    return [col[0], col[1], col[2], a];
  });
  return tagArtCanvas(c, 'overlay');
}

function paintDitch(mask: number): HTMLCanvasElement {
  const m = mask || 3;
  const [c] = paintPixels((u, v) => {
    const n = fbm(u * 6, v * 6, 87, 2, 6);
    const d = starDist(m, u, v) + (n - 0.5) * 0.05;
    if (d > 0.2) return [0, 0, 0, 0];
    if (d > 0.1) {
      const t = (d - 0.1) / 0.1;
      const c2 = mix(hexRGB('#4f6e30'), hexRGB('#6e8f42'), t);
      return [c2[0], c2[1], c2[2], 1 - sstep(0.75, 1, t)];
    }
    const w = mix(hexRGB('#2f5868'), hexRGB('#5a8e9c'), sstep(0.02, 0.1, 0.1 - d) * 0.6 + vnoise(u * 20, v * 20, 88) * 0.3);
    return [w[0], w[1], w[2], 1];
  });
  return tagArtCanvas(c, 'overlay');
}

function paintWave(frame: number): HTMLCanvasElement {
  const [c] = paintPixels((u, v) => {
    const t = frame / 4;
    const n = vnoise(u * 9 + t * 2, v * 9 - t, 61, 9);
    const crest = Math.exp(-((n - 0.62) ** 2) / 0.0016);
    const glint = vnoise(u * 34 + frame * 7, v * 34, 63 + frame, 34) > 0.93 ? 0.8 : 0;
    return [228, 242, 246, crest * 0.42 + glint];
  });
  return tagArtCanvas(c, 'overlay');
}

// ------------------------------------------------------------------ Bodendetails
export interface Decor {
  c: HTMLCanvasElement;
  ax: number; // Anker (Fußpunkt) in Spritepixeln
  ay: number;
}
export const DECOR = {
  tuft: [0, 1, 2], flowerW: [3], flowerY: [4], flowerR: [5], stone: [6, 7], shrub: [8, 9], reed: [10, 11],
  heather: [12, 13], cotton: [14], shell: [15], log: [16], mushroom: [17],
} as const;

function decorCanvas(w: number, h: number, draw: (g: Ctx, r: () => number, bx: number, by: number) => void, seed: number): Decor {
  const [c, g] = canvas(w, h);
  const bx = w / 2, by = h - 3;
  draw(g, rnd(seed), bx, by);
  return { c: tagArtCanvas(c, 'foliage'), ax: bx, ay: by };
}

function blades(g: Ctx, r: () => number, bx: number, by: number, n: number, hgt: number, cols: string[], spread = 8): void {
  for (let k = 0; k < n; k++) {
    const x = bx + (r() - 0.5) * spread, lean = (r() - 0.5) * 6;
    g.strokeStyle = cols[Math.floor(r() * cols.length)];
    g.lineWidth = 1.3;
    g.beginPath();
    g.moveTo(x, by);
    g.quadraticCurveTo(x + lean * 0.3, by - hgt * 0.6, x + lean, by - hgt * (0.6 + r() * 0.5));
    g.stroke();
  }
}

function makeDecor(): Decor[] {
  const out: Decor[] = [];
  const shadow = (g: Ctx, bx: number, by: number, rx: number) => {
    g.fillStyle = 'rgba(20,30,10,0.22)';
    g.beginPath();
    g.ellipse(bx + 2, by, rx, rx * 0.4, 0, 0, Math.PI * 2);
    g.fill();
  };
  // 0–2 Grasbüschel
  for (let k = 0; k < 3; k++)
    out.push(decorCanvas(24, 20, (g, r, bx, by) => {
      shadow(g, bx, by, 7);
      blades(g, r, bx, by, 12 + k * 3, 9 + k * 2, ['#4f7a2c', '#6a9638', '#8db552', '#5d8a30'], 10);
    }, 10 + k));
  // 3–5 Blumen: Margeriten, Hahnenfuß, Mohn
  for (const [k, petal, eye] of [[0, '#f4f0e2', '#e3b52c'], [1, '#f1d33b', '#c79a1c'], [2, '#d2342b', '#2a1d18']] as const)
    out.push(decorCanvas(26, 20, (g, r, bx, by) => {
      blades(g, r, bx, by, 7, 7, ['#5d8a30', '#4f7a2c'], 14);
      for (let f = 0; f < 5; f++) {
        const x = bx + (r() - 0.5) * 16, y = by - 4 - r() * 6;
        g.fillStyle = petal;
        g.beginPath();
        g.arc(x, y, k === 2 ? 2.4 : 2, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = eye;
        g.fillRect(x - 0.6, y - 0.6, 1.2, 1.2);
      }
    }, 20 + k));
  // 6–7 Feldsteine
  for (let k = 0; k < 2; k++)
    out.push(decorCanvas(26, 18, (g, r, bx, by) => {
      shadow(g, bx, by, 9);
      for (let s = 0; s < 2 + k; s++) {
        const x = bx + (s - 0.8) * 6 + (r() - 0.5) * 3, rr = 4 + r() * 3 - s;
        const gr = g.createRadialGradient(x - rr * 0.4, by - rr - 1, 0.5, x, by - rr * 0.6, rr * 1.3);
        gr.addColorStop(0, '#c9c4b6');
        gr.addColorStop(1, '#6f6a60');
        g.fillStyle = gr;
        g.beginPath();
        g.ellipse(x, by - rr * 0.6, rr, rr * 0.72, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = 'rgba(110,130,60,0.5)'; // Flechten
        g.fillRect(x - 1, by - rr * 1.1, 2, 1);
      }
    }, 30 + k));
  // 8–9 Sträucher
  for (let k = 0; k < 2; k++)
    out.push(decorCanvas(30, 26, (g, r, bx, by) => {
      shadow(g, bx, by, 11);
      const base = k ? '#4d7432' : '#5c7d34';
      for (let b = 0; b < 7; b++) {
        const x = bx + (r() - 0.5) * 14, y = by - 7 - r() * 8, rr = 5 + r() * 3;
        const gr = g.createRadialGradient(x - 2, y - 3, 0.5, x, y, rr);
        gr.addColorStop(0, shade(base, 0.35));
        gr.addColorStop(1, shade(base, -0.3));
        g.fillStyle = gr;
        g.beginPath();
        g.arc(x, y, rr, 0, Math.PI * 2);
        g.fill();
      }
      if (k === 0)
        for (let b = 0; b < 4; b++) {
          g.fillStyle = '#b8323a'; // Hagebutten
          g.fillRect(bx + (r() - 0.5) * 14, by - 8 - r() * 8, 1.6, 1.6);
        }
    }, 40 + k));
  // 10–11 Schilf
  for (let k = 0; k < 2; k++)
    out.push(decorCanvas(26, 34, (g, r, bx, by) => {
      blades(g, r, bx, by, 14, 22 + k * 4, ['#6f7a3a', '#8c8f4a', '#5d6a2e', '#9a9a58'], 12);
      for (let s = 0; s < 3; s++) {
        const x = bx + (r() - 0.5) * 10, y = by - 20 - r() * 8;
        g.fillStyle = '#5a3a22'; // Rohrkolben
        g.fillRect(x - 1.2, y, 2.4, 6);
      }
    }, 50 + k));
  // 12–13 Heidekraut
  for (let k = 0; k < 2; k++)
    out.push(decorCanvas(26, 18, (g, r, bx, by) => {
      shadow(g, bx, by, 9);
      for (let b = 0; b < 26; b++) {
        const x = bx + (r() - 0.5) * 16, y = by - r() * 9;
        g.fillStyle = r() < 0.55 ? (k ? '#a3618f' : '#8c4f7c') : '#5b6b3a';
        g.fillRect(x, y, 2, 2);
      }
    }, 60 + k));
  // 14 Wollgras
  out.push(decorCanvas(22, 22, (g, r, bx, by) => {
    blades(g, r, bx, by, 8, 12, ['#6f7a3a', '#8c8f4a'], 10);
    for (let s = 0; s < 6; s++) {
      g.fillStyle = '#f4f2ea';
      g.beginPath();
      g.arc(bx + (r() - 0.5) * 12, by - 11 - r() * 5, 1.8, 0, Math.PI * 2);
      g.fill();
    }
  }, 70));
  // 15 Muscheln und Tang im Watt
  out.push(decorCanvas(24, 12, (g, r, bx, by) => {
    for (let s = 0; s < 5; s++) {
      g.fillStyle = r() < 0.5 ? '#e9e1cf' : '#3d4a3a';
      g.beginPath();
      g.ellipse(bx + (r() - 0.5) * 16, by - 2 - r() * 4, 1.8, 1.2, r() * 3, 0, Math.PI * 2);
      g.fill();
    }
  }, 75));
  // 16 Totholz
  out.push(decorCanvas(30, 14, (g, r, bx, by) => {
    shadow(g, bx, by, 12);
    g.strokeStyle = '#5a3f28';
    g.lineWidth = 3.5;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(bx - 11, by - 3);
    g.lineTo(bx + 10, by - 6);
    g.stroke();
    g.strokeStyle = '#8a6a48';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(bx - 10, by - 4);
    g.lineTo(bx + 9, by - 7);
    g.stroke();
    g.fillStyle = '#c9b48a';
    g.beginPath();
    g.ellipse(bx + 10, by - 6, 1.8, 1.8, 0, 0, Math.PI * 2);
    g.fill();
    void r;
  }, 80));
  // 17 Pilze
  out.push(decorCanvas(18, 14, (g, r, bx, by) => {
    for (let s = 0; s < 3; s++) {
      const x = bx + (s - 1) * 5 + (r() - 0.5) * 2;
      g.fillStyle = '#efe6d2';
      g.fillRect(x - 0.8, by - 4, 1.6, 4);
      g.fillStyle = s === 1 ? '#b83a2c' : '#a0703e';
      g.beginPath();
      g.ellipse(x, by - 4, 2.6, 1.6, 0, Math.PI, 0);
      g.fill();
    }
  }, 85));
  return out;
}

// ------------------------------------------------------------------ Sammlung aller Bodenbilder
export interface GroundSprites {
  base: HTMLCanvasElement[][]; // [Art][Variante]
  overlay: (HTMLCanvasElement | null)[][]; // [Art][Maske]; Wasser hat keine Überblendungen
  foam: HTMLCanvasElement[][]; // [Bild 0–1][Maske]
  wave: HTMLCanvasElement[];
  road: HTMLCanvasElement[]; // 16 Nachbarschaftsmasken
  ditch: HTMLCanvasElement[];
  decor: Decor[];
}

export function makeGround(): GroundSprites {
  const base: HTMLCanvasElement[][] = [];
  for (let k = 0; k < KINDS; k++) base.push(Array.from({ length: VARIANTS }, (_, v) => paintGround(k, v)));
  const overlay = base.map((vars, k) => Array.from({ length: MASKS }, (_, m) => (k === GK.WATER ? null : paintOverlay(k, m, vars[0]))));
  const foam = [0, 1].map((f) => Array.from({ length: MASKS }, (_, m) => paintFoam(m, f)));
  return {
    base, overlay, foam,
    wave: [0, 1, 2, 3].map(paintWave),
    road: Array.from({ length: 16 }, (_, m) => paintRoad(m)),
    ditch: Array.from({ length: 16 }, (_, m) => paintDitch(m)),
    decor: makeDecor(),
  };
}

// ------------------------------------------------------------------ Kachelbelegung
export interface TileLayer {
  /** Grundbild: Art und Variante */
  kind: number;
  variant: number;
  /** Großflächige Einfärbung (multiplikativ, 0xRRGGBB) */
  tint: number;
  /** Überblendungen: Art * MASKS + Maske, in Zeichenreihenfolge */
  over: number[];
  /** Brandungsmasken (nur Wasser an Land) */
  foam: number[];
  /** Bodendetails: Bildnummer, Versatz in Spritepixeln (x, y) – Fußpunkt relativ zur Kachelmitte */
  decor: [number, number, number][];
}

const N8: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const CORNERS: [number, number, number, number][] = [
  // dx, dy, Kante a, Kante b (Index in N8)
  [1, 1, 0, 2], [-1, -1, 1, 3], [1, -1, 0, 3], [-1, 1, 1, 2],
];

/** Abstand jeder Wasserkachel zum Land (für die Wassertiefe), höchstens 8. */
export function waterDepth(map: GameMap): Uint8Array {
  const { w, h, terrain } = map;
  const d = new Uint8Array(w * h).fill(255);
  const q: number[] = [];
  for (let i = 0; i < w * h; i++) if (!isWater(terrain[i])) {
    d[i] = 0;
    q.push(i);
  }
  for (let k = 0; k < q.length; k++) {
    const i = q[k], x = i % w, y = (i / w) | 0;
    if (d[i] >= 8) continue;
    for (const [dx, dy] of N8) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (d[j] !== 255) continue;
      d[j] = d[i] + 1;
      q.push(j);
    }
  }
  return d;
}

const rgbInt = (r: number, g: number, b: number) => (Math.round(clamp01(r) * 255) << 16) | (Math.round(clamp01(g) * 255) << 8) | Math.round(clamp01(b) * 255);

/** Einfärbung einer Kachel: großflächige Helligkeits- und Farbwellen, Wassertiefe. */
export function tileTint(map: GameMap, kind: number, x: number, y: number, depth: number): number {
  const seed = map.seed & 0xffff;
  const n = fbm(x / 9, y / 9, seed, 3), m = fbm(x / 23 + 40, y / 23, seed + 3, 2);
  if (kind === GK.WATER || kind === GK.SHALLOW) {
    const t = Math.max(0, Math.min(1, (depth - 0.8) / 5.5));
    const k = kind === GK.SHALLOW ? 0.15 : t;
    // tiefer = dunkler und blauer
    return rgbInt(1 - k * 0.58 - n * 0.05, 1 - k * 0.42 - n * 0.04, 1 - k * 0.26);
  }
  if (getArtStyle() === 'modern' && kind === GK.GRASS) {
    // Großflächig sonnige (gelbliche) und schattige (kühlere) Weiden; Halme und Farbe kommen aus der Kachel
    const sun = .8 + n * .22;
    return rgbInt(sun * (.9 + .2 * m), sun, sun * (.97 - .14 * m));
  }
  const b = 0.8 + n * 0.2;
  // warm (gelblich, trockene Weiden) gegen kühl (sattgrüne Senken); dazu einzelne strohgelbe Flecken
  const warm = (m - 0.5) * 0.26;
  const dry = kind === GK.GRASS ? sstep(0.62, 0.8, fbm(x / 6 + 90, y / 6, seed + 7, 2)) : 0;
  return rgbInt(b * (1 + warm * 0.45 + dry * 0.1), b * (1 + dry * 0.02), b * (1 - warm * 0.8 - dry * 0.16));
}

/** Mittlere Wassertiefe im Umkreis von 2 Kacheln: weiche Verläufe statt sichtbarer Tiefenstufen je Raute. */
function smoothDepth(depth: Uint8Array, w: number, h: number, x: number, y: number): number {
  let sum = 0, n = 0;
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const wt = 3 - Math.max(Math.abs(dx), Math.abs(dy));
      sum += Math.min(9, depth[yy * w + xx]) * wt;
      n += wt;
    }
  return n ? sum / n : Math.min(9, depth[y * w + x]);
}

/** Belegung einer Kachel; kinds enthält die Geländeart jeder Kachel (inkl. Felder). */
export function tileLayer(map: GameMap, kinds: Uint8Array, depth: Uint8Array, i: number): TileLayer {
  const { w, h, variant, terrain } = map;
  const x = i % w, y = (i / w) | 0;
  const k = kinds[i];
  const vr = variant[i];
  const at = (xx: number, yy: number) => (xx < 0 || yy < 0 || xx >= w || yy >= h ? k : kinds[yy * w + xx]);
  const edge = N8.map(([dx, dy]) => at(x + dx, y + dy));
  // Felder: zusammenhängende Flächen tragen dieselbe Frucht (grobe Zellen statt Einzelkacheln)
  const fieldVar = Math.floor(hash3(x >> 2, y >> 2, map.seed) * VARIANTS);
  const layer: TileLayer = {
    kind: k, variant: k === GK.FIELD ? fieldVar : vr % VARIANTS, tint: tileTint(map, k, x, y, k <= GK.SHALLOW ? smoothDepth(depth, w, h, x, y) : depth[i]), over: [], foam: [], decor: [],
  };
  const higher = new Set<number>();
  edge.forEach((n) => n > k && higher.add(n));
  CORNERS.forEach(([dx, dy]) => {
    const n = at(x + dx, y + dy);
    if (n > k) higher.add(n);
  });
  for (const n of [...higher].sort((a, b) => a - b)) {
    edge.forEach((e, d) => {
      if (e === n) layer.over.push(n * MASKS + d + (hash3(x, y, d) < 0.5 ? 4 : 0));
    });
    CORNERS.forEach(([dx, dy, a, b], c) => {
      if (at(x + dx, y + dy) === n && edge[a] !== n && edge[b] !== n) layer.over.push(n * MASKS + 8 + c);
    });
  }
  // Brandung an Wasserkacheln mit Landnachbarn
  if (k <= GK.SHALLOW) {
    edge.forEach((e, d) => {
      if (e >= GK.WATT) layer.foam.push(d + (hash3(x, y, d) < 0.5 ? 4 : 0));
    });
    CORNERS.forEach(([dx, dy, a, b], c) => {
      if (at(x + dx, y + dy) >= GK.WATT && edge[a] < GK.WATT && edge[b] < GK.WATT) layer.foam.push(8 + c);
    });
  }
  // Bodendetails (nicht auf Wegen, Gräben, Wällen und Feldern)
  const t = terrain[i];
  if (k !== GK.FIELD && t !== T.WEG && t !== T.TOR && t !== T.GRABEN && t !== T.KNICK && t !== T.DEICH && t !== T.WALL) {
    const r = hash3(x, y, map.seed + 17);
    const pick = (list: readonly number[]) => list[Math.floor(hash3(x, y, map.seed + 23) * list.length)];
    const off = (s: number): [number, number] => [(hash3(x, y, s) - 0.5) * W * 0.42, (hash3(x, y, s + 1) - 0.5) * H * 0.42];
    const add = (id: number, s: number) => {
      const [dx, dy] = off(s);
      layer.decor.push([id, dx, dy]);
    };
    const nearWater = edge.some((e) => e <= GK.SHALLOW);
    if (k === GK.GRASS) {
      if (map.trees[i] && r < .48) add(pick([...DECOR.shrub, ...DECOR.mushroom, ...DECOR.log]), 71);
      else if (r < 0.2) add(pick(DECOR.tuft), 31);
      else if (r < 0.25) add(pick([...DECOR.flowerW, ...DECOR.flowerY]), 33);
      else if (r < 0.265) add(pick(DECOR.flowerR), 35);
      else if (r < 0.29) add(pick(DECOR.stone), 37);
      else if (r < 0.31) add(pick(DECOR.shrub), 39);
      else if (r < 0.316) add(pick([...DECOR.log, ...DECOR.mushroom]), 41);
      if (hash3(x, y, map.seed + 51) < 0.12) add(pick(DECOR.tuft), 43);
    } else if (k === GK.SAND) {
      if (nearWater && r < 0.49) {
        add(pick(DECOR.reed), 45);
        if (r < .18) add(pick(DECOR.reed), 75);
      } else if (nearWater && r > .72) add(pick(DECOR.shell), 77);
      else if (r < .62) add(pick(DECOR.stone), 47);
      else if (r < .66) add(pick(DECOR.log), 49);
    } else if (k === GK.HEATH) {
      if (r < 0.45) add(pick(DECOR.heather), 51);
      else if (r < 0.52) add(pick(DECOR.tuft), 53);
    } else if (k === GK.MOOR) {
      if (r < 0.3) add(pick(DECOR.cotton), 55);
      else if (r < 0.42) add(pick(DECOR.reed), 57);
    } else if (k === GK.WATT) {
      if (r < 0.14) add(pick(DECOR.shell), 59);
    } else if (k === GK.CLAY) {
      if (r < 0.12) add(pick(DECOR.stone), 61);
    }
  }
  return layer;
}

/** Geländearten aller Kacheln (Felder aus der Belegung des Spielers). */
export function groundKinds(map: GameMap, fieldOcc: Uint8Array): Uint8Array {
  const out = new Uint8Array(map.w * map.h);
  for (let i = 0; i < out.length; i++) out[i] = groundKind(map.terrain[i], fieldOcc[i] !== 0);
  return out;
}

/** Wegemaske: 1 = +x, 2 = −x, 4 = +y, 8 = −y. */
export function roadMask(map: GameMap, x: number, y: number): number {
  const { w, h, terrain } = map;
  const road = (xx: number, yy: number) => xx >= 0 && yy >= 0 && xx < w && yy < h && (terrain[yy * w + xx] === T.WEG || terrain[yy * w + xx] === T.TOR);
  let m = 0;
  if (road(x + 1, y)) m |= 1;
  if (road(x - 1, y)) m |= 2;
  if (road(x, y + 1)) m |= 4;
  if (road(x, y - 1)) m |= 8;
  return m;
}
