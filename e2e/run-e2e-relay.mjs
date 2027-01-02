// Ende-zu-Ende-Test: Relay-Rückfall und Wiederverbinden (Host + drei Mitspieler in getrennten Chromium-Prozessen).
//  Gast 1 verbindet direkt, Gast 2 „immer über den Spielserver“, Gast 3 hat kein WebRTC.
// Aufruf: npm run build && PORT=4173 npm start, dann BASE_URL=http://localhost:4173/ node e2e/run-e2e-relay.mjs
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:4173/';
const EXE = process.env.CHROME ?? '/opt/pw-browsers/chromium';
const ARGS = ['--disable-features=WebRtcHideLocalIpsWithMdns', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'];
const results = [];
const check = (name, ok, info = '') => {
  results.push(ok);
  console.log(`${ok ? '✔' : '✘'} ${name}${info ? ' – ' + info : ''}`);
};

async function newPlayer(label, mode, noRtc = false) {
  const browser = await chromium.launch({ executablePath: EXE, args: ARGS });
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (noRtc) await page.addInitScript(() => delete window.RTCPeerConnection);
  await page.addInitScript((m) => {
    if (location.protocol === 'about:') return;
    localStorage.setItem('angeln-settings-v1', JSON.stringify({ name: 'x', ice: { mode: m, stunUrl: '', turnUrl: '', turnUser: '', turnPass: '' }, tutorialDone: true, renderer: 'canvas' }));
  }, mode);
  await page.goto(BASE);
  return { browser, page, errors, label };
}
const link = (p) => p.page.evaluate(() => ({ via: window.__game.driver.link.via, state: window.__game.driver.link.state }));
const tick = (p) => p.page.evaluate(() => window.__game.client.tick);
const running = async (p) => {
  const t = await tick(p);
  await p.page.waitForFunction((t) => window.__game.client.tick > t + 5 && window.__game.driver.link.state === 'open', t, { timeout: 20000 });
};
const order = (p) =>
  p.page.evaluate(() => {
    const c = window.__game.client;
    const u = [...c.units.values()].find((u) => u.o === c.me && u.t === 'arbeiter');
    window.__game.driver.send({ c: 'move', ids: [u.i], x: u.x + 3, y: u.y + 2 });
    return { id: u.i, x: u.x, y: u.y };
  });
const executed = (o) =>
  H.page.waitForFunction((o) => {
    const u = window.__game.driver.world.ents.get(o.id);
    return Math.hypot(u.x - o.x, u.y - o.y) > 1;
  }, o, { timeout: 15000 }).then(() => true, () => false);

const players = await Promise.all([newPlayer('Host', 'none'), newPlayer('Gast 1', 'none'), newPlayer('Gast 2', 'relay'), newPlayer('Gast 3', 'none', true)]);
const [H, A, B, C] = players;
try {
  await H.page.click('[data-a=host]');
  await H.page.click('[data-a=make]');
  const code = (await H.page.textContent('[data-code]')).trim();
  for (const [p, name] of [[A, 'Anna'], [B, 'Bert'], [C, 'Carla']]) {
    await p.page.click('[data-a=join]');
    await p.page.fill('[data-f=name]', name);
    await p.page.fill('[data-f=code]', code);
    await p.page.click('[data-a=join]');
    await p.page.waitForSelector('h2:has-text("Lobby")', { timeout: 30000 });
    await H.page.waitForFunction((n) => document.querySelector('.lobby-table')?.textContent.includes(n), name);
  }
  check('Drei Gäste in der Lobby: direkt, Relay gewählt, ohne WebRTC', true);
  for (const p of [A, B, C]) await p.page.check('[data-f=ready]');
  await H.page.check('[data-f=ready]');
  await H.page.waitForFunction(() => document.querySelectorAll('.lobby-table .ok').length >= 3);
  await H.page.click('[data-a=start]');
  for (const p of players) await p.page.waitForFunction(() => window.__game?.client?.units?.size > 0, null, { timeout: 30000 });
  const via = [await link(A), await link(B), await link(C)].map((l) => l.via);
  check('Gast 1 spielt direkt, Gast 2 und 3 über das Relay', via.join() === 'direct,relay,relay', via.join());
  await Promise.all([A, B, C].map(running));
  check('Befehl über das Relay wird beim Host ausgeführt', await executed(await order(C)));
  const lat = await B.page.textContent('#netinfo');
  check('Anzeige nennt das Relay', /Relay/.test(lat), lat);
  const size = await H.page.evaluate(() => {
    const d = window.__game.driver, g = d.guests[1], sent = [];
    const send = g.link.send.bind(g.link);
    g.link.send = (o) => (sent.push(JSON.stringify(o).length), send(o));
    return new Promise((r) => setTimeout(() => r({ perSec: Math.round(sent.reduce((a, b) => a + b, 0) / 6), max: Math.max(...sent) }), 6000));
  });
  check('Zustände passen durch das Relay', size.max < 256 * 1024, `${size.perSec} Bytes/s je Gast, größte Nachricht ${size.max}`);

  // ---------- Direkte Verbindung reißt beim Host ab: Gast 1 wechselt ohne Zutun auf das Relay
  await H.page.evaluate(() => {
    const l = window.__game.driver.guests[0].link;
    l.direct.pc.close();
    l.direct.onClose('Test'); // lokales close() löst beim Aufrufer kein Ereignis aus
  });
  await A.page.waitForFunction(() => window.__game.driver.link.via === 'relay', null, { timeout: 20000 });
  await running(A);
  check('Direkte Verbindung reißt ab: Partie läuft über das Relay weiter', (await link(A)).via === 'relay');
  check('Keine KI-Übernahme', await H.page.evaluate(() => !window.__game.driver.world.players[1].isAI));

  // ---------- Relay-Leitung des Gasts reißt ab; ein Befehl während der Unterbrechung geht nicht verloren
  const cut = await B.page.evaluate(() => {
    const d = window.__game.driver, c = window.__game.client;
    d.link.relay.ws.close();
    d.link.relay.lost(d.link.relay.ws);
    const u = [...c.units.values()].find((u) => u.o === c.me && u.t === 'arbeiter');
    d.send({ c: 'move', ids: [u.i], x: u.x + 3, y: u.y + 2 });
    return { id: u.i, x: u.x, y: u.y, state: d.link.state, net: document.getElementById('netinfo').textContent };
  });
  check('Unterbrechung wird angezeigt', cut.state === 'reconnecting' && /verbinde neu/.test(cut.net), cut.net);
  await running(B);
  check('Befehl während der Unterbrechung wird nachgeholt', await executed(cut));

  // ---------- Relay-Leitung des Hosts reißt ab: alle kommen zurück
  await H.page.evaluate(() => {
    const r = window.__game.driver.link.relay;
    r.ws.close();
    r.lost(r.ws);
  });
  await Promise.all([A, B, C].map(running));
  check('Host verliert die Leitung: alle drei Gäste spielen weiter', await H.page.evaluate(() => window.__game.driver.world.players.every((p) => !p.isAI)));

  // ---------- Endgültiges Gehen wird sofort erkannt
  const t0 = Date.now();
  await C.page.goto('about:blank');
  await H.page.waitForFunction(() => window.__game.driver.world.players[3].isAI, null, { timeout: 10000 });
  check('Gast schließt die Seite: KI übernimmt sofort', true, `${Date.now() - t0} ms`);
  await H.page.goto('about:blank');
  for (const p of [A, B]) await p.page.waitForSelector('h2:has-text("Verbindung beendet")', { timeout: 10000 });
  check('Host schließt die Seite: Gäste erfahren es sofort', true);
  const errs = players.flatMap((p) => p.errors);
  check('Keine Skriptfehler', errs.length === 0, errs.join(' | '));
} catch (e) {
  check('Ablauf ohne Ausnahme', false, String(e?.stack ?? e));
  for (const p of players) console.log('  ', p.label, p.errors.join(' | '), await p.page.evaluate(() => document.querySelector('[data-st]')?.textContent + ' / ' + document.querySelector('[data-msg]')?.textContent).catch(() => ''));
} finally {
  await Promise.all(players.map((p) => p.browser.close().catch(() => {})));
}
console.log(`\n${results.filter(Boolean).length}/${results.length} Prüfungen bestanden.`);
process.exit(results.every(Boolean) ? 0 : 1);
