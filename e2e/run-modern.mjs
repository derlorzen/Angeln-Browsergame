// Vom Einstellungsmenü bis zum Wechsel in der laufenden Partie.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const webgl = !!process.env.WEBGL;
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? '/opt/pw-browsers/chromium',
  args: webgl ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] : [],
});
try {
  for (const mobile of webgl ? [false] : [false, true]) {
    const label = mobile ? 'touch' : webgl ? 'webgl' : 'canvas';
    const page = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: webgl ? 850 : 1190, height: 740 },
      hasTouch: mobile, isMobile: mobile,
    });
    const errors = [], models = new Set();
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', r => {
      if (!r.ok() && r.status() !== 304) errors.push(r.url());
      if (r.url().includes('/modern/')) models.add(r.url().split('/').pop());
    });
    page.on('console', m => { if (m.text().includes('Grafik nicht verfügbar')) errors.push(m.text()); });
    const shot = async name => {
      if (process.env.SHOTS) await page.screenshot({path: `${process.env.SHOTS}/modern-${label}-${name}.png`});
    };
    const click = sel => mobile ? page.tap(sel) : page.click(sel);
    await page.goto(process.env.BASE_URL ?? 'http://localhost:5173/');
    assert.equal(models.size, 0);
    await click('[data-a=settings]');
    await click('[data-art=modern]');
    assert.equal(await page.locator('[data-f=artStyle]').inputValue(), 'modern');
    assert.deepEqual([...models].sort(), ['arbeiter.webp', 'home0.webp']);
    await shot('menu');
    await page.selectOption('[data-f=renderer]', webgl ? 'auto' : 'canvas');
    await click('[data-a=save]');
    await page.reload();
    await click('[data-a=sp]');
    const hall = await page.locator('.faction-card img').first().getAttribute('src');
    await click('[data-a=go]');
    await page.waitForFunction(() => window.__game?.client.units.size > 0);
    assert.equal(await page.evaluate(() => window.__game.renderer.kind), webgl ? 'webgl' : 'canvas');
    assert.equal(await page.locator('#screen-game').getAttribute('data-style'), 'modern');
    assert.ok(models.has('hall4.webp') && models.has('eiche.webp') && models.has('panzer.webp'));
    await page.evaluate(() => { window.__game.renderer.cam.z = 1.65; });
    await page.waitForTimeout(500);
    await shot('play');
    await page.keyboard.press('h');
    await page.waitForSelector('#selinfo .portrait');
    const portrait = page.locator('#selinfo .portrait');
    assert.equal(await portrait.getAttribute('src'), hall);
    // Das Dach des Uhrturms ist türkis. Der alte Stil hat an dieser Stelle keinen Turm.
    assert.ok(await portrait.evaluate(img => {
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(25, 7, 14, 17).data;
      return data.some((r, i) => i % 4 === 0 && data[i + 1] > 120 && data[i + 2] > 110 && r < 130);
    }));
    // Identisches Boot einmal hinter dem Turm und einmal vor dem Dorfzentrum.
    // Die Testszene bekommt eigene Belegungsdaten und verändert die Partie nicht.
    const [behind, front] = await page.evaluate(() => {
      const game = window.__game;
      const c = Object.create(game.client);
      const hall = [...c.buildings.values()].find(b => b.t === 'dorfzentrum' && b.o === c.me);
      c.buildings = new Map([[hall.i, hall]]);
      c.vis = new Uint8Array(c.vis.length).fill(1);
      c.occ = new Int32Array(c.vis.length);
      c.trees = new Uint8Array(c.vis.length);
      const routes = Object.create(game.coast.routes);
      routes.scanned = Math.floor(c.tick / 40);
      const canvas = document.createElement('canvas');
      const r = game.renderer;
      canvas.width = r.vw;
      canvas.height = r.vh;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      return [-1, 3].map(offset => {
        const tile = (hall.y + offset) * c.map.w + hall.x + offset;
        routes.journeys = [{ origin: hall.i, tiles: [tile, tile + 1], start: 0, ship: true }];
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        routes.draw(ctx, c, r, 0, new Set());
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let count = 0;
        for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 128) count++;
        return count;
      });
    });
    assert.ok(front > 100 && behind < front / 2, 'Das Dorfzentrum verdeckt das Boot auf der Rückseite');
    await page.keyboard.press('Escape');
    const state = () => page.evaluate(() => {
      const g = window.__game;
      return { cam: g.renderer.cam, selection: [...g.selected], tick: g.client.tick };
    });
    const before = await state();
    assert.ok(before.selection.length);
    for (const style of ['realistic', 'modern']) {
      await page.selectOption('#dialog select[data-f=artStyle]', style);
      await page.waitForFunction(() => !window.__game.switchingArt);
      assert.equal(await page.locator('#screen-game').getAttribute('data-style'), style);
      assert.deepEqual(await state(), before);
      assert.equal((await portrait.getAttribute('src')) === hall, style === 'modern');
    }
    await click('#dialog [data-a=resume]');
    await page.waitForFunction(tick => window.__game.client.tick > tick, before.tick);
    await shot('resumed');
    assert.deepEqual(errors, []);
    console.log(`OK ${label}: ${models.size} Modelle, Vorschau, Speicherung, Wechsel und Fortsetzung`);
    await page.close();
  }
} finally {
  await browser.close();
}
