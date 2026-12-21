import type { World } from '../sim/world';
import type { FactionId } from './factions';
import type { MapId } from '../sim/map';

type Metric = 'grain' | 'wood' | 'homes' | 'goods' | 'fish' | 'sold' | 'smokehouse';
interface Chapter {
  year: number; place: string; title: string; history: string; order: string;
  mapId: MapId; slot: number; faction: FactionId; goals: [Metric, number][];
}

export const chapters: Chapter[] = [
  {
    year: 1621, place: 'Eider', title: 'Brot für die neue Stadt',
    history: 'An Eider und Treene gründen niederländische Glaubensflüchtlinge mit Unterstützung des Herzogs Friedrichstadt.',
    order: 'Versorgt die Baustelle von der Eider aus. Weist dem Bauernhof Arbeiter zu und lasst die Mühle das Korn mahlen. 40 Getreide bleiben als Reserve im Dorf.',
    mapId: 'eider', slot: 1, faction: 'angeln', goals: [['grain', 45], ['goods', 12]],
  },
  {
    year: 1634, place: 'Nordfriesland', title: 'Nach der großen Flut',
    history: 'Die Burchardiflut zerreißt die Insel Strand. Viele Überlebende suchen auf dem Festland eine neue Heimat.',
    order: 'Schlagt Holz, baut in Bredstedt drei Wohnhäuser und verkauft Waren für den Wiederaufbau. Der Markt benötigt eine fertige Mühle.',
    mapId: 'marsch', slot: 0, faction: 'friesen', goals: [['wood', 120], ['homes', 3], ['sold', 20]],
  },
  {
    year: 1667, place: 'Arnis', title: 'Freie Schiffer der Schlei',
    history: 'Schifferfamilien ziehen aus Kappeln auf die Insel Arnis, um der drohenden Leibeigenschaft zu entgehen.',
    order: 'Sichert Arnis eine eigene Einnahmequelle. Errichtet einen Heringszaun am Ufer und eine Räucherei. Verkauft eure Waren am eigenen Markt. Auch der Handel mit Mehl zählt.',
    mapId: 'schlei', slot: 1, faction: 'angeln', goals: [['fish', 60], ['smokehouse', 1], ['sold', 50]],
  },
];

const labels: Record<Metric, string> = {
  grain: 'Getreide geerntet', wood: 'Holz abgeliefert', homes: 'Wohnhäuser', goods: 'Waren erzeugt',
  fish: 'Fische gefangen', sold: 'Waren verkauft', smokehouse: 'Räucherei errichtet',
};

export function objectives(ch: Chapter, w?: World) {
  const stats = w?.players[0].stats;
  const values = {
    grain: stats?.gathered.getreide, wood: stats?.gathered.holz, goods: stats?.gathered.waren,
    fish: stats?.gathered.fisch, sold: stats?.sold, smokehouse: Number(!!w?.hasBuilt(0, 'raeucherei')),
    homes: 0,
  };
  if (w && ch.goals.some(([key]) => key === 'homes'))
    for (const b of w.ents.values()) if (b.kind === 'b' && b.owner === 0 && b.type === 'wohnhaus' && b.built) values.homes++;
  return ch.goals.map(([key, target]) => ({ label: labels[key], target, value: values[key] ?? 0 }));
}

const key = 'angeln-chronik-v1';
let completed = 0;
export function progress(finished = 0): number {
  try {
    const n = Number(localStorage.getItem(key));
    if (Number.isInteger(n) && n <= chapters.length) completed = Math.max(n, completed);
    if (finished > completed) localStorage.setItem(key, String(finished));
  } catch { /* Der Fortschritt gilt dann für diese Sitzung. */ }
  return (completed = Math.max(completed, finished));
}
