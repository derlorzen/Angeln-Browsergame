// Oberflächen-Texturen, im Browser erzeugt (keine Bilddateien): Eichenholz mit Maserung und Plankenfugen,
// dunkles Rahmenholz und Pergament mit Flecken und Fasern. Werden als CSS-Variablen (--tex-*) bereitgestellt.
import { fbm, vnoise } from '../render/noise';

function tex(w: number, h: number, px: (x: number, y: number) => [number, number, number], post?: (g: CanvasRenderingContext2D) => void): string {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) return '';
  const img = g.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, gg, b] = px(x, y);
      const o = (y * w + x) * 4;
      d[o] = r;
      d[o + 1] = gg;
      d[o + 2] = b;
      d[o + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  post?.(g);
  try {
    return c.toDataURL('image/png');
  } catch {
    return '';
  }
}

/** Holz: waagerechte Planken (64 px), Maserung aus verzerrten Sinuslinien, Astlöcher; nahtlos kachelbar. */
function wood(base: [number, number, number], dark: [number, number, number], seed: number): string {
  const W = 256, H = 256, P = 8;
  return tex(W, H, (x, y) => {
    const plank = Math.floor(y / 64);
    const u = x / W, v = (y % 64) / 64;
    const warp = fbm(u * P, (y / H) * P, seed + plank * 7, 3, P) * 4;
    // feine dunkle Jahresringlinien statt breiter Streifen
    const line = Math.pow(1 - Math.abs(Math.sin((v * 6 + warp) * Math.PI)), 6);
    const fine = vnoise(u * 96, (y / H) * 10, seed + 3, 96);
    const tone = fbm(u * 3, (y / H) * 3, seed + 5, 2, 3);
    let t = 0.5 + (fine - 0.5) * 0.22 + (tone - 0.5) * 0.3 - line * 0.24;
    // Ast: dunkler Ring, einmal je Planke
    const kx = ((plank * 97 + seed * 13) % 200) + 28, ky = plank * 64 + 32;
    const kd = Math.hypot((x - kx) * 0.6, y - ky);
    if (kd < 9) t = Math.min(t, 0.1 + kd / 30);
    // Fuge zwischen den Planken
    const seam = Math.min(y % 64, 63 - (y % 64));
    const s = seam < 1 ? 0.35 : seam < 2 ? 0.7 : 1;
    return [(dark[0] + (base[0] - dark[0]) * t) * s, (dark[1] + (base[1] - dark[1]) * t) * s, (dark[2] + (base[2] - dark[2]) * t) * s];
  });
}

/** Pergament: warmer Grundton, Stockflecken, feine Fasern; nahtlos kachelbar. */
function parchment(): string {
  const W = 256, H = 256;
  return tex(W, H, (x, y) => {
    const u = x / W, v = y / H;
    const stain = fbm(u * 4, v * 4, 801, 4, 4);
    const fib = vnoise(u * 96, v * 12, 803, 96) * 0.6 + vnoise(u * 12, v * 96, 805, 12) * 0.4;
    const t = 0.82 + (stain - 0.5) * 0.22 + (fib - 0.5) * 0.07;
    const warm = stain > 0.62 ? (stain - 0.62) * 0.4 : 0;
    return [236 * t, (222 - warm * 60) * t, (186 - warm * 110) * t];
  });
}

/** Erzeugt die Texturen und setzt sie als CSS-Variablen. Ohne Canvas (z. B. in Tests) bleibt die Oberfläche einfarbig. */
export function installSkin(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement.style;
  const set = (name: string, url: string) => url && root.setProperty(name, `url(${url})`);
  set('--tex-wood', wood([112, 80, 50], [52, 36, 22], 11));
  set('--tex-wood-dark', wood([70, 50, 32], [28, 19, 11], 23));
  set('--tex-parch', parchment());
}

/** Wappen für das Hauptmenü (frei gestaltet): Schild mit Schlei-Wellenband, Hering und Krone. */
export const CREST_SVG = `<svg class="crest" viewBox="0 0 120 140" aria-hidden="true">
  <defs>
    <linearGradient id="cr-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6dc8a"/><stop offset="1" stop-color="#a87b24"/></linearGradient>
    <linearGradient id="cr-blue" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3f6fa8"/><stop offset="1" stop-color="#1e3a66"/></linearGradient>
    <linearGradient id="cr-red" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c2413a"/><stop offset="1" stop-color="#7e1f1b"/></linearGradient>
  </defs>
  <path d="M38 22 L46 8 L54 18 L60 4 L66 18 L74 8 L82 22 Z" fill="url(#cr-gold)" stroke="#5a3d12" stroke-width="1.5"/>
  <circle cx="46" cy="8" r="2.6" fill="#c8392d"/><circle cx="60" cy="4" r="2.6" fill="#2f6fb0"/><circle cx="74" cy="8" r="2.6" fill="#c8392d"/>
  <path d="M14 26 H106 V70 C106 102 84 122 60 134 C36 122 14 102 14 70 Z" fill="url(#cr-blue)" stroke="url(#cr-gold)" stroke-width="5"/>
  <path d="M17 29 H103 V60 H17 Z" fill="url(#cr-red)"/>
  <path d="M17 66 C30 58 42 74 60 66 C78 58 90 74 103 66 V80 C90 88 78 72 60 80 C42 88 30 72 17 80 Z" fill="#e9e4d4"/>
  <path d="M36 102 C48 92 70 92 82 102 C70 110 48 110 36 102 Z M82 102 L92 95 L91 109 Z" fill="url(#cr-gold)" stroke="#5a3d12" stroke-width="1.2"/>
  <circle cx="44" cy="100" r="1.6" fill="#2a1c0a"/>
  <g stroke="url(#cr-gold)" stroke-width="2.4" stroke-linecap="round" fill="none">
    <path d="M60 57 V36 M60 57 L52 40 M60 57 L68 40"/>
  </g>
  <g fill="url(#cr-gold)">
    <ellipse cx="60" cy="34" rx="2.6" ry="5"/><ellipse cx="51.5" cy="38.5" rx="2.4" ry="4.6" transform="rotate(-25 51.5 38.5)"/>
    <ellipse cx="68.5" cy="38.5" rx="2.4" ry="4.6" transform="rotate(25 68.5 38.5)"/>
  </g>
</svg>`;
