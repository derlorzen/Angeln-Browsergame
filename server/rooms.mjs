// Vermittlung (Signaling) für den Mehrspielermodus: Der Host eröffnet einen Raum und erhält einen kurzen
// Spielcode; Mitspieler treten mit diesem Code bei. Über den Raum laufen nur die WebRTC-Verbindungsangebote
// (je wenige Kilobyte). Die Partie selbst läuft danach direkt zwischen den Browsern.
// Gelingt die direkte Verbindung nicht oder reißt sie ab, reicht das Relay (WebSocket /api/relay) die Nachrichten
// zwischen Host und Gast durch. Es wertet sie nicht aus und speichert nichts.
// Läuft im Produktionsserver und im Vite-Entwicklungsserver; einzige Abhängigkeit ist „ws“.
import { WebSocketServer } from 'ws';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // ohne I, L, O, 0, 1 (verwechslungsarm)
const CODE_LEN = 6;
const MAX_GUESTS = 3;
const MAX_ROOMS = 500;
const MAX_BODY = 64 * 1024;
const MAX_QUEUE = 50;
const ROOM_IDLE_MS = 3 * 60 * 60 * 1000;
const HEARTBEAT_MS = 20000;
/** Laufende Partie ohne Host am Relay: nach dieser Frist wird der Raum aufgeräumt. */
const HOST_GONE_MS = 5 * 60 * 1000;
const RELAY_BEAT_MS = 5000;
const RELAY_MAX_FRAME = 300 * 1024;
/** Rückstau zu einem langsamen Gast: darüber wird verworfen, danach fordert das Relay einen Vollzustand an. */
const RELAY_MAX_BUFFER = 1024 * 1024;
/** Erlaubte Datenrate je Teilnehmer (Bytes/s, Puffer = 5 s). Der Host versorgt bis zu drei Gäste. */
const RELAY_RATE = { host: 3 * 1024 * 1024, guest: 128 * 1024 };

/** @param {number} n */
function randomToken(n = 24) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => (b % 36).toString(36)).join('');
}
function randomCode() {
  const a = new Uint8Array(CODE_LEN);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => ALPHABET[b % ALPHABET.length]).join('');
}
/** Eingabe säubern: Bindestriche/Leerzeichen weg, Großbuchstaben. */
export function normalizeCode(raw) {
  return String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
}
const cleanName = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 20) : '') || 'Gast';

/**
 * @param {{ now?: () => number }} [opts]
 */
export function createRooms(opts = {}) {
  const now = opts.now ?? (() => Date.now());
  /** @type {Map<string, any>} */
  const rooms = new Map();
  /** @type {Map<string, {n: number, t: number}>} */
  const rate = new Map();

  const limited = (ip, max) => {
    const t = now();
    const r = rate.get(ip);
    if (!r || t - r.t > 60000) {
      rate.set(ip, { n: 1, t });
      return false;
    }
    r.n++;
    return r.n > max;
  };

  const ipOf = (req) => String(req.headers['x-forwarded-for'] ?? req.socket?.remoteAddress ?? '?').split(',')[0].trim();

  const sweep = () => {
    const t = now();
    for (const [code, room] of rooms) {
      if (t - room.last > ROOM_IDLE_MS || (room.started && !room.host.ws && t - room.hostGone > HOST_GONE_MS)) closeRoom(code, 'Der Raum ist abgelaufen.');
    }
    if (rate.size > 5000) rate.clear();
  };

  const write = (member, e) => {
    try {
      member.res.write(`id: ${e.id}\ndata: ${JSON.stringify(e.msg)}\n\n`);
    } catch {
      member.res = null;
    }
  };
  /**
   * Nachricht an einen Teilnehmer. Jede Nachricht bekommt eine fortlaufende Nummer und bleibt im Protokoll des
   * Teilnehmers; reißt der Ereignisstrom ab, liefert der Server beim Wiederverbinden (Last-Event-ID) alles Verpasste nach.
   */
  const deliver = (member, msg) => {
    if (!member) return false;
    if (member.queue.length >= MAX_QUEUE) member.queue.shift();
    const e = { id: ++member.seq, msg };
    member.queue.push(e);
    if (member.res) write(member, e);
    return true;
  };

  const control = (member, msg) => {
    if (member?.ws?.readyState === 1) member.ws.send(`!${JSON.stringify(msg)}`);
  };
  /** Relay-Verbindung endgültig beenden; der Browser versucht danach kein Wiederverbinden. */
  const hangUp = (member, reason) => {
    const ws = member.ws;
    if (!ws) return;
    control(member, { t: 'gone', reason });
    member.ws = null;
    ws.close(4404);
  };
  const removeGuest = (room, g, reason) => {
    room.guests.delete(g.id);
    hangUp(g, reason);
    try {
      g.res?.end();
    } catch {
      /* schon zu */
    }
  };

  const closeRoom = (code, reason) => {
    const room = rooms.get(code);
    if (!room) return;
    rooms.delete(code);
    for (const m of [room.host, ...room.guests.values()]) {
      deliver(m, { t: 'closed', reason });
      hangUp(m, reason);
      try {
        m.res?.end();
      } catch {
        /* schon zu */
      }
    }
  };

  const memberOf = (room, token) => {
    if (typeof token !== 'string' || !token) return null;
    if (room.host.token === token) return room.host;
    for (const g of room.guests.values()) if (g.token === token) return g;
    return null;
  };

  const send = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  const readBody = (req) =>
    new Promise((resolve) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX_BODY) {
          resolve(null);
          req.destroy();
        } else chunks.push(c);
      });
      req.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
        } catch {
          resolve(null);
        }
      });
      req.on('error', () => resolve(null));
    });

  const sweepTimer = setInterval(sweep, 60000);
  sweepTimer.unref?.();

  const wss = new WebSocketServer({ noServer: true, clientTracking: true, maxPayload: RELAY_MAX_FRAME, perMessageDeflate: { threshold: 1024, zlibDeflateOptions: { level: 1 }, serverNoContextTakeover: true, clientNoContextTakeover: true } });

  /** Nachrichten tragen vorn die Nummer der Gegenstelle („2:…“), Steuernachrichten ein „!“. */
  const relayFrame = (room, member, data, isBinary) => {
    const isHost = member === room.host;
    const t = now();
    const max = isHost ? RELAY_RATE.host : RELAY_RATE.guest;
    member.budget = Math.min(max * 5, member.budget + ((t - member.budgetAt) / 1000) * max) - data.length;
    member.budgetAt = t;
    if (isBinary || member.budget < 0) return hangUp(member, 'Zu viele Daten über das Relay.');
    room.last = t;
    const text = data.toString('utf8');
    if (text[0] === '!') {
      // einziger Steuerbefehl: Der Host entfernt einen Gast
      const g = isHost && room.guests.get(Number(text.slice(1)));
      if (g) removeGuest(room, g, 'Der Host hat die Verbindung beendet.');
      return;
    }
    const k = text.indexOf(':');
    if (k < 1 || k > 6) return;
    const target = isHost ? room.guests.get(Number(text.slice(0, k))) : room.host;
    if (target?.ws?.readyState !== 1) return;
    if (target.ws.bufferedAmount > RELAY_MAX_BUFFER) {
      target.lag = true;
      return;
    }
    if (target.lag) {
      if (target.ws.bufferedAmount > RELAY_MAX_BUFFER / 8) return;
      target.lag = false;
      control(member, { t: 'peer', id: target.id, up: true });
    }
    target.ws.send(`${member.id}:${text.slice(k + 1)}`);
  };

  const relayJoin = (room, member, ws) => {
    const isHost = member === room.host;
    const others = () => (isHost ? [...room.guests.values()] : [room.host]);
    const old = member.ws;
    member.ws = ws;
    member.lag = false;
    member.budget = isHost ? RELAY_RATE.host : RELAY_RATE.guest;
    member.budgetAt = now();
    room.last = now();
    old?.terminate();
    for (const o of others()) {
      control(o, { t: 'peer', id: member.id, up: true });
      if (o.ws) control(member, { t: 'peer', id: o.id, up: true });
    }
    let alive = true;
    const beat = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
      // Browser sehen Protokoll-Pings nicht; an dieser Nachricht erkennen sie eine tote Leitung
      control(member, { t: 'beat' });
      if (isHost) room.last = now();
    }, RELAY_BEAT_MS * 2);
    ws.on('pong', () => (alive = true));
    ws.on('error', () => undefined);
    ws.on('message', (data, isBinary) => {
      alive = true;
      if (member.ws === ws) relayFrame(room, member, data, isBinary);
    });
    ws.on('close', () => {
      clearInterval(beat);
      if (member.ws !== ws) return; // schon durch eine neue Verbindung ersetzt
      member.ws = null;
      if (isHost) room.hostGone = now();
      for (const o of others()) control(o, { t: 'peer', id: member.id, up: false });
    });
  };

  /**
   * WebSocket-Anfrage /api/relay?code=…&token=… – liefert false, wenn sie nicht zum Relay gehört.
   * @param {import('node:http').IncomingMessage} req
   */
  function upgrade(req, socket, head) {
    const url = new URL(req.url ?? '/', 'http://x');
    if (!/\/api\/relay\/?$/.test(url.pathname)) return false;
    const room = rooms.get(normalizeCode(url.searchParams.get('code')));
    const member = room && memberOf(room, url.searchParams.get('token'));
    if (!member && limited(ipOf(req), 60)) {
      socket.destroy();
      return true;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (member) return relayJoin(room, member, ws);
      ws.on('error', () => undefined);
      ws.send(`!${JSON.stringify({ t: 'gone', reason: 'Das Spiel ist auf dem Server nicht mehr geöffnet.' })}`);
      ws.close(4404);
    });
    return true;
  }

  /**
   * Bearbeitet /api/… – liefert false, wenn die Anfrage nicht zur Vermittlung gehört.
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   */
  async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://x');
    const m = /\/api\/(health|rooms)(?:\/([A-Za-z0-9-]{1,12})(?:\/(join|msg|events|close))?)?\/?$/.exec(url.pathname);
    if (!m) return false;
    const ip = ipOf(req);
    if (m[1] === 'health') {
      send(res, 200, { ok: true, rooms: rooms.size });
      return true;
    }
    const code = m[2] ? normalizeCode(m[2]) : '';
    const action = m[3] ?? '';

    // Ereignisstrom (Server-Sent Events) für Host und Gäste
    if (req.method === 'GET' && action === 'events') {
      const room = rooms.get(code);
      const member = room && memberOf(room, url.searchParams.get('token'));
      if (!member) {
        send(res, 404, { error: 'Raum oder Teilnehmer unbekannt.' });
        return true;
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write(': verbunden\n\n');
      try {
        member.res?.end();
      } catch {
        /* alte Verbindung */
      }
      member.res = res;
      const last = Number(req.headers['last-event-id'] ?? url.searchParams.get('last') ?? 0) || 0;
      for (const e of member.queue) if (e.id > last) write(member, e);
      const hb = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          clearInterval(hb);
        }
      }, HEARTBEAT_MS);
      req.on('close', () => {
        clearInterval(hb);
        if (member.res === res) member.res = null;
      });
      return true;
    }
    if (req.method !== 'POST') {
      send(res, 405, { error: 'Nur POST.' });
      return true;
    }
    const body = await readBody(req);
    if (!body || typeof body !== 'object') {
      send(res, 400, { error: 'Ungültige Anfrage.' });
      return true;
    }

    // Raum eröffnen
    if (!code) {
      if (limited(ip, 20)) { send(res, 429, { error: 'Zu viele neue Räume – bitte kurz warten.' }); return true; }
      sweep();
      if (rooms.size >= MAX_ROOMS) { send(res, 503, { error: 'Der Server ist gerade voll. Bitte später erneut versuchen.' }); return true; }
      let c = randomCode();
      for (let k = 0; k < 20 && rooms.has(c); k++) c = randomCode();
      const host = { id: 0, token: randomToken(), name: cleanName(body.name), queue: [], seq: 0, res: null, ws: null };
      rooms.set(c, { code: c, host, guests: new Map(), nextId: 1, open: true, started: false, hostGone: 0, last: now(), max: Math.min(MAX_GUESTS, Math.max(1, Number(body.max) | 0 || MAX_GUESTS)) });
      send(res, 200, { code: c, token: host.token });
      return true;
    }
    const room = rooms.get(code);
    if (!room) {
      if (limited(ip, 60)) { send(res, 429, { error: 'Zu viele Versuche – bitte kurz warten.' }); return true; }
      send(res, 404, { error: 'Zu diesem Spielcode gibt es kein offenes Spiel. Bitte den Code prüfen.' });
      return true;
    }
    room.last = now();

    if (action === 'join') {
      if (!room.open) { send(res, 409, { error: 'Dieses Spiel hat bereits begonnen.' }); return true; }
      if (room.guests.size >= room.max) { send(res, 409, { error: 'Dieses Spiel ist bereits voll.' }); return true; }
      const g = { id: room.nextId++, token: randomToken(), name: cleanName(body.name), queue: [], seq: 0, res: null, ws: null };
      room.guests.set(g.id, g);
      deliver(room.host, { t: 'join', id: g.id, name: g.name });
      send(res, 200, { token: g.token, id: g.id, host: room.host.name });
      return true;
    }
    const member = memberOf(room, body.token);
    if (!member) {
      send(res, 403, { error: 'Unbekannter Teilnehmer.' });
      return true;
    }
    if (action === 'msg') {
      const to = Number(body.to);
      if (typeof body.data !== 'string' || body.data.length > 48000) { send(res, 400, { error: 'Nachricht ungültig.' }); return true; }
      // Gäste dürfen nur dem Host schreiben, der Host jedem Gast
      const target = member === room.host ? room.guests.get(to) : to === 0 ? room.host : null;
      if (!target) { send(res, 404, { error: 'Empfänger unbekannt.' }); return true; }
      deliver(target, { t: 'msg', from: member.id, data: body.data });
      send(res, 200, { ok: true });
      return true;
    }
    if (action === 'close') {
      if (member === room.host) {
        if (body.started) {
          // Partie läuft: keine neuen Beitritte. Der Raum bleibt für Relay und Wiederverbinden der Mitspieler (keep) bestehen.
          room.open = false;
          room.started = true;
          room.hostGone = now();
          const keep = Array.isArray(body.keep) ? body.keep : [];
          for (const g of [...room.guests.values()]) {
            if (keep.includes(g.id)) continue;
            deliver(g, { t: 'closed', reason: 'Die Partie hat begonnen.' });
            removeGuest(room, g, 'Die Partie hat begonnen.');
          }
        } else closeRoom(code, typeof body.reason === 'string' ? body.reason.slice(0, 200) : 'Der Host hat das Spiel geschlossen.');
      } else {
        removeGuest(room, member, 'Ihr habt das Spiel verlassen.');
        deliver(room.host, { t: 'leave', id: member.id });
        control(room.host, { t: 'left', id: member.id });
      }
      send(res, 200, { ok: true });
      return true;
    }
    send(res, 404, { error: 'Unbekannte Aktion.' });
    return true;
  }

  const stop = () => {
    clearInterval(sweepTimer);
    for (const ws of wss.clients) ws.terminate();
  };
  return { handle, upgrade, rooms, stop };
}
