// Vier Zeichenstile mit gemeinsamer Sprite-Geometrie: „Gemalt“ zeigt die prozedural gemalten Bilder unverändert
// (Standard), „Retro“ setzt sie in grobe Pixel mit fester Palette um, „Cartoon“ in große Farbflächen.
// Zusätzliche geometrische Unterschiede kommen aus draw.ts, sprites.ts und units.ts.
import { paintCartoon, retroProcess } from './retro';

export const ART_STYLES = ['retro', 'realistic', 'cartoon', 'modern'] as const;
export type ArtStyle = typeof ART_STYLES[number];
export const DEFAULT_ART_STYLE: ArtStyle = 'realistic';
/** overlay: halbtransparente Bodenbilder (Übergänge, Brandung, Wellen, Wege) – im Retro-Stil ohne Kontur, Deckkraft gestuft. */
export type ArtCategory = 'terrain' | 'overlay' | 'building' | 'unit' | 'foliage' | 'sprite';

export const ART_STYLE_NAMES: Record<ArtStyle, string> = {
  retro: 'Retro · Pixel-Strategie (AoE II / RA2)',
  realistic: 'Gemalt · detailreich (Standard)',
  cartoon: 'Cartoon · große Farbflächen',
  modern: 'Modern · 3D-Miniaturen',
};

/** Auswahlliste für Einstellungen (Standard zuerst). */
export function artStyleOptions(sel: ArtStyle): string {
  return (['realistic', 'retro', 'cartoon', 'modern'] as const).map((s) => `<option value="${s}" ${s === sel ? 'selected' : ''}>${ART_STYLE_NAMES[s]}</option>`).join('');
}

export function parseArtStyle(value: unknown): ArtStyle {
  return ART_STYLES.find(s => s === value) ?? DEFAULT_ART_STYLE;
}

let currentStyle: ArtStyle = DEFAULT_ART_STYLE;
export const getArtStyle = (): ArtStyle => currentStyle;
export const isRetro = (): boolean => currentStyle === 'retro';
export function setArtStyle(value: ArtStyle): void {
  currentStyle = parseArtStyle(value);
}

// Beide Varianten werden nur einmal berechnet. Original-Sprites bleiben unverändert.
const sourceCategory = new WeakMap<HTMLCanvasElement, ArtCategory>();
const imageCaches = new Map<string, WeakMap<HTMLCanvasElement, HTMLCanvasElement>>();

/** Retro-Pixelgröße je Spriteklasse; Gelände ist gröber, damit natürliche Mikrotextur nicht als Rauschen erscheint. */
export function retroBlockSize(category: ArtCategory): number {
  if (category === 'terrain' || category === 'overlay') return 8;
  if (category === 'unit') return 4;
  return 4;
}

/** Ordnet prozeduralen Originalen einen Materialtyp zu (auch für beide Renderer). */
export function tagArtCanvas<T extends HTMLCanvasElement>(source: T, category: ArtCategory): T {
  sourceCategory.set(source, category);
  return source;
}

/** Verarbeitet Materialien und Objektsilhouetten, mit identischen Pixelmaßen und Ankern. */
export function artCanvas(source: HTMLCanvasElement, category: ArtCategory = 'sprite'): HTMLCanvasElement {
  if (currentStyle === 'realistic' || currentStyle === 'modern') return source;
  const material = sourceCategory.get(source) ?? category;
  const key = currentStyle + ':' + material;
  let cache = imageCaches.get(key);
  if (!cache) {
    cache = new WeakMap();
    imageCaches.set(key, cache);
  }
  const found = cache.get(source);
  if (found) return found;
  const output = document.createElement('canvas');
  output.width = source.width;
  output.height = source.height;
  const g = output.getContext('2d', { willReadFrequently: true });
  if (!g) return source;
  g.drawImage(source, 0, 0);
  const img = g.getImageData(0, 0, output.width, output.height);
  const processed = currentStyle === 'retro'
    // Retro: harte Kanten, feste Palette, dunkle Konturen
    ? retroProcess(img.data, output.width, output.height, { block: retroBlockSize(material), category: material })
    // Cartoon: große Farbflächen, klare Licht/Schatten-Trennung
    : paintCartoon(img.data, output.width, output.height, material);
  img.data.set(processed);
  g.putImageData(img, 0, 0);
  cache.set(source, output);
  return output;
}
