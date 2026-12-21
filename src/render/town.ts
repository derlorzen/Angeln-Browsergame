// Die Ausschnitte beziehen sich auf die unveränderten Isometrie-Bilder aus Kenneys Fantasy Town Kit.
const frames = {
  cart: [190, 252, 128, 84],
  lantern: [245, 189, 22, 131],
  stallRed: [191, 200, 130, 138],
} as const;
type Prop = keyof typeof frames;
const images = new Map<Prop, HTMLImageElement>();
export async function loadTown() {
  await Promise.all((Object.keys(frames) as Prop[]).map(async key => {
    if (images.has(key)) return;
    const img = new Image();
    img.src = './kenney/town/' + key + '_S.png';
    try { await img.decode(); images.set(key, img); } catch { /* Grundgrafik bleibt erhalten. */ }
  }));
}

export function townProp(g: CanvasRenderingContext2D, key: Prop, x: number, y: number, height: number) {
  const img = images.get(key);
  if (!img) return;
  const [sx, sy, sw, sh] = frames[key], width = height * sw / sh;
  g.drawImage(img, sx, sy, sw, sh, x - width / 2, y - height, width, height);
}
