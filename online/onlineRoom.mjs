/**
 * Online play: one private room of the internet relay (plain JavaScript, unit-tested in src/net/onlineRoom.test.ts;
 * online/worker.ts runs one per room code on Cloudflare). It is the home Wi-Fi relay room (scripts/host/room.mjs) plus
 * what strangers' networks need:
 *
 * - The host's page has a secret key. If its connection breaks off (not a page that was closed), the room waits
 *   `hostGrace` s for that key to come back: guests are told "host-away", then "host-back". Anyone else trying to host
 *   the code meanwhile is refused. After the wait, "host-left" as at home.
 * - Everyone must talk: a guest silent for `guestSilence` s, or a host for `hostSilence` s, is dropped (Cloudflare
 *   gives no ping). Pages send something at least every 2 s; a hidden host window may only manage once a minute.
 * - Limits: frame sizes, frames a second, people in a room, how long a room may sit without guests or last at all.
 *
 * It never reads game frames and keeps nothing: when everyone has gone, the room is gone.
 */
import { RelayRoom } from '../scripts/host/room.mjs';

export const ONLINE_LIMITS = Object.freeze({
  /** Everyone but a host that only watches, and two spare for half-dead connections of people coming back. */
  maxGuests: 10,
  hostGrace: 90,
  guestSilence: 25,
  hostSilence: 150,
  /** A connection that never says a proper hello (s). */
  helloWithin: 10,
  /** A room with a host but no guests (s), and any room at all (s). */
  emptyFor: 45 * 60,
  maxAge: 8 * 60 * 60,
  hostFrame: 65536,
  guestFrame: 8192,
  text: 512,
  /** Frames a second each side may send, on average, with a burst of three seconds' worth. */
  hostRate: 150,
  guestRate: 70,
  /** A host quiet for this long (s) counts as away for its guests, though its connection still looks alive. */
  hostQuiet: 6,
});

const KEY = /^[A-Za-z0-9_-]{16,64}$/;

/** A steady allowance with a burst. */
class Allowance {
  constructor(rate, t) {
    this.rate = rate;
    this.left = rate * 3;
    this.t = t;
  }
  take(t) {
    this.left = Math.min(this.rate * 3, this.left + Math.max(0, t - this.t) * this.rate);
    this.t = t;
    if (this.left < 1) return false;
    this.left -= 1;
    return true;
  }
}

export class OnlineRoom {
  /**
   * @param {{ version: number, now: () => number, limits?: Partial<typeof ONLINE_LIMITS> }} opts `now` in seconds
   */
  constructor(opts) {
    this.version = opts.version;
    this.now = opts.now;
    this.limits = { ...ONLINE_LIMITS, ...opts.limits };
    this.relay = new RelayRoom({ version: opts.version, maxGuests: this.limits.maxGuests, maxFrame: this.limits.hostFrame });
    /** @type {Map<object, { heard: number, since: number, pass: Allowance | null, told: number }>} */
    this.clients = new Map();
    this.key = '';
    /** The host's build of the game: guests need the same one (maps and rules differ between versions). */
    this.build = '';
    /** Guests were told the host went quiet. */
    this.quiet = false;
    /** When the host's connection broke off (-1: it is here, or there is none). */
    this.hostLostAt = -1;
    this.born = this.now();
    this.lastGuest = this.born;
  }

  /** A new connection. */
  open(client) {
    const t = this.now();
    this.clients.set(client, { heard: t, since: t, pass: null, told: -1 });
  }

  text(client, raw) {
    const c = this.clients.get(client);
    if (!c || typeof raw !== 'string') return 'ignored';
    if (raw.length > this.limits.text) return this.drop(client, 'too-big');
    const t = this.now();
    c.heard = t;
    this.hostTalks(client);
    if (this.relay.who(client)) {
      if (!c.pass.take(t)) return this.drop(client, 'too-fast');
      // "Still here": answered, so the page knows its connection works both ways.
      client.send('{"t":"hb"}');
      return 'hb';
    }
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return this.drop(client, 'bad-hello');
    }
    if (!m || m.t !== 'hello') return this.drop(client, 'bad-hello');
    const what = m.role === 'host' ? this.helloHost(client, m, raw) : this.helloGuest(client, m, raw);
    if (this.relay.who(client)) c.pass = new Allowance(m.role === 'host' ? this.limits.hostRate : this.limits.guestRate, t);
    return what;
  }

  helloHost(client, m, raw) {
    if (m.v !== this.version) return this.relay.text(client, raw); // refused: another version
    if (typeof m.key !== 'string' || !KEY.test(m.key)) return this.drop(client, 'bad-hello');
    const known = this.key !== '';
    if (known && m.key !== this.key) {
      client.send('{"t":"refused","reason":"host-taken"}');
      return 'refused-host';
    }
    if (!known) {
      const what = this.relay.text(client, raw);
      if (what === 'host') {
        this.key = m.key;
        this.build = typeof m.build === 'string' ? m.build : '';
        // A room that starts over under a host already mid-game (the server restarted): ids carry on after its last.
        if (Number.isInteger(m.lastId) && m.lastId > 0 && m.lastId <= 255) this.relay.lastId = m.lastId;
      }
      return what;
    }
    // The host's page again on a new connection: it takes over where the old one was.
    const old = this.relay.host;
    if (old && old !== client) {
      this.relay.members.delete(old);
      this.clients.delete(old);
      old.close?.(4001, 'replaced');
    }
    this.relay.host = client;
    this.relay.members.set(client, { role: 'host', id: 0 });
    this.hostLostAt = -1;
    this.quiet = false;
    // Who is really here: a guest may have come or gone while the old connection was dying, before anyone noticed.
    client.send(JSON.stringify({ t: 'welcome', id: 0, role: 'host', resumed: true, guests: [...this.relay.guests.keys()] }));
    this.tellGuests('{"t":"host-back"}');
    return 'host-back';
  }

  helloGuest(client, m, raw) {
    if (m.v === this.version && !this.relay.host && this.hostLostAt >= 0) {
      client.send('{"t":"refused","reason":"host-away"}');
      return 'refused-host-away';
    }
    if (m.v === this.version && this.relay.host && (m.build ?? '') !== this.build) {
      client.send('{"t":"refused","reason":"version"}');
      return 'refused-version';
    }
    const what = this.relay.text(client, raw);
    if (what === 'guest') this.lastGuest = this.now();
    return what;
  }

  binary(client, data) {
    const c = this.clients.get(client);
    const who = this.relay.who(client);
    if (!c || !who) return 0;
    const t = this.now();
    c.heard = t;
    if (data.byteLength > (who.role === 'host' ? this.limits.hostFrame : this.limits.guestFrame)) return this.drop(client, 'too-big') && 0;
    if (!c.pass.take(t)) return this.drop(client, 'too-fast') && 0;
    this.hostTalks(client);
    const host = this.relay.host && this.clients.get(this.relay.host);
    if (who.role === 'guest' && (!host || t - host.heard > this.limits.hostQuiet)) {
      this.quiet = true;
      // Keeps a guest waiting patiently instead of taking the silence for its own lost connection.
      if (t - c.told > 2) {
        c.told = t;
        client.send('{"t":"host-away"}');
      }
      if (!host) return 0;
    }
    return this.relay.binary(client, data);
  }

  /** The host said something: if its guests were told it went quiet, they hear it is back. */
  hostTalks(client) {
    if (!this.quiet || this.relay.host !== client) return;
    this.quiet = false;
    this.tellGuests('{"t":"host-back"}');
  }

  /** A connection closed. `clean`: the page closed it or went away on purpose, so nobody waits for it. */
  closed(client, clean) {
    this.clients.delete(client);
    const who = this.relay.who(client);
    if (!who) return;
    if (who.role === 'guest') {
      this.relay.close(client);
      this.lastGuest = this.now();
      return;
    }
    if (clean) {
      this.end();
      return;
    }
    this.relay.members.delete(client);
    this.relay.host = null;
    this.hostLostAt = this.now();
    this.tellGuests('{"t":"host-away"}');
  }

  /** Call every few seconds. */
  tick() {
    const t = this.now();
    const L = this.limits;
    for (const [client, c] of [...this.clients]) {
      const who = this.relay.who(client);
      if (!who) {
        if (t - c.since > L.helloWithin) this.drop(client, 'no-hello');
      } else if (t - c.heard > (who.role === 'host' ? L.hostSilence : L.guestSilence)) this.drop(client, 'silent');
    }
    if (this.hostLostAt >= 0 && t - this.hostLostAt > L.hostGrace) this.end();
    else if (this.relay.host && ((!this.relay.guests.size && t - this.lastGuest > L.emptyFor) || t - this.born > L.maxAge)) {
      this.relay.host.send('{"t":"closing","reason":"idle"}');
      this.end();
    }
  }

  /** The game is over for this code: every guest is told and everyone is let go. */
  end() {
    this.tellGuests('{"t":"host-left"}');
    // Emptied first: letting someone go calls back into `closed`, which must find nothing left to do.
    const all = [...this.clients.keys()];
    this.clients.clear();
    this.relay = new RelayRoom({ version: this.version, maxGuests: this.limits.maxGuests, maxFrame: this.limits.hostFrame });
    this.key = '';
    this.hostLostAt = -1;
    this.build = '';
    this.quiet = false;
    this.born = this.lastGuest = this.now();
    for (const client of all) client.close?.(1000, 'ended');
  }

  /** Nobody is connected and nobody is waited for. */
  get idle() {
    return this.clients.size === 0 && this.hostLostAt < 0;
  }

  drop(client, why) {
    this.closed(client, false);
    client.close?.(4000, why);
    return `dropped-${why}`;
  }

  tellGuests(text) {
    for (const g of this.relay.guests.values()) g.send(text);
  }
}
