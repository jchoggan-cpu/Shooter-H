import { describe, expect, it } from 'vitest';
import { NET } from '../config/constants';
import { BACKLOG_LIMIT, RelayRoom, skipForBacklog } from '../../scripts/host/room.mjs';
import { RELAY_VERSION } from '../../scripts/host/relay.mjs';
import { decodeJson, encodeJson, MSG, routed, unrouted } from './protocol';

/** A fake connection that keeps what it was sent. */
const client = () => {
  const got: (string | Uint8Array)[] = [];
  return {
    got,
    send: (d: string | Uint8Array) => void got.push(d),
    texts: () => got.filter((g): g is string => typeof g === 'string').map((t) => JSON.parse(t) as { t: string; [k: string]: unknown }),
    frames: () => got.filter((g): g is Uint8Array => typeof g !== 'string'),
  };
};
const hello = (role: 'host' | 'guest', v: number = NET.version) => JSON.stringify({ t: 'hello', v, role });

describe('relay room', () => {
  it('speaks the same version as the pages', () => {
    expect(RELAY_VERSION).toBe(NET.version);
  });
  it('one host; guests need a host; ids go round (a dropped id is not handed out again at once)', () => {
    const room = new RelayRoom({ version: NET.version });
    const early = client();
    expect(room.text(early, hello('guest'))).toBe('refused-no-host');
    expect(early.texts()[0]).toEqual({ t: 'refused', reason: 'no-host' });
    const host = client();
    expect(room.text(host, hello('host'))).toBe('host');
    expect(host.texts()[0]).toEqual({ t: 'welcome', id: 0, role: 'host' });
    expect(room.text(client(), hello('host'))).toBe('refused-host');
    const a = client();
    const b = client();
    room.text(a, hello('guest'));
    room.text(b, hello('guest'));
    expect([room.who(a)?.id, room.who(b)?.id]).toEqual([1, 2]);
    expect(host.texts().filter((m) => m.t === 'peer')).toEqual([
      { t: 'peer', id: 1, joined: true },
      { t: 'peer', id: 2, joined: true },
    ]);
    room.close(a);
    const c = client();
    room.text(c, hello('guest'));
    expect(room.who(c)?.id).toBe(3);
    expect(room.counts).toEqual({ host: 1, guests: 2 });
  });
  it('ids wrap round after 255 and skip ones still in use', () => {
    const room = new RelayRoom({ version: NET.version });
    room.text(client(), hello('host'));
    const first = client();
    room.text(first, hello('guest'));
    for (let i = 0; i < 253; i++) room.close(((c) => (room.text(c, hello('guest')), c))(client()));
    const a = client();
    room.text(a, hello('guest'));
    expect(room.who(a)?.id).toBe(255);
    const b = client();
    room.text(b, hello('guest'));
    // 1 is still connected: the next free one is 2.
    expect(room.who(b)?.id).toBe(2);
  });
  it('a slow guest socket skips snapshots, never reliable frames', () => {
    const snapshot = new Uint8Array([MSG.snapshot, 1, 2]);
    const events = encodeJson(MSG.events, []);
    expect(skipForBacklog(snapshot, BACKLOG_LIMIT + 1, 'guest')).toBe(true);
    expect(skipForBacklog(snapshot, 1000, 'guest')).toBe(false);
    expect(skipForBacklog(events, BACKLOG_LIMIT * 10, 'guest')).toBe(false);
    expect(skipForBacklog(new Uint8Array([MSG.shots]), BACKLOG_LIMIT * 10, 'guest')).toBe(false);
  });
  it('never skips a frame to the host, even one from guest id 4 (its first byte is the id, not a type)', () => {
    const room = new RelayRoom({ version: NET.version });
    const host = client();
    room.text(host, hello('host'));
    const guests = [client(), client(), client(), client()];
    for (const g of guests) room.text(g, hello('guest'));
    expect(room.who(guests[3])?.id).toBe(MSG.snapshot);
    room.binary(guests[3], new Uint8Array([MSG.pose, 9]));
    const toHost = host.frames().at(-1)!;
    expect(toHost[0]).toBe(MSG.snapshot);
    expect(skipForBacklog(toHost, BACKLOG_LIMIT * 10, room.who(host)?.role)).toBe(false);
    expect(skipForBacklog(toHost, BACKLOG_LIMIT * 10, 'host')).toBe(false);
    expect(skipForBacklog(toHost, BACKLOG_LIMIT * 10, undefined)).toBe(false);
  });
  it('refuses another version, a full room, junk and a second hello', () => {
    const room = new RelayRoom({ version: NET.version, maxGuests: 1 });
    expect(room.text(client(), hello('host', NET.version + 1))).toBe('refused-version');
    const host = client();
    room.text(host, hello('host'));
    expect(room.text(host, hello('host'))).toBe('again');
    room.text(client(), hello('guest'));
    expect(room.text(client(), hello('guest'))).toBe('refused-full');
    expect(room.text(client(), '{nope')).toBe('bad-json');
    expect(room.text(client(), '{"t":"other"}')).toBe('ignored');
  });
  it('routes frames: host to everyone or one guest, guest to the host with its id in front', () => {
    const room = new RelayRoom({ version: NET.version });
    const host = client();
    const a = client();
    const b = client();
    room.text(host, hello('host'));
    room.text(a, hello('guest'));
    room.text(b, hello('guest'));
    const pause = encodeJson(MSG.pause, { by: 'Piper' });
    expect(room.binary(host, routed(0, pause))).toBe(2);
    expect(decodeJson(a.frames()[0])).toEqual({ by: 'Piper' });
    expect(decodeJson(b.frames()[0])).toEqual({ by: 'Piper' });
    expect(room.binary(host, routed(2, pause))).toBe(1);
    expect([a.frames().length, b.frames().length]).toEqual([1, 2]);
    expect(room.binary(host, routed(9, pause))).toBe(0);
    const hb = encodeJson(MSG.hb, { t: 1 });
    expect(room.binary(b, hb)).toBe(1);
    const { from, payload } = unrouted(host.frames()[0]);
    expect(from).toBe(2);
    expect(decodeJson(payload)).toEqual({ t: 1 });
    // Strangers and oversize or empty frames go nowhere.
    expect(room.binary(client(), hb)).toBe(0);
    expect(room.binary(a, new Uint8Array(0))).toBe(0);
    expect(room.binary(a, new Uint8Array(NET.maxFrame + 1))).toBe(0);
  });
  it('the host leaving tells every guest; a guest leaving tells the host', () => {
    const room = new RelayRoom({ version: NET.version });
    const host = client();
    const a = client();
    room.text(host, hello('host'));
    room.text(a, hello('guest'));
    expect(room.close(a)).toBe('guest');
    expect(host.texts().at(-1)).toEqual({ t: 'peer', id: 1, joined: false });
    const b = client();
    room.text(b, hello('guest'));
    expect(room.close(host)).toBe('host');
    expect(b.texts().at(-1)).toEqual({ t: 'host-left' });
    expect(room.counts.host).toBe(0);
    expect(room.close(client())).toBeNull();
    // A new host may start again.
    expect(room.text(client(), hello('host'))).toBe('host');
  });
});
