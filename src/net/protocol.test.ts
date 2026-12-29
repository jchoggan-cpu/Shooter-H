import { describe, expect, it } from 'vitest';
import { CTF } from '../config/constants';
import { MAPS } from '../game/world/maps';
import { flagSpots } from '../game/world/flagPlacement';
import { TEAMS } from '../game/match/teams';
import {
  ByteReader,
  ByteWriter,
  decodeFire,
  decodeJson,
  decodePose,
  decodeShots,
  decodeSnapshot,
  dqCm,
  dqPitch,
  dqTenth,
  dqUnit,
  dqYaw,
  encodeEvents,
  encodeFire,
  encodeJson,
  encodePose,
  encodeShots,
  encodeSnapshot,
  ENTITY_BYTES,
  FIRE_BYTES,
  FLAG_BYTES,
  FLAG_FEED_KINDS,
  flagFeedCode,
  flagFeedOf,
  freshEntity,
  freshFlagWire,
  freshPose,
  freshSnapshot,
  GEAR_IDS,
  gearCode,
  gearOf,
  MSG,
  msgType,
  parseServerMsg,
  POSE_BYTES,
  qCm,
  qPitch,
  qTenth,
  qUnit,
  qYaw,
  routed,
  SHOT_BYTES,
  SPECIALS,
  specialCode,
  specialOf,
  unrouted,
  type EntityState,
  type FlagWire,
  type NetEvent,
  type ShotMsg,
} from './protocol';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

describe('quantisers', () => {
  it('centimetres round to 1 cm and clamp to the i16 range', () => {
    for (const m of [0, 0.004, -0.006, 12.345, -99.99, 250.5]) expect(Math.abs(dqCm(qCm(m)) - m)).toBeLessThanOrEqual(0.005 + 1e-9);
    expect(qCm(1e6)).toBe(32767);
    expect(qCm(-1e6)).toBe(-32768);
    expect(qCm(Number.NaN)).toBe(0);
  });
  it('every map fits the position range (half its size well inside ±327 m)', () => {
    for (const m of MAPS) expect(m.size / 2 + 10).toBeLessThan(327);
  });
  it('yaw survives any number of turns within half a step', () => {
    const step = (Math.PI * 2) / 65536;
    for (const y of [0, 1, -1, Math.PI - 1e-4, -Math.PI, 7.5, -20.2, 1000]) {
      const back = dqYaw(qYaw(y));
      expect(Math.abs(wrap(back - y))).toBeLessThanOrEqual(step / 2 + 1e-9);
      expect(back).toBeGreaterThanOrEqual(-Math.PI);
      expect(back).toBeLessThan(Math.PI);
    }
    expect(qYaw(Number.POSITIVE_INFINITY)).toBe(0);
  });
  it('pitch keeps tenths of a milliradian; units and tenths of a second clamp', () => {
    for (const p of [0, 0.5, -1.55, 1.55]) expect(Math.abs(dqPitch(qPitch(p)) - p)).toBeLessThanOrEqual(5e-5 + 1e-12);
    expect(dqUnit(qUnit(2))).toBe(1);
    expect(dqUnit(qUnit(-2))).toBe(-1);
    expect(Math.abs(dqUnit(qUnit(0.3)) - 0.3)).toBeLessThan(1e-4);
    expect(dqTenth(qTenth(3.04))).toBeCloseTo(3, 9);
    expect(qTenth(-1)).toBe(0);
    expect(qTenth(99)).toBe(255);
  });
  it('specials and gear ids round-trip, unknown codes fall back', () => {
    for (const s of SPECIALS) expect(specialOf(specialCode(s))).toBe(s);
    for (const g of GEAR_IDS) expect(gearOf(gearCode(g))).toBe(g);
    expect(specialOf(200)).toBe('none');
    expect(gearOf(200)).toBe('splatShot');
  });
});

describe('bytes', () => {
  it('writes and reads every width, growing as needed', () => {
    const w = new ByteWriter(2);
    w.u8(250);
    w.u16(65000);
    w.i16(-1234);
    w.u32(4000000000);
    w.f32(1.5);
    const r = new ByteReader(w.done());
    expect([r.u8(), r.u16(), r.i16(), r.u32(), r.f32()]).toEqual([250, 65000, -1234, 4000000000, 1.5]);
    expect(() => r.u8()).toThrow(RangeError);
  });
  it('routes frames with a one-byte address', () => {
    const payload = encodeJson(MSG.pause, { by: 'Sunny' });
    const frame = routed(3, payload);
    expect(frame[0]).toBe(3);
    const { from, payload: back } = unrouted(frame);
    expect(from).toBe(3);
    expect(msgType(back)).toBe(MSG.pause);
    expect(decodeJson<{ by: string }>(back)).toEqual({ by: 'Sunny' });
    expect(msgType(new Uint8Array(0))).toBe(-1);
  });
  it('JSON events round-trip in order', () => {
    const events: NetEvent[] = [
      { k: 'hit', v: 3, s: 0, x: 1.25, y: 0.5, z: -2, dx: 0.6, dz: -0.8, r: 'out' },
      { k: 'score', pink: 4, teal: 2, feed: [[7, 0, 3]] },
      { k: 'spawn', i: 3, e: 2, x: 10, y: 0, z: -4, yaw: 1.57 },
    ];
    expect(decodeJson<NetEvent[]>(encodeJson(MSG.events, events))).toEqual(events);
  });
  it('control messages: only objects with a type are taken', () => {
    expect(parseServerMsg('{"t":"welcome","id":2,"role":"guest"}')).toEqual({ t: 'welcome', id: 2, role: 'guest' });
    expect(parseServerMsg('not json')).toBeNull();
    expect(parseServerMsg('42')).toBeNull();
    expect(parseServerMsg('{"id":1}')).toBeNull();
  });
});

const entity = (over: Partial<EntityState> = {}): EntityState => ({ ...freshEntity(), ...over });

describe('snapshot', () => {
  it('round-trips everyone within the quantisation, flags and small numbers exactly', () => {
    const a = entity({ x: 12.34, y: 1.02, z: -40.5, yaw: 2.5, pitch: -0.4, vx: 5.5, vy: -9.81, vz: 0, grounded: false, out: true, stunned: true, away: true, connected: false, special: 'stomp', shots: 300, held: 'longDrip', hits: 2, respawnIn: 2.4, shield: 0, epoch: 257 });
    const b = entity({ crouched: true, shielded: true, aiming: true, connected: true, shield: 1.5, held: 'waterBalloons' });
    const bytes = encodeSnapshot({ seq: 70000, time: 123.456, timeLeft: 299.95, pink: 7, teal: 300, running: true, entities: [a, b], flags: [] });
    expect(bytes.length).toBe(14 + 2 * ENTITY_BYTES);
    const s = decodeSnapshot(bytes);
    expect(s.seq).toBe(70000 & 0xffff);
    expect(s.time).toBeCloseTo(123.456, 3);
    expect(Math.abs(s.timeLeft - 299.95)).toBeLessThanOrEqual(0.05 + 1e-9);
    expect([s.pink, s.teal, s.running]).toEqual([7, 255, true]);
    const [ra, rb] = s.entities;
    expect(ra.x).toBeCloseTo(12.34, 2);
    expect(ra.z).toBeCloseTo(-40.5, 2);
    expect(ra.vy).toBeCloseTo(-9.81, 2);
    expect(Math.abs(wrap(ra.yaw - 2.5))).toBeLessThan(1e-4);
    expect(ra.pitch).toBeCloseTo(-0.4, 4);
    expect({ g: ra.grounded, o: ra.out, st: ra.stunned, aw: ra.away, c: ra.connected, sp: ra.special, sh: ra.shots, h: ra.held, hits: ra.hits, e: ra.epoch }).toEqual({ g: false, o: true, st: true, aw: true, c: false, sp: 'stomp', sh: 300 & 0xff, h: 'longDrip', hits: 2, e: 1 });
    expect(ra.respawnIn).toBeCloseTo(2.4, 5);
    expect({ c: rb.crouched, s: rb.shielded, a: rb.aiming, sh: rb.shield, h: rb.held }).toEqual({ c: true, s: true, a: true, sh: 1.5, h: 'waterBalloons' });
  });
  it('decodes into the same objects (no garbage per snapshot) and follows the entity count', () => {
    const into = freshSnapshot();
    decodeSnapshot(encodeSnapshot({ seq: 1, time: 1, timeLeft: 1, pink: 0, teal: 0, running: false, entities: [entity(), entity(), entity()], flags: [] }), into);
    const first = into.entities[0];
    decodeSnapshot(encodeSnapshot({ seq: 2, time: 2, timeLeft: 1, pink: 0, teal: 0, running: false, entities: [entity({ x: 3 })], flags: [] }), into);
    expect(into.entities.length).toBe(1);
    expect(into.entities[0]).toBe(first);
    expect(into.entities[0].x).toBe(3);
  });
  it('a cut-off snapshot throws instead of reading garbage', () => {
    const bytes = encodeSnapshot({ seq: 1, time: 1, timeLeft: 1, pink: 0, teal: 0, running: true, entities: [entity(), entity()], flags: [] });
    expect(() => decodeSnapshot(bytes.subarray(0, bytes.length - 3))).toThrow(RangeError);
    expect(() => decodeSnapshot(encodeJson(MSG.pause, {}))).toThrow();
  });
  it('8 people at 20 a second stay well under 5 kB/s per guest', () => {
    const bytes = encodeSnapshot({ seq: 1, time: 1, timeLeft: 1, pink: 0, teal: 0, running: true, entities: Array.from({ length: 8 }, () => entity()), flags: [] });
    expect(bytes.length * 20).toBeLessThan(5000);
  });
});

const wire = (over: Partial<FlagWire> = {}): FlagWire => ({ ...freshFlagWire(), ...over });

describe('Capture the Flag in snapshots', () => {
  it('both flags round-trip: status, carrier, where (to 1 cm) and the return timer (to 0.1 s)', () => {
    const pink = wire({ status: 'carried', carrier: 5, x: -31.237, y: 2.5, z: 40.004 });
    const teal = wire({ status: 'dropped', x: 3.33, y: -0.5, z: -12.5, returnIn: 17.34 });
    const bytes = encodeSnapshot({ ...freshSnapshot(), seq: 3, running: true, entities: [entity(), entity()], flags: [pink, teal] });
    expect(bytes.length).toBe(14 + 2 * ENTITY_BYTES + 2 * FLAG_BYTES);
    const s = decodeSnapshot(bytes);
    const [p, t] = s.flags;
    expect({ status: p.status, carrier: p.carrier, returnIn: p.returnIn }).toEqual({ status: 'carried', carrier: 5, returnIn: 0 });
    expect(Math.abs(p.x - pink.x)).toBeLessThanOrEqual(0.005 + 1e-9);
    expect(Math.abs(p.z - pink.z)).toBeLessThanOrEqual(0.005 + 1e-9);
    expect({ status: t.status, carrier: t.carrier }).toEqual({ status: 'dropped', carrier: -1 });
    expect(Math.abs(t.returnIn - 17.34)).toBeLessThanOrEqual(0.05 + 1e-9);
    expect(t.y).toBeCloseTo(-0.5, 2);
  });
  it('Team Splat sends no flags (one byte saying so)', () => {
    const s = decodeSnapshot(encodeSnapshot({ ...freshSnapshot(), entities: [entity()] }));
    expect(s.flags).toEqual([]);
  });
  it('a carrier only travels with a carried flag; a carried flag with no carrier, or an unknown status, is at home', () => {
    const bytes = encodeSnapshot({ ...freshSnapshot(), flags: [wire({ status: 'home', carrier: 3 }), wire({ status: 'carried', carrier: -1 })] });
    const [a, b] = decodeSnapshot(bytes).flags;
    expect(a.carrier).toBe(-1);
    expect(b.status).toBe('home');
    // Status byte of the first flag (after the header and the flag count) set to an unknown code.
    const bad = bytes.slice();
    bad[14] = 9;
    expect(decodeSnapshot(bad).flags[0].status).toBe('home');
  });
  it('decodes into the same flag objects, and a cut-off flag field throws', () => {
    const into = freshSnapshot();
    decodeSnapshot(encodeSnapshot({ ...freshSnapshot(), flags: [wire(), wire()] }), into);
    const first = into.flags[0];
    decodeSnapshot(encodeSnapshot({ ...freshSnapshot(), flags: [wire({ status: 'dropped', returnIn: 4 }), wire()] }), into);
    expect(into.flags[0]).toBe(first);
    expect(into.flags[0].status).toBe('dropped');
    const bytes = encodeSnapshot({ ...freshSnapshot(), flags: [wire(), wire()] });
    expect(() => decodeSnapshot(bytes.subarray(0, bytes.length - 2))).toThrow(RangeError);
  });
  it('every map\'s flag spots fit the position range and survive the 1 cm quantisation', () => {
    for (const m of MAPS) {
      const spots = flagSpots(m);
      for (const team of TEAMS) {
        const [x, y, z] = spots[team];
        const s = decodeSnapshot(encodeSnapshot({ ...freshSnapshot(), flags: [wire({ status: 'dropped', x, y, z, returnIn: 1 }), wire()] }));
        for (const [got, want] of [
          [s.flags[0].x, x],
          [s.flags[0].y, y],
          [s.flags[0].z, z],
        ])
          expect(Math.abs(got - want), `${m.id} ${team}`).toBeLessThanOrEqual(0.005 + 1e-9);
      }
    }
  });
  it('the whole return timer fits its byte (tenths up to 25.5 s)', () => {
    expect(CTF.returnTime).toBeLessThanOrEqual(25.5);
    expect(dqTenth(qTenth(CTF.returnTime))).toBeCloseTo(CTF.returnTime, 9);
  });
  it('8 people and both flags at 20 a second still stay well under 5 kB/s per guest', () => {
    const bytes = encodeSnapshot({ ...freshSnapshot(), running: true, entities: Array.from({ length: 8 }, () => entity()), flags: [wire(), wire()] });
    expect(bytes.length).toBe(14 + 8 * ENTITY_BYTES + 2 * FLAG_BYTES);
    expect(bytes.length * 20).toBeLessThan(5000);
  });
  it('flag feed lines have a small code for each kind and team, and nothing else decodes as one', () => {
    const seen = new Set<number>();
    for (const kind of FLAG_FEED_KINDS)
      for (const team of TEAMS) {
        const code = flagFeedCode(kind, team);
        expect(code).toBeGreaterThan(0);
        seen.add(code);
        expect(flagFeedOf(code)).toEqual({ kind, flag: team });
      }
    expect(seen.size).toBe(FLAG_FEED_KINDS.length * 2);
    expect(flagFeedOf(0)).toBeNull();
    expect(flagFeedOf(99)).toBeNull();
    expect(flagFeedOf(-3)).toBeNull();
  });
  it('flag events and flag feed lines round-trip as JSON', () => {
    const events: NetEvent[] = [
      { k: 'flag', e: 'grab', t: 'teal', i: 2 },
      { k: 'score', pink: 1, teal: 0, feed: [[4, 1, 3], [5, 2, -1, flagFeedCode('capture', 'teal')]] },
    ];
    expect(decodeJson<NetEvent[]>(encodeJson(MSG.events, events))).toEqual(events);
  });
});

describe('pose and fire', () => {
  it('a pose round-trips', () => {
    const p = { ...freshPose(), seq: 65537, t: 2 ** 32 + 1234, epoch: 3, x: -3.21, y: 4.5, z: 60.01, yaw: -2, pitch: 0.25, vx: 1, vy: 2, vz: -3, grounded: false, crouched: true, aiming: false, special: 'slide' as const, shots: 513, held: 'bloopPump' as const };
    const bytes = encodePose(p);
    expect(bytes.length).toBe(POSE_BYTES);
    const back = decodePose(bytes);
    expect(back.seq).toBe(1);
    // The send time wraps round at 2^32 ms (49 days), like the sequence number.
    expect(back.t).toBe(1234);
    expect(back.shots).toBe(1);
    expect(back.x).toBeCloseTo(-3.21, 2);
    expect(back.z).toBeCloseTo(60.01, 2);
    expect(Math.abs(wrap(back.yaw + 2))).toBeLessThan(1e-4);
    expect({ e: back.epoch, g: back.grounded, c: back.crouched, a: back.aiming, s: back.special, h: back.held }).toEqual({ e: 3, g: false, c: true, a: false, s: 'slide', h: 'bloopPump' });
  });
  it('a fire event keeps the seed exactly and the direction a unit vector', () => {
    const f = { gear: 'bloopPump' as const, lucky: true, charge: 0.5, t: 123.4567, seed: 0xdeadbeef, ox: 1.234, oy: 1.6, oz: -7.77, dx: 0.6, dy: 0.0, dz: -0.8 };
    const bytes = encodeFire(f);
    expect(bytes.length).toBe(FIRE_BYTES);
    const back = decodeFire(bytes);
    expect(back.seed).toBe(0xdeadbeef);
    expect(back.t).toBeCloseTo(123.4567, 3);
    expect(back.lucky).toBe(true);
    expect(back.gear).toBe('bloopPump');
    expect(back.charge).toBeCloseTo(0.5, 2);
    expect(Math.hypot(back.dx, back.dy, back.dz)).toBeCloseTo(1, 9);
    expect(back.dx).toBeCloseTo(0.6, 4);
    expect(back.ox).toBeCloseTo(1.23, 2);
  });
});

describe('shots', () => {
  const shot = (over: Partial<ShotMsg> = {}): ShotMsg => ({ owner: 2, kind: 3, fromGuest: false, power: 0.75, tag: 40000, life: Infinity, ox: 1, oy: 2, oz: 3, vx: 30, vy: 5, vz: -45.5, ...over });
  it('round-trip, with an endless life kept endless and a short one in ms', () => {
    const bytes = encodeShots([shot(), shot({ fromGuest: true, life: 0.35, power: 1.2 })]);
    expect(bytes.length).toBe(2 + 2 * SHOT_BYTES);
    const [a, b] = decodeShots(bytes);
    expect(a.life).toBe(Infinity);
    expect(a.tag).toBe(40000);
    expect(a.power).toBeCloseTo(0.75, 2);
    expect(a.vz).toBeCloseTo(-45.5, 2);
    expect(b.fromGuest).toBe(true);
    expect(b.life).toBeCloseTo(0.35, 3);
    expect(b.power).toBeCloseTo(1.2, 2);
  });
  it('at most 255 per message', () => {
    const list = Array.from({ length: 300 }, () => shot());
    expect(decodeShots(encodeShots(list)).length).toBe(255);
  });
  it('decodes onto a list, reusing message objects from a pool', () => {
    const pool = [shot({ owner: 9 })];
    const kept = pool[0];
    const into: ShotMsg[] = [shot()];
    decodeShots(encodeShots([shot({ owner: 1 }), shot({ owner: 5 })]), into, pool);
    expect(into.map((s) => s.owner)).toEqual([2, 1, 5]);
    expect(into[1]).toBe(kept);
    expect(pool.length).toBe(0);
  });
});

describe('event frames', () => {
  it('one frame normally; split in halves under the size limit; never empty', () => {
    const ev = (n: number) => ({ k: 'paint', x: n, y: 0, z: 0, o: 1, r: 1.5 });
    expect(encodeEvents([], 1000)).toEqual([]);
    const one = encodeEvents([ev(1), ev(2)], 65536);
    expect(one.length).toBe(1);
    expect(decodeJson<unknown[]>(one[0]).length).toBe(2);
    const many = Array.from({ length: 400 }, (_, i) => ev(i));
    const frames = encodeEvents(many, 2000);
    expect(frames.length).toBeGreaterThan(1);
    expect(frames.every((f) => f.length <= 2000 && f[0] === MSG.events)).toBe(true);
    // In order, none lost.
    expect(frames.flatMap((f) => decodeJson<{ x: number }[]>(f)).map((e) => e.x)).toEqual(many.map((e) => e.x));
  });
});

describe('Hide-and-Seek and no time limit in snapshots', () => {
  it('carry the phase and who seeks in one byte more, and nothing in other modes', () => {
    const plain = encodeSnapshot({ ...freshSnapshot(), running: true, entities: [entity()] });
    for (const hidePhase of [1, 2]) {
      const bytes = encodeSnapshot({ ...freshSnapshot(), running: hidePhase === 2, entities: [entity()], hidePhase, seekers: 0b10000101 });
      expect(bytes.length).toBe(plain.length + 1);
      expect(decodeSnapshot(bytes)).toMatchObject({ running: hidePhase === 2, hidePhase, seekers: 0b10000101 });
    }
    expect(decodeSnapshot(plain)).toMatchObject({ running: true, hidePhase: 0, seekers: 0 });
  });
  it('tell a round without a time limit from a long one', () => {
    const left = (timeLeft: number) => decodeSnapshot(encodeSnapshot({ ...freshSnapshot(), timeLeft })).timeLeft;
    expect(left(Infinity)).toBe(Infinity);
    expect(left(1800)).toBe(1800);
    expect(left(1e9)).toBeCloseTo(6553.4);
  });
});
