// Deterministisches Rauschen für prozedurale Bilder (ohne DOM, in Node testbar).
export function hash3(x: number, y: number, s: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const smooth = (t: number) => t * t * (3 - 2 * t);
/** Wertrauschen; mit period > 0 periodisch (nahtlos kachelbar). */
export function vnoise(x: number, y: number, seed: number, period = 0): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = smooth(x - ix), fy = smooth(y - iy);
  const w = (a: number) => (period > 0 ? ((a % period) + period) % period : a);
  const a = hash3(w(ix), w(iy), seed), b = hash3(w(ix + 1), w(iy), seed);
  const c = hash3(w(ix), w(iy + 1), seed), d = hash3(w(ix + 1), w(iy + 1), seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
export function fbm(x: number, y: number, seed: number, oct: number, period = 0): number {
  let s = 0, amp = 0.5, tot = 0, f = 1;
  for (let o = 0; o < oct; o++) {
    s += vnoise(x * f, y * f, seed + o * 31, period ? period * f : 0) * amp;
    tot += amp;
    amp *= 0.5;
    f *= 2;
  }
  return s / tot;
}
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const sstep = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
