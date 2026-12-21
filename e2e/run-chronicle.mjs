// Kapitel, Ton und Produktionsfenster. Spielzeiten und bereits erbrachte Lieferungen im Test vorspulen.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/opt/pw-browsers/chromium' });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 768 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (!r.ok() && r.status() !== 304) errors.push(r.url()); });
  const shot = async name => {
    if (process.env.SHOTS) await page.screenshot({path: process.env.SHOTS + '/' + name + '.png'});
  };
  await page.addInitScript(() => {
    window.decoded = 0;
    const decode = AudioContext.prototype.decodeAudioData;
    AudioContext.prototype.decodeAudioData = async function (...args) {
      const result = await decode.apply(this, args);
      window.decoded++;
      return result;
    };
  });
  const click = a => page.locator('[data-a="' + a + '"]:visible').click();
  await page.goto(process.env.BASE_URL ?? 'http://localhost:5173/');
  await page.evaluate(() => localStorage.setItem('angeln-settings-v1', JSON.stringify({name:'Tester', renderer:'canvas', tutorialDone:true})));
  await page.reload();
  await shot('home09');
  await click('campaign');
  await shot('chronicle');
  assert.equal(await page.locator('[data-ch]:disabled').count(), 2);
  for (const [width, height] of [[320,568], [390,844], [844,390]]) {
    await page.setViewportSize({width,height});
    await shot('chronicle' + width);
    assert.ok(await page.locator('.menu-box').evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  await page.setViewportSize({width:1280, height:768});
  await click('begin');
  await page.waitForFunction(() => window.__game?.client.campaign && window.decoded === 15);
  await shot('world');
  await page.evaluate(() => {
    const w = window.__game.driver.world;
    const { x, y } = w.map.slots[1];
    w.addBuilding('bauernhof', 0, x + 4, y, true);
    w.addBuilding('muehle', 0, x - 3, y, true);
    const m = w.addBuilding('markt', 0, x + 1, y + 5, true);
    w.players[0].res.waren = 30;
    w.queueCommand(0, { c: 'sell', b: m.id });
  });
  await page.waitForFunction(() => window.__game.coast.routes.journeys.length);
  await page.waitForTimeout(500);
  await shot('cart');
  await page.keyboard.press('p');
  assert.equal(await page.locator('.objective').count(), 2);
  await shot('ledger');
  await page.setViewportSize({width:320,height:568});
  await shot('ledger320');
  assert.ok(await page.locator('#dialog .panel').evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.locator('.ledger-row.warn').first().click();
  assert.ok(await page.evaluate(() => window.__game.selected.size === 1 && !window.__game.driver.paused));
  await page.setViewportSize({width:1280,height:768});
  await page.evaluate(() => { window.__game.driver.world.tick = 3500; });
  await page.waitForTimeout(500);
  await shot('night');
  await page.keyboard.press('Escape');
  await page.uncheck('[data-environment=weather]');
  await page.uncheck('[data-environment=ambient]');
  await click('save');
  await click('resume');
  await page.evaluate(() => {
    const w = window.__game.driver.world;
    w.players[0].stats.gathered.getreide = 45;
    w.players[0].stats.gathered.waren = 12;
  });
  await page.locator('[data-next]').click();
  assert.equal(await page.locator('[data-ch="1"]').getAttribute('aria-pressed'), 'true');
  await click('back');
  await click('load');
  await page.waitForFunction(() => window.__game?.client.campaign && window.__game.driver.world.opts.chapter === 0);
  assert.equal(await page.locator('.coast').count(), 1);
  assert.ok(await page.evaluate(() => !window.__game.coast.weather && !window.__game.coast.ambient));
  assert.deepEqual(errors, []);
  console.log('OK · Chronik, 15 Sounds, Fuhrwerk, Engpässe, Zielerfüllung, Freischaltung, Speichern und Laden');
} finally { await browser.close(); }
