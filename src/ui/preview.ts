import { T, isWater, type GameMap } from '../sim/map';

// Dieselbe Projektion wie im Spiel. Pro Feld zwei Bildpunkte, nur bei Kartenwechsel neu zeichnen.
export function previewMap(map: GameMap): HTMLCanvasElement {
  const tile = document.createElement('canvas');
  tile.width = map.w * 4;
  tile.height = map.h * 2;
  const g = tile.getContext('2d')!;
  for (let i = 0; i < map.terrain.length; i++) {
    const t = map.terrain[i];
    const x = i % map.w, y = Math.floor(i / map.w);
    g.fillStyle = isWater(t) ? '#417e8c' : map.trees[i] ? '#416344' :
      t === T.WEG ? '#fff1be' : t === T.LEHM ? '#a46536' : t === T.MOOR ? '#78673f' :
      t === T.UFER || t === T.WATT ? '#dcc697' : t === T.WALL || t === T.DEICH ? '#755745' : '#9da867';
    g.fillRect((map.w + x - y) * 2 - 2, x + y, 4, 2);
  }
  return tile;
}

export function markStart(canvas: HTMLCanvasElement, tile: HTMLCanvasElement, map: GameMap, slot: number, players: number): void {
  canvas.width = tile.width;
  canvas.height = tile.height;
  const g = canvas.getContext('2d')!;
  g.drawImage(tile, 0, 0);
  const mark = ({ x, y }: { x: number; y: number }, color: string, radius: number) => {
    g.beginPath();
    g.arc((map.w + x - y) * 2, x + y + 3, radius, 0, 2 * Math.PI);
    g.fillStyle = color;
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = '#172328';
    g.stroke();
  };
  mark(map.market, '#ffffff', 7);
  map.slots.slice(0, players > 2 ? 4 : 2).forEach((s, i) => mark(s, i === slot ? '#ffcc41' : '#b64934', i === slot ? 13 : 7));
  canvas.setAttribute('aria-label', `Start in ${map.slots[slot].name}. Weiß markiert den Markt, Rot weitere Startplätze.`);
}
