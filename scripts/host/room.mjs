/**
 * Step 3b relay room (plain JavaScript, no dependencies, unit-tested in src/net/relayRoom.test.ts): who is the host,
 * which guests are connected, and passing game frames between them. The relay never reads a game frame: it only
 * routes them (see src/net/protocol.ts for the framing).
 *
 * - The first page to say hello as "host" becomes the host; a second host is refused ("host-taken").
 * - Guests get ids 1..255, round-robin (the next free one after the last given), so a page that comes back does not
 *   find its old id given to someone else straight away. A guest saying hello with no host yet is refused ("no-host").
 * - From the host, a binary frame starts with a routing byte: 0 = every guest, else one guest's id (stripped).
 * - From a guest, a binary frame goes to the host with the guest's id put in front.
 * - The host leaving tells every guest ("host-left"); a guest leaving tells the host (`peer`, joined false).
 *
 * A client is any object with `send(data)` (a string for control messages, a Uint8Array for game frames).
 */

export const MAX_GUESTS = 32;
/** The first byte of a snapshot game frame (MSG.snapshot in src/net/protocol.ts). */
export const SNAPSHOT_TYPE = 4;
/** A socket with more than this many bytes still waiting to go out is slow: snapshots to it are skipped. */
export const BACKLOG_LIMIT = 256 * 1024;

/**
 * Backpressure: whether to skip a frame to a socket with `buffered` bytes still queued. Only snapshots going to a
 * guest are ever skipped (the next one replaces them anyway); reliable frames (events, shots, the lobby, pause)
 * always go, and so does everything to the host (its frames start with the sending guest's id, not a message type:
 * guest 4's poses are not snapshots).
 * @param {Uint8Array} payload
 * @param {number} buffered
 * @param {'host' | 'guest' | undefined} to the role of the socket the frame goes to
 * @param {number} [limit]
 */
export function skipForBacklog(payload, buffered, to, limit = BACKLOG_LIMIT) {
  return to === 'guest' && buffered > limit && payload.length > 0 && payload[0] === SNAPSHOT_TYPE;
}

export class RelayRoom {
  /**
   * @param {{ version: number, maxGuests?: number, maxFrame?: number }} opts
   */
  constructor(opts) {
    this.version = opts.version;
    this.maxGuests = opts.maxGuests ?? MAX_GUESTS;
    this.maxFrame = opts.maxFrame ?? 65536;
    /** @type {{ send: (d: string | Uint8Array) => void } | null} */
    this.host = null;
    /** @type {Map<number, { send: (d: string | Uint8Array) => void }>} */
    this.guests = new Map();
    /** @type {Map<object, { role: 'host' | 'guest', id: number }>} */
    this.members = new Map();
    /** The last guest id given out (ids go round). */
    this.lastId = 0;
    /** Frames and bytes passed on, for the host console's traffic line. */
    this.stats = { framesIn: 0, bytesIn: 0, framesOut: 0, bytesOut: 0 };
  }

  /** Who a client is (after a welcome), or undefined. */
  who(client) {
    return this.members.get(client);
  }

  /** A control (text) message from a client. Returns what happened, for logging. */
  text(client, raw) {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return 'bad-json';
    }
    if (!msg || msg.t !== 'hello') return 'ignored';
    if (this.members.has(client)) return 'again';
    if (msg.v !== this.version) {
      client.send(JSON.stringify({ t: 'refused', reason: 'version' }));
      return 'refused-version';
    }
    if (msg.role === 'host') {
      if (this.host) {
        client.send(JSON.stringify({ t: 'refused', reason: 'host-taken' }));
        return 'refused-host';
      }
      this.host = client;
      this.members.set(client, { role: 'host', id: 0 });
      client.send(JSON.stringify({ t: 'welcome', id: 0, role: 'host' }));
      return 'host';
    }
    if (msg.role === 'guest') {
      if (!this.host) {
        client.send(JSON.stringify({ t: 'refused', reason: 'no-host' }));
        return 'refused-no-host';
      }
      const id = this.freeId();
      if (id < 0) {
        client.send(JSON.stringify({ t: 'refused', reason: 'full' }));
        return 'refused-full';
      }
      this.guests.set(id, client);
      this.members.set(client, { role: 'guest', id });
      client.send(JSON.stringify({ t: 'welcome', id, role: 'guest' }));
      this.host.send(JSON.stringify({ t: 'peer', id, joined: true }));
      return 'guest';
    }
    return 'ignored';
  }

  freeId() {
    if (this.guests.size >= this.maxGuests) return -1;
    for (let k = 1; k <= 255; k++) {
      const id = ((this.lastId + k - 1) % 255) + 1;
      if (!this.guests.has(id)) {
        this.lastId = id;
        return id;
      }
    }
    return -1;
  }

  /** A game (binary) frame from a client. Returns how many clients it went to. */
  binary(client, data) {
    const m = this.members.get(client);
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    if (!m || bytes.length < 1 || bytes.length > this.maxFrame) return 0;
    this.stats.framesIn++;
    this.stats.bytesIn += bytes.length;
    if (m.role === 'host') {
      const target = bytes[0];
      const payload = bytes.subarray(1);
      if (target === 0) {
        for (const g of this.guests.values()) this.out(g, payload);
        return this.guests.size;
      }
      const g = this.guests.get(target);
      if (!g) return 0;
      this.out(g, payload);
      return 1;
    }
    if (!this.host) return 0;
    const framed = new Uint8Array(bytes.length + 1);
    framed[0] = m.id;
    framed.set(bytes, 1);
    this.out(this.host, framed);
    return 1;
  }

  out(client, payload) {
    this.stats.framesOut++;
    this.stats.bytesOut += payload.length;
    client.send(payload);
  }

  /** A client's connection closed. Returns its role, or null. */
  close(client) {
    const m = this.members.get(client);
    if (!m) return null;
    this.members.delete(client);
    if (m.role === 'host') {
      this.host = null;
      for (const g of this.guests.values()) g.send(JSON.stringify({ t: 'host-left' }));
      return 'host';
    }
    this.guests.delete(m.id);
    this.host?.send(JSON.stringify({ t: 'peer', id: m.id, joined: false }));
    return 'guest';
  }

  /** How many are connected (for the console). */
  get counts() {
    return { host: this.host ? 1 : 0, guests: this.guests.size };
  }
}
