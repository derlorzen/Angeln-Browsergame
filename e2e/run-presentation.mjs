// Menü, Kartenwechsel, Ton und Schnellzugriffe im ausgelieferten Spiel prüfen.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/opt/pw-browsers/chromium' });
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (!r.ok() && r.status() !== 304) errors.push(r.url()); });
  await page.addInitScript(() => {
    window.decoded = 0;
    window.played = 0;
    const decode = AudioContext.prototype.decodeAudioData;
    AudioContext.prototype.decodeAudioData = async function (...args) {
      const result = await decode.apply(this, args);
      window.decoded++;
      return result;
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer && this.buffer.duration !== .5) window.played++;
      return start.apply(this, args);
    };
  });
  const click = action => page.locator(`[data-a="${action}"]`).click();
  const select = (field, value) => page.selectOption(`[data-f="${field}"]`, value);
  await page.goto(process.env.BASE_URL ?? 'http://localhost:5173/');
  await click('settings');
  await page.waitForFunction(() => window.decoded === 12);
  await select('artStyle', 'cartoon');
  await select('renderer', 'canvas');
  await page.locator('#volume').fill('32');
  await click('save');
  await page.waitForFunction(() => window.played > 0);
  await click('back');
  await click('sound');
  await page.reload();
  assert.equal(await page.locator('[data-a=sound]').getAttribute('aria-pressed'), 'false');
  await click('sound');
  await click('settings');
  assert.equal(await page.locator('#volume').inputValue(), '32');
  assert.equal(await page.locator('[data-f=artStyle]').inputValue(), 'cartoon');
  await select('artStyle', 'realistic');
  await click('save');
  await click('back');
  console.log('OK: 12 Sounds dekodiert, Sample gestartet, Lautstärke, Ton und Grafikstil gespeichert');
  await click('sp');
  const preview = page.locator('.map-preview canvas');
  await select('map', 'zufall');
  assert.equal(await preview.isVisible(), false);
  for (const map of ['foerde', 'danewerk', 'eider', 'marsch', 'ribe', 'random', 'schlei']) {
    await select('map', map);
    assert.ok(await preview.isVisible());
    await select('n', '3');
    await select('slot', '3');
    assert.equal(await preview.getAttribute('width'), '640');
    await select('n', '1');
    assert.equal(await preview.getAttribute('width'), '512');
    assert.equal(await page.locator('[data-f=slot]').inputValue(), '0');
  }
  await select('slot', '1');
  assert.match(await preview.getAttribute('aria-label'), /Arnis/);
  console.log('OK: Kartenwechsel, Größenwechsel, Startplatz');
  await click('go');
  await page.waitForFunction(() => window.__game?.client.units.size > 0);
  await page.locator('.shortcuts [aria-label="Freie Arbeiter"]').click();
  assert.equal(await page.evaluate(() => {
    const g = window.__game;
    return g.client.units.get([...g.selected][0])?.t;
  }), 'arbeiter');
  await page.keyboard.press('h');
  await page.waitForFunction(() => [...document.querySelectorAll('#screen-game img')].every(i => i.complete && i.naturalWidth));
  assert.deepEqual(errors, []);
  console.log('OK: Schnellauswahl und Spielgrafiken, keine Lade- oder Skriptfehler');
} finally {
  await browser.close();
}
