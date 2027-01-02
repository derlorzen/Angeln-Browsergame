// Relay über den eigenen Spielserver (WebSocket /api/relay, server/rooms.mjs): Rückfall, wenn die direkte
// WebRTC-Verbindung nicht zustande kommt oder abreißt.
//  - Der Host hält seinen WebSocket dauerhaft bereit, ein Gast öffnet ihn erst bei Bedarf.
//  - Sobald ein Gast am Relay erscheint, gilt für ihn auf beiden Seiten nur noch dieser Weg.
//  - Bei Abbrüchen verbindet sich der WebSocket selbst neu; RoomLink meldet onPause/onResume an das Spiel.
import { MAX_INBOUND_BYTES, type GameLink, type LinkState, type PeerLink } from './peer';

/** So lange wartet das Spiel auf die Rückkehr eines Mitspielers bzw. des Hosts. */
export const RECONNECT_MS = 60000;
/** Der Server meldet sich alle 10 s; bleibt das aus, ist die Leitung tot. */
const SILENCE_MS = 22000;
const RETRY_MAX_MS = 5000;

export class Relay {
  private ws: WebSocket | null = null;
  private retry = 0;
  private retryTimer = 0;
  private watchdog = 0;
  private wanted = false;
  private links = new Map<number, RoomLink>();

  /** @param onGuestDone Gast: Verbindung endgültig beendet, Raum verlassen */
  constructor(private readonly url: string, readonly isHost: boolean, private readonly onGuestDone: () => void) {}

  /** Verbindung zu einer Gegenstelle anlegen (Gast: immer 0 = Host). */
  link(peer: number): RoomLink {
    const l = new RoomLink(this, peer);
    this.links.set(peer, l);
    return l;
  }

  connect(): void {
    if (this.wanted) return;
    this.wanted = true;
    this.open();
  }

  private open(): void {
    window.clearTimeout(this.retryTimer);
    if (!this.wanted) return;
    const ws = new WebSocket(this.url);
    this.ws = ws;
    this.feed(ws);
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.retry = 0;
      this.feed(ws);
    };
    ws.onmessage = (e) => {
      if (this.ws !== ws || typeof e.data !== 'string') return;
      this.feed(ws);
      this.receive(e.data);
    };
    ws.onclose = () => this.lost(ws);
  }

  private feed(ws: WebSocket): void {
    window.clearTimeout(this.watchdog);
    this.watchdog = window.setTimeout(() => {
      // close() allein kann bei toter Leitung lange auf die Gegenseite warten
      ws.close();
      this.lost(ws);
    }, SILENCE_MS);
  }

  private lost(ws: WebSocket): void {
    if (this.ws !== ws) return;
    this.ws = null;
    window.clearTimeout(this.watchdog);
    if (!this.wanted) return;
    for (const l of [...this.links.values()]) l.peerDown();
    const wait = Math.min(RETRY_MAX_MS, 400 * 2 ** this.retry++) * (0.75 + Math.random() / 2);
    this.retryTimer = window.setTimeout(() => this.open(), wait);
  }

  private receive(text: string): void {
    if (text[0] !== '!') {
      const k = text.indexOf(':');
      if (k > 0 && text.length <= MAX_INBOUND_BYTES) this.links.get(Number(text.slice(0, k)))?.receive(text.slice(k + 1));
      return;
    }
    let m: { t?: string; id?: number; up?: boolean; reason?: string };
    try {
      m = JSON.parse(text.slice(1));
    } catch {
      return;
    }
    if (m.t === 'gone') {
      this.stop();
      const reason = typeof m.reason === 'string' ? m.reason.slice(0, 200) : 'Das Relay wurde beendet.';
      for (const l of [...this.links.values()]) l.relayGone(reason);
    } else if (m.t === 'left' && m.id !== undefined) this.links.get(m.id)?.fail('hat das Spiel verlassen.');
    else if (m.t === 'peer' && m.id !== undefined) {
      const l = this.links.get(m.id);
      if (l) m.up ? l.peerUp() : l.peerDown();
      else if (this.isHost && m.up) {
        // kommt nach Ablauf der Wartezeit zurück: Platz ist vergeben
        this.send(m.id, JSON.stringify({ t: 'bye', reason: 'Die Wartezeit zum Wiederverbinden ist abgelaufen.' }));
        this.drop(m.id);
      }
    }
  }

  send(to: number, text: string): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(`${to}:${text}`);
    return true;
  }

  private drop(id: number): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(`!${id}`);
  }

  get buffered(): number {
    return this.ws?.bufferedAmount ?? 0;
  }

  /** Verbindung ist endgültig beendet (von RoomLink aufgerufen). kick: Gast auch am Server entfernen. */
  forget(l: RoomLink, kick: boolean): void {
    if (this.links.get(l.peer) !== l) return;
    this.links.delete(l.peer);
    if (!this.isHost) this.onGuestDone();
    else if (kick) this.drop(l.peer);
  }

  private stop(): void {
    this.wanted = false;
    window.clearTimeout(this.retryTimer);
    window.clearTimeout(this.watchdog);
    this.ws?.close();
    this.ws = null;
  }

  close(): void {
    this.stop();
    for (const l of [...this.links.values()]) l.relayGone('Verbindung beendet.');
  }
}

/** Verbindung zu einem Mitspieler über den Spielcode-Raum: erst direkt, bei Bedarf über das Relay. */
export class RoomLink implements GameLink {
  state: LinkState = 'connecting';
  via: 'direct' | 'relay' = 'direct';
  direct: PeerLink | null = null;
  onOpen: () => void = () => {};
  onMessage: (data: unknown) => void = () => {};
  onClose: (reason: string) => void = () => {};
  onPause: () => void = () => {};
  onResume: () => void = () => {};
  private grace = 0;
  private fallback = 0;
  private relayOk = true;

  constructor(readonly relay: Relay, readonly peer: number) {}

  private get done(): boolean {
    return this.state === 'closed' || this.state === 'failed';
  }

  /** Direkten Weg festlegen (WebRTC-Aufbau läuft noch). */
  useDirect(link: PeerLink): void {
    if (this.done || this.via === 'relay') return link.close();
    this.direct = link;
    link.graceMs = 4000;
    link.onOpen = () => {
      if (this.direct === link) this.up();
    };
    link.onMessage = (m) => {
      if (this.direct === link) this.onMessage(m);
    };
    link.onClose = (reason) => {
      if (this.direct !== link) return;
      this.direct = null;
      if (!this.relayOk) this.fail(reason);
      else if (this.relay.isHost) this.pause(); // der Gast meldet sich über das Relay
      else this.useRelay();
    };
  }

  /** Gast: nach dieser Zeit ohne direkte Verbindung auf das Relay wechseln. */
  fallbackIn(ms: number): void {
    window.clearTimeout(this.fallback);
    this.fallback = window.setTimeout(() => {
      if (this.state === 'connecting') this.useRelay();
    }, ms);
  }

  /** Gast: auf das Relay wechseln. */
  useRelay(): void {
    if (this.done || this.via === 'relay') return;
    this.toRelay();
    this.pause();
    this.relay.connect();
  }

  private toRelay(): void {
    this.via = 'relay';
    window.clearTimeout(this.fallback);
    const d = this.direct;
    this.direct = null;
    d?.close();
  }

  private up(): void {
    window.clearTimeout(this.grace);
    window.clearTimeout(this.fallback);
    const first = this.state === 'connecting';
    this.state = 'open';
    if (first) this.onOpen();
    else this.onResume();
  }

  private pause(): void {
    if (this.state !== 'open') return;
    this.state = 'reconnecting';
    this.grace = window.setTimeout(() => this.fail('Die Verbindung kam nicht rechtzeitig zurück.'), RECONNECT_MS);
    this.onPause();
  }

  // ---- vom Relay aufgerufen
  peerUp(): void {
    if (this.done) return;
    if (this.via !== 'relay') {
      if (!this.relay.isHost) return;
      this.toRelay();
    }
    this.up();
  }
  peerDown(): void {
    if (this.via === 'relay') this.pause();
  }
  relayGone(reason: string): void {
    this.relayOk = false;
    // eine bestehende direkte Verbindung läuft ohne Rückfall weiter
    if (!this.direct) this.fail(reason);
  }
  receive(text: string): void {
    if (this.via !== 'relay' || this.done) return;
    let m: unknown;
    try {
      m = JSON.parse(text);
    } catch {
      return;
    }
    this.onMessage(m);
  }

  send(obj: unknown): boolean {
    if (this.state !== 'open') return false;
    if (this.via === 'direct') return this.direct?.send(obj) ?? false;
    if (this.relay.buffered > 2 * 1024 * 1024) return false;
    return this.relay.send(this.peer, JSON.stringify(obj));
  }

  get buffered(): number {
    return this.via === 'relay' ? this.relay.buffered : this.direct?.buffered ?? 0;
  }

  private end(state: 'closed' | 'failed'): void {
    window.clearTimeout(this.grace);
    window.clearTimeout(this.fallback);
    this.state = state;
    const d = this.direct;
    this.direct = null;
    d?.close();
  }

  fail(reason: string): void {
    if (this.done) return;
    this.end('failed');
    this.relay.forget(this, false);
    this.onClose(reason);
  }

  close(): void {
    if (this.done) return;
    this.end('closed');
    this.relay.forget(this, true);
  }
}
