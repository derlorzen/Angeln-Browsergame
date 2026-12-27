// Orthografische Miniaturen aus tools/render_modern.py. Beide Renderer teilen sich
// die Anker, Spielerfarben und Animationsphasen der bisherigen Spielgrafik.
import { BUILDINGS, BUILDING_TYPES, UNIT_TYPES, type BuildingType, type UnitType } from '../data/defs';
import type { ArchStyle } from '../data/factions';
import type { Pt } from './draw';
import type { BuildingSprite, Sprite } from './sprites';

export const TREE_SPECIES = ['buche', 'eiche', 'birke', 'kiefer', 'fichte', 'weide', 'obst', 'erle'] as const;
const upgrades = ['hall', 'home', 'markt', 'kaserne', 'speicher'];

export function modelName(type: BuildingType, age = 1, variant = 0): string {
  const name = type === 'dorfzentrum' ? 'hall' : type === 'wohnhaus' ? 'home' : type;
  if (age >= 3 && upgrades.includes(name)) return name + Math.min(age, 4);
  return name === 'home' ? name + variant : name;
}

/** Bodenkacheln aus Blender in der Reihenfolge der Bodenarten (GK in ground.ts), je vier Varianten. */
export const GROUND_KINDS = ['water', 'shallow', 'watt', 'sand', 'moor', 'clay', 'field', 'heath', 'grass'] as const;
const GROUND_ASSETS = [
  ...GROUND_KINDS.flatMap(k => [0, 1, 2, 3].map(v => `ground/${k}-${v}`)),
  ...Array.from({ length: 16 }, (_, m) => `ground/road-${m}`),
];

export const MODERN_ASSETS = [
  ...BUILDING_TYPES.map(t => modelName(t)), 'home1', 'home2',
  ...upgrades.flatMap(name => [name + '3', name + '4']), ...TREE_SPECIES, ...UNIT_TYPES, ...GROUND_ASSETS,
];
const images = new Map<string, HTMLImageElement>();
const pending = new Map<string, Promise<void>>();

async function load(name: string): Promise<void> {
  const img = new Image();
  img.src = './modern/' + name + '.webp';
  let timer: number | undefined;
  try {
    await Promise.race([img.decode(), new Promise<never>((_, reject) => {
      timer = window.setTimeout(reject, 12000);
    })]);
    images.set(name, img);
  } catch {
    // Ein beschädigtes oder fehlendes Bild wird einzeln durch das gemalte Motiv ersetzt.
    console.warn('Grafik nicht verfügbar:', name);
  } finally {
    clearTimeout(timer);
  }
}

export async function prepareModern(names: readonly string[] = MODERN_ASSETS): Promise<void> {
  await Promise.all(names.map(name => {
    if (!pending.has(name)) pending.set(name, load(name));
    return pending.get(name);
  }));
}

function surface(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c.getContext('2d')!;
}

// Das kräftige Magenta markiert Stoff und Fahnen. Helligkeit und Falten
// bleiben erhalten. Die Fraktionen unterscheiden sich zusätzlich im Dachton.
function tint(img: HTMLImageElement, color: string, arch?: ArchStyle, look = 0) {
  const g = surface(img.width, img.height);
  g.drawImage(img, 0, 0);
  const pixels = g.getImageData(0, 0, img.width, img.height);
  const d = pixels.data;
  let top = img.height;
  const rgb = parseInt(color.slice(1), 16);
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    if (top === img.height && d[i + 3] > 128) top = Math.floor(i / (img.width * 4));
    const r = d[i], green = d[i + 1], b = d[i + 2];
    if (r > green * 1.24 && b > green * 1.13 && r > b * .9) {
      const light = (r + green * .5) / 210;
      d[i] = (rgb >> 16) * light;
      d[i + 1] = ((rgb >> 8) & 255) * light;
      d[i + 2] = (rgb & 255) * light;
    } else if (arch && r > green * 1.5 && green > b * 1.05) {
      if (arch === 'friesen') { d[i] = r * .55; d[i + 1] = r * .66; d[i + 2] = r * .72; }
      if (arch === 'schwansen') { d[i + 1] = green * 1.34; d[i + 2] = b * 1.14; }
      if (arch === 'daenen') { d[i] = r * .82; d[i + 1] = green * .69; }
    } else if (look && r > green * 1.08 && green > b * 1.38 && green > 100) {
      d[i] *= look === 1 ? .75 : 1.12;
      d[i + 1] *= look === 1 ? .74 : 1.14;
    }
  }
  g.putImageData(pixels, 0, 0);
  return { canvas: g.canvas, top };
}

function shadow(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  g.save();
  g.translate(x, y);
  g.scale(w, h);
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  grad.addColorStop(0, 'rgba(9,24,26,.68)');
  grad.addColorStop(.54, 'rgba(10,32,31,.38)');
  grad.addColorStop(1, 'rgba(16,35,42,0)');
  g.fillStyle = grad;
  g.fillRect(-1, -1, 2, 2);
  g.restore();
}

// Schräg auf den Boden projizierte Silhouette. Sie wird nur beim Erzeugen
// des Sprites berechnet und folgt so auch bei jedem Zoom dem Objekt.
function castShadow(g: CanvasRenderingContext2D, img: HTMLImageElement, foot: number): void {
  g.save();
  g.setTransform(.93, 0, -.38, .36, img.width * .035 + foot * .38, foot * .64);
  g.filter = 'blur(6px)';
  g.drawImage(img, 0, 0);
  g.restore();
  g.save();
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = 'rgba(11, 34, 43, .32)';
  g.fillRect(0, 0, img.width, img.height);
  g.restore();
}

export function modernBuilding(type: BuildingType, color: string, arch: ArchStyle, age: number, variant: number): BuildingSprite | undefined {
  const img = images.get(modelName(type, age, variant));
  if (!img) return;
  const g = surface(img.width, img.height);
  const n = BUILDINGS[type].w;
  const foot = n === 3 ? 310 : 238;
  castShadow(g, img, foot);
  shadow(g, img.width / 2 + 11, foot - 5, n * 68, n * 35);
  const model = tint(img, color, arch);
  g.drawImage(model.canvas, 0, 0);
  const s: BuildingSprite = { c: g.canvas, ax: img.width / 4, ay: foot / 2 - n * 16, barHeight: (foot - model.top) / 2 + 6 };
  // Modellkoordinaten relativ zur oberen Spitze des Grundrisses
  const point = (x: number, y: number, z: number): Pt => [32 * (x + y), 16 * (n + x - y) - 39.192 * z];
  if (type === 'muehle') s.hub = point(.42, -.42, 1.739);
  if (type === 'brarupmarkt') s.flagPt = point(0, 0, 0);
  if (type === 'dorfzentrum' && age < 3) s.smoke = [point(-.83, .28, 2.32)];
  if (type === 'wohnhaus' && age < 3) s.smoke = [point(-.42, .15, 1.56)];
  if (type === 'salzsiederei') s.smoke = [point(.4, .14, 1.43)];
  if (type === 'raeucherei') s.smoke = [point(.26, .1, 2.03), point(-.07, .1, 1.91)];
  if (type === 'zollhaus') s.smoke = [point(.26, .1, 2.03)];
  if (type === 'manufaktur' || type === 'fabrik')
    s.smoke = (type === 'fabrik' ? [.6, .04, -.54] : [.6]).map(x => point(x, .5, 2.36));
  return s;
}

export function modernTree(name: string, form: number): Sprite | undefined {
  const img = images.get(name);
  if (!img) return;
  const g = surface(img.width, img.height);
  shadow(g, 114, 204, 76, 35);
  g.translate(96, 213);
  if (form === 1) { g.scale(-.89, .91); g.filter = 'hue-rotate(7deg) brightness(.93)'; }
  if (form === 2) { g.scale(1.09, .96); g.filter = 'hue-rotate(-8deg) brightness(1.08)'; }
  g.drawImage(img, -96, -213);
  return { c: g.canvas, ax: 48, ay: 106.5 };
}

export function modernFrames(type: UnitType, color: string, look: number): Sprite[] | undefined {
  const img = images.get(type);
  if (!img) return;
  const atlas = tint(img, color, undefined, look).canvas;
  return Array.from({ length: 9 }, (_, i) => {
    const g = surface(160, 184);
    shadow(g, 86, 159, 46, 19);
    g.drawImage(atlas, (i % 3) * 160, Math.floor(i / 3) * 184, 160, 184, 0, 0, 160, 184);
    return { c: g.canvas, ax: 20, ay: 40, res: 4 };
  });
}

/** Gerenderte Bodenkachel (128 × 64, Rechteck um die Raute) oder undefined, falls nicht geladen. */
export function modernGround(kind: number, variant: number): HTMLImageElement | undefined {
  return images.get(`ground/${GROUND_KINDS[kind]}-${variant}`);
}

/** Gerenderter Weg für eine Nachbarschaftsmaske (1 = +x, 2 = −x, 4 = +y, 8 = −y). */
export function modernRoad(mask: number): HTMLImageElement | undefined {
  return images.get(`ground/road-${mask}`);
}
