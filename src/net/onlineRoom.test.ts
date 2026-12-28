import { describe, expect, it } from 'vitest';
import { NET } from '../config/constants';
import { ONLINE_LIMITS, OnlineRoom } from '../../online/onlineRoom.mjs';
import { cleanName } from './lobby';
import { CODE_CHARS, inviteLink, isRoomCode, newRoomCode, readRoomCode, showRoomCode } from './roomCode';
import { routed, unrouted } from './protocol';

type Msg = { t: string; [k: string]: unknown };
/** A fake connection that keeps what it was sent and how it was closed. */
const client = () => {
  const got: (string | Uint8Array)[] = [];
  const closed: string[] = [];
  return {
    got,
    closed,
    send: (d: string | Uint8Array) => void got.push(d),
    close: (_code: number, why: string) => void closed.push(why),
    texts: () => got.filter((g): g is string => typeof g === 'string').map((t) => JSON.parse(t) as Msg),
    kinds: () => got.filter((g): g is string => typeof g === 'string').map((t) => (JSON.parse(t) as Msg).t),
    frames: () => got.filter((g): g is Uint8Array => typeof g !== 'string'),
  };
};
const KEY = 'k'.repeat(32);
const hello = (role: 'host' | 'guest', extra: object = {}) => JSON.stringify({ t: 'hello', v: NET.version, role, ...(role === 'host' ? { key: KEY } : {}), ...extra });

function setup(limits = {}) {
  let t = 100;
  const room = new OnlineRoom({ version: NET.version, now: () => t, limits });
  const join = (role: 'host' | 'guest', extra: object = {}) => {
    const c = client();
    room.open(c);
    const what = room.text(c, hello(role, extra));
    return Object.assign(c, { what });
  };
  return { room, join, wait: (s: number) => void (t += s) };
}

describe('online room', () => {
  it('passes frames both ways, like the home relay', () => {
    const { room, join } = setup();
    const host = join('host');
    const a = join('guest');
    const b = join('guest');
    expect([host.what, a.what, b.what]).toEqual(['host', 'guest', 'guest']);
    room.binary(host, routed(0, new Uint8Array([4, 9])));
    room.binary(host, routed(2, new Uint8Array([5])));
    expect(a.frames().map((f) => [...f])).toEqual([[4, 9]]);
    expect(b.frames().map((f) => [...f])).toEqual([[4, 9], [5]]);
    room.binary(b, new Uint8Array([23, 1]));
    expect(unrouted(host.frames()[0])).toEqual({ from: 2, payload: new Uint8Array([23, 1]) });
  });

  it('needs a host with a proper key, and nobody takes over a room without it', () => {
    const { room, join } = setup();
    expect(join('guest').texts()[0]).toEqual({ t: 'refused', reason: 'no-host' });
    expect(join('host', { key: 'short' }).what).toBe('dropped-bad-hello');
    const host = join('host');
    expect(join('host', { key: 'x'.repeat(32) }).texts()[0]).toEqual({ t: 'refused', reason: 'host-taken' });
    room.closed(host, false);
    // Also while the room waits for its host.
    expect(join('host', { key: 'x'.repeat(32) }).texts()[0]).toEqual({ t: 'refused', reason: 'host-taken' });
    expect(join('guest', { v: NET.version + 1 }).texts()[0]).toEqual({ t: 'refused', reason: 'version' });
  });

  it("waits for a host whose connection broke, and tells it who left meanwhile", () => {
    const { room, join, wait } = setup();
    const host = join('host');
    const a = join('guest');
    const b = join('guest');
    room.closed(host, false);
    expect(a.kinds()).toEqual(['welcome', 'host-away']);
    expect(join('guest').texts()[0]).toEqual({ t: 'refused', reason: 'host-away' });
    room.closed(b, true);
    wait(20);
    room.binary(a, new Uint8Array([25]));
    room.tick();
    expect(room.idle).toBe(false);
    const back = join('host');
    expect(back.texts()).toEqual([
      { t: 'welcome', id: 0, role: 'host', resumed: true, guests: [1] },
    ]);
    expect(a.kinds().at(-1)).toBe('host-back');
    room.binary(back, routed(0, new Uint8Array([1])));
    expect(a.frames()).toHaveLength(1);
  });

  it('a second connection with the key replaces a half-dead first one', () => {
    const { room, join } = setup();
    const host = join('host');
    const a = join('guest');
    const again = join('host');
    expect(host.closed).toEqual(['replaced']);
    // The old one's late close changes nothing.
    room.closed(host, false);
    room.binary(a, new Uint8Array([23]));
    expect(again.frames()).toHaveLength(1);
    expect(host.frames()).toHaveLength(0);
  });

  it('ends at once when the host leaves on purpose, or when the wait is over; the code is free again', () => {
    for (const clean of [true, false]) {
      const { room, join, wait } = setup();
      const host = join('host');
      const a = join('guest');
      room.closed(host, clean);
      if (!clean) {
        for (let s = 0; s < ONLINE_LIMITS.hostGrace; s += 5) {
          wait(5);
          room.binary(a, new Uint8Array([25]));
          room.tick();
        }
        expect(a.kinds()).not.toContain('host-left');
        wait(5);
        room.tick();
      }
      expect(a.kinds().filter((k) => k === 'host-left')).toHaveLength(1);
      expect(a.closed).toEqual(['ended']);
      expect(room.idle).toBe(true);
      expect(join('host', { key: 'n'.repeat(32) }).what).toBe('host');
    }
  });

  it('a restarted server carries on after the last guest id the host knows', () => {
    const { join } = setup();
    join('host', { lastId: 7 });
    expect(join('guest').texts()[0]).toMatchObject({ t: 'welcome', id: 8 });
  });

  it('a guest that left while the host connection was dying (before anyone noticed) is not in the list it gets back', () => {
    const { room, join } = setup();
    join('host');
    const a = join('guest');
    join('guest');
    room.closed(a, true);
    expect(join('host').texts()[0]).toMatchObject({ resumed: true, guests: [2] });
  });

  it('a host gone quiet on a live-looking connection: guests are told to wait, frames still pass, and they hear it is back', () => {
    const { room, join, wait } = setup();
    const host = join('host');
    const a = join('guest');
    for (let s = 0; s < 20; s++) {
      wait(1);
      room.binary(a, new Uint8Array([25]));
    }
    expect(a.kinds().filter((k) => k === 'host-away').length).toBeGreaterThan(3);
    expect(host.frames()).toHaveLength(20);
    room.text(host, '{"t":"hb"}');
    expect(a.kinds().at(-1)).toBe('host-back');
  });

  it('one build per room: a page from before or after an update is told to reload', () => {
    const { join } = setup();
    join('host', { build: 'new' });
    expect(join('guest', { build: 'old' }).texts()[0]).toEqual({ t: 'refused', reason: 'version' });
    expect(join('guest', { build: 'new' }).what).toBe('guest');
  });

  it('drops the silent, the wordless, the oversized and the flooding', () => {
    const { room, join, wait } = setup();
    const host = join('host');
    const quiet = join('guest');
    const wordless = client();
    room.open(wordless);
    wait(ONLINE_LIMITS.guestSilence + 1);
    room.text(host, '{"t":"hb"}');
    expect(host.kinds().at(-1)).toBe('hb');
    room.tick();
    expect(quiet.closed).toEqual(['silent']);
    expect(wordless.closed).toEqual(['no-hello']);
    expect(host.closed).toEqual([]);
    expect(host.texts().at(-1)).toEqual({ t: 'peer', id: 1, joined: false });
    const big = join('guest');
    room.binary(big, new Uint8Array(ONLINE_LIMITS.guestFrame + 1));
    expect(big.closed).toEqual(['too-big']);
    const flood = join('guest');
    for (let i = 0; i < ONLINE_LIMITS.guestRate * 3 + 2; i++) room.binary(flood, new Uint8Array([23]));
    expect(flood.closed).toEqual(['too-fast']);
  });

  it('leaves room for real traffic: a guest sending poses, shots and beats for ten minutes is never too fast', () => {
    const { room, join, wait } = setup();
    join('host');
    const a = join('guest');
    for (let s = 0; s < 600; s++) {
      for (let i = 0; i < NET.online.poseRate + 2 + 15; i++) room.binary(a, new Uint8Array([23]));
      wait(1);
    }
    expect(a.closed).toEqual([]);
  });

  it('closes a room nobody joined, telling the host why', () => {
    const { room, join, wait } = setup({ emptyFor: 60 });
    const host = join('host');
    wait(61);
    room.text(host, '{"t":"hb"}');
    room.tick();
    expect(host.texts().at(-1)).toEqual({ t: 'closing', reason: 'idle' });
    expect(room.idle).toBe(true);
  });

  it("the page gives up a little before the room does, and beats often enough", () => {
    expect(NET.online.hostRetry).toBeLessThan(ONLINE_LIMITS.hostGrace);
    expect(NET.online.hostBeat * 3).toBeLessThan(NET.timeout);
    expect(NET.online.maxRewind).toBeLessThan((NET.historySize - 4) / 60);
  });
});

describe('room codes', () => {
  it('are six clear characters, evenly picked', () => {
    let n = 0;
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const c = newRoomCode((b) => b.forEach((_, k) => (b[k] = (n = (n * 73 + 41 + k) % 256))));
      expect(isRoomCode(c)).toBe(true);
      for (const ch of c) seen.add(ch);
    }
    expect(seen.size).toBe(CODE_CHARS.length);
    expect(CODE_CHARS).not.toMatch(/[AEIOUL01258BSZ]/);
  });
  it('are read from what people type or paste', () => {
    for (const s of ['CFH479', 'cfh 479', ' cfh-479 ', 'https://splat-squad.example.workers.dev/?room=CFH479', '?room=cfh479&x=1']) expect(readRoomCode(s)).toBe('CFH479');
    for (const s of ['', 'CFH47', 'CFH4799', 'AEIOU1', 'https://example.com/']) expect(readRoomCode(s)).toBe('');
    expect(readRoomCode(inviteLink('https://x.dev', 'CFH479'))).toBe('CFH479');
    expect(readRoomCode(showRoomCode('CFH479'))).toBe('CFH479');
  });
});

describe('names people see', () => {
  it('online, rude ones become Player and ordinary ones stay', () => {
    for (const n of ['shit', 'sh1t', 'F U C K', 'f.u.c.k', 'b1tch']) expect([n, cleanName(n, true)]).toEqual([n, 'Player']);
    for (const n of ['Piper', 'Camryn', 'Jason', 'Alex', 'Cassandra', 'Mr Bass', 'Titan', 'Hancock', 'Ana Lee', 'Ana Lopez', 'Shi Tao', 'Analise', 'Dickson', 'J J', 'A B C']) expect(cleanName(n, true)).toBe(n);
  });
  it('at home every name stays as typed', () => {
    expect(cleanName('sh1t')).toBe('sh1t');
  });
});
