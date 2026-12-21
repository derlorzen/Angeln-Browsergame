import { describe, test, expect } from 'vitest';
import { chapters, objectives } from '../src/data/campaign';
import { type BuildingType, RULES } from '../src/data/defs';
import { ClientState } from '../src/game/client';
import { climate } from '../src/render/coast';
import { tradePath } from '../src/render/routes';
import { isWater, terrainWalkable } from '../src/sim/map';
import { checkPlacement } from '../src/sim/rules';
import { Snapshotter } from '../src/sim/snapshot';
import { World } from '../src/sim/world';
import { production } from '../src/ui/economy';

function world(index: number) {
  const ch = chapters[index];
  return new World({ seed: ch.year, mapId: ch.mapId, chapter: index, prestigeGoal: 0, players: [
    { name: 'A', slot: ch.slot, faction: ch.faction, color: 0, isAI: false },
    { name: 'B', slot: 1 - ch.slot, color: 1, isAI: true },
  ] });
}

function place(w: World, type: BuildingType) {
  const view = w.placementView(0), start = w.map.slots[w.players[0].slot];
  for (let r = 2; r <= 12; r++) for (let y = start.y - r; y <= start.y + r; y++)
    for (let x = start.x - r; x <= start.x + r; x++)
      if (!checkPlacement(view, type, x, y)) return w.addBuilding(type, 0, x, y, true);
  throw new Error('Kein Bauplatz für ' + type);
}

function client(w: World) {
  const c = new ClientState(w.map.seed, 0, w.opts.mapId, 2);
  c.apply(new Snapshotter(0).make(w, true), 0);
  return c;
}

describe('Chronik', () => {
  test('Erster Auftrag gelingt mit Produktion und zugewiesenen Arbeitern', () => {
    const w = world(0);
    const farm = place(w, 'bauernhof');
    place(w, 'muehle');
    const ids = [...w.ents.values()].filter(e => e.owner === 0 && e.type === 'arbeiter').map(e => e.id);
    w.queueCommand(0, { c: 'staff', t: farm.id, ids: ids.slice(0, 3) });
    for (let i = 0; i < 250 * RULES.tickRate && w.winner < 0; i++) w.step();
    expect(objectives(chapters[0], w).every(g => g.value >= g.target)).toBe(true);
    expect(w.winner).toBe(0);
  });
  test('Marsch benötigt alle Ziele, behält den Fortschritt im Spielstand', () => {
    const w = world(1);
    for (let n = 0; n < 3; n++) place(w, 'wohnhaus');
    w.players[0].stats.gathered.holz = 120;
    w.players[1].defeated = true;
    w.step();
    expect(w.winner).toBe(-1);
    const saved = World.deserialize(JSON.parse(JSON.stringify(w.serialize())));
    expect(saved.opts.chapter).toBe(1);
    saved.players[0].stats.sold = 20;
    for (let i = 0; i < 11; i++) saved.step();
    expect(saved.winner).toBe(0);
  });
  test('Arnis hat Bauplatz am Wasser und eine zusammenhängende Schiffsroute', () => {
    const w = world(2);
    const fishery = place(w, 'heringszaun');
    place(w, 'raeucherei');
    w.step();
    const c = client(w);
    const path = tradePath(c, c.buildings.get(fishery.id)!, true);
    expect(path.length).toBeGreaterThan(2);
    expect(path.every(i => c.vis[i] && isWater(c.map.terrain[i]))).toBe(true);
    expect(path.at(-1)).toBe(path[0]);
    w.players[0].stats.sold = 50;
    for (let i = 0; i < 1800 && w.winner < 0; i++) w.step();
    expect(w.winner).toBe(0);
  });
  test('Aufgeben beendet den Auftrag ohne Sieg, Aufstieg gesperrt', () => {
    const w = world(0);
    const dz = [...w.ents.values()].find(e => e.owner === 0 && e.type === 'dorfzentrum')!;
    if (dz.kind !== 'b') throw Error();
    expect(w.ageBlock(dz)).toContain('Chronik');
    w.queueCommand(0, { c: 'resign' });
    w.step();
    expect(w.winner).toBe(1);
  });
});

describe('Wirtschaft und Küste', () => {
  test('Engpass enthält Reserve, unbesetzten Hof und keine fremden Betriebe', () => {
    const w = world(0);
    const farm = place(w, 'bauernhof');
    const mill = place(w, 'muehle');
    w.players[0].res.getreide = 41;
    w.step();
    const rows = production(client(w));
    expect(rows).toHaveLength(2);
    expect(rows.find(r => r.id === farm.id)?.status).toContain('Arbeiter zuweisen');
    expect(rows.find(r => r.id === mill.id)?.status).toContain('3 Getreide');
  });
  test('Verkauf nennt nur dem Besitzer den Markt, Fuhrwerk bleibt auf erkundetem Land', () => {
    const w = world(0);
    place(w, 'bauernhof');
    place(w, 'muehle');
    const market = place(w, 'markt');
    w.players[0].res.waren = 10;
    w.queueCommand(0, { c: 'auto', b: market.id, on: true });
    w.step();
    expect(new Snapshotter(0).make(w, true).ev).toContainEqual(expect.objectContaining({e: 'sold', b: market.id}));
    expect(new Snapshotter(1).make(w, true).ev.some(e => e.e === 'sold')).toBe(false);
    const c = client(w), b = c.buildings.get(market.id)!;
    const path = tradePath(c, b, false);
    expect(path.length).toBeGreaterThan(1);
    expect(path.every(i => !c.occ[i] && !c.trees[i] && terrainWalkable(c.map.terrain[i]))).toBe(true);
    c.vis.fill(0);
    expect(tradePath(c, b, false)).toEqual([]);
  });
  test('Tag, Nacht, Regen und Nebel sind aus Spielzeit und Startwert reproduzierbar', () => {
    expect(climate(30, 42).night).toBe(0);
    expect(climate(320, 42).night).toBe(1);
    expect(climate(95, 42).rain).toBe(1);
    expect(climate(170, 42).mist).toBe(1);
    expect(climate(812, 42)).toEqual(climate(812, 42));
  });
});
