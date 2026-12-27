import { readFileSync, readdirSync } from 'node:fs';
import { BUILDING_TYPES, BUILDINGS, UNIT_TYPES } from '../src/data/defs';
import { GROUND_KINDS, MODERN_ASSETS, modelName, TREE_SPECIES } from '../src/render/modern';
import { describe, it, expect } from 'vitest';
import { ART_STYLE_NAMES, getArtStyle, parseArtStyle, setArtStyle } from '../src/render/artstyles';

describe('Grafikpakete', () => {
  it('liest alte und fehlerhafte Einstellungen kompatibel', () => {
    // Standard ist seit der Grafiküberarbeitung der gemalte Stil
    expect(parseArtStyle(undefined)).toBe('realistic');
    expect(parseArtStyle('unbekannt')).toBe('realistic');
    expect(parseArtStyle('cartoon')).toBe('cartoon');
    expect(parseArtStyle('retro')).toBe('retro');
    expect(parseArtStyle('modern')).toBe('modern');
  });
  it('kann umschalten, ohne den Spielzustand zu verändern', () => {
    const before = getArtStyle();
    setArtStyle('cartoon');
    expect(getArtStyle()).toBe('cartoon');
    setArtStyle('realistic');
    expect(getArtStyle()).toBe('realistic');
    setArtStyle(before);
  });
  it('hat Namen für alle auswählbaren Stile', () => {
    expect(Object.keys(ART_STYLE_NAMES)).toEqual(['retro', 'realistic', 'cartoon', 'modern']);
  });
});

describe('3D-Miniaturen', () => {
  function dimensions(name: string) {
    const data = readFileSync(`public/modern/${name}.webp`);
    expect(data.toString('ascii', 8, 16)).toBe('WEBPVP8X');
    expect(data[20] & 16).toBe(16); // Transparenz
    return [1 + data.readUIntLE(24, 3), 1 + data.readUIntLE(27, 3)];
  }

  it('liefert alle WebP-Dateien genau einmal aus', () => {
    const files = [
      ...readdirSync('public/modern').filter(f => f !== 'ground'),
      ...readdirSync('public/modern/ground').map(f => 'ground/' + f),
    ];
    expect(MODERN_ASSETS.map(name => name + '.webp').sort()).toEqual(files.sort());
  });
  it('hat Bodenkacheln für jede Bodenart, Variante und Wegmaske in Kachelgröße', () => {
    // Böden sind deckend (einfaches WebP), Wege brauchen Transparenz (erweitertes WebP)
    const opaque = (name: string) => {
      const data = readFileSync(`public/modern/${name}.webp`);
      expect(data.toString('ascii', 8, 16)).toBe('WEBPVP8 ');
      return [data.readUInt16LE(26) & 0x3fff, data.readUInt16LE(28) & 0x3fff];
    };
    for (const k of GROUND_KINDS) for (const v of [0, 1, 2, 3]) expect(opaque(`ground/${k}-${v}`)).toEqual([128, 64]);
    for (let m = 0; m < 16; m++) expect(dimensions(`ground/road-${m}`)).toEqual([128, 64]);
  });
  it('exportiert zu jedem Motiv ein 3D-Modell (glTF)', () => {
    const models = MODERN_ASSETS.filter(name => !name.startsWith('ground/'));
    expect(readdirSync('public/models').sort()).toEqual(models.map(name => name + '.glb').sort());
    for (const name of models) {
      const data = readFileSync(`public/models/${name}.glb`);
      expect(data.toString('ascii', 0, 4)).toBe('glTF');
      expect(data.readUInt32LE(4)).toBe(2);
    }
  });
  it('passt zu den Ankern aller Gebäude, Hausvarianten und Epochen', () => {
    for (const t of BUILDING_TYPES) {
      const expected = BUILDINGS[t].w === 3 ? [448, 420] : [328, 320];
      for (const age of [1, 2, 3, 4]) {
        for (const variant of t === 'wohnhaus' ? [0, 1, 2] : [0]) {
          expect(dimensions(modelName(t, age, variant))).toEqual(expected);
        }
      }
    }
  });
  it('enthält neun Animationsbilder pro Einheit und die acht Baumarten', () => {
    for (const t of UNIT_TYPES) expect(dimensions(t)).toEqual([3 * 160, 3 * 184]);
    for (const sp of TREE_SPECIES) expect(dimensions(sp)).toEqual([192, 248]);
  });
});
