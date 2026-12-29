import { describe, expect, it } from 'vitest';
import { freshTarget } from '../game/paint/targetState';
import { createFlags, dropFlag, stepFlags, type FlagPerson } from '../game/match/flagState';
import { decodeSnapshot, encodeSnapshot, flagFeedCode, freshEntity, freshSnapshot, type FlagWire } from './protocol';
import { applyEntity, applyFlags, applyPoints, entityOf, feedFrom, feedTuple, flagsOf, guestResult, type SnapshotParticipant } from './snapshot';

const person = (): SnapshotParticipant => ({
  state: { target: freshTarget(), shield: 0 },
  feet: { x: 0, y: 0, z: 0 },
  vel: { x: 0, z: 0 },
  yaw: 0,
  stunUntil: -Infinity,
  epoch: 0,
  look: { pitch: 0, vy: 0, grounded: true, crouched: false, aiming: false, special: 'none', shots: 0, away: false },
});

describe('snapshot application', () => {
  it('host participant → bytes → guest mirror keeps the paint state and look', () => {
    const h = person();
    h.state.target.hits = 2;
    h.state.shield = 1.2;
    h.feet = { x: 4.5, y: 1, z: -3 };
    h.stunUntil = 11;
    h.epoch = 4;
    h.look = { pitch: 0.3, vy: -2, grounded: false, crouched: true, aiming: true, special: 'pounce', shots: 260, away: true };
    const e = entityOf(h, 10, 'rapidSplatter', true, freshEntity());
    expect(e).toMatchObject({ shielded: true, stunned: true, out: false, shots: 4, held: 'rapidSplatter', connected: true });
    const back = decodeSnapshot(encodeSnapshot({ seq: 1, time: 10, timeLeft: 100, pink: 0, teal: 0, running: true, entities: [e], flags: [] })).entities[0];
    const g = person();
    const ch = applyEntity(g, back, 50, false);
    expect(ch).toEqual({ wentOut: false, cameBack: false });
    expect(g.state.target.hits).toBe(2);
    expect(g.state.shield).toBeCloseTo(1.2, 5);
    expect(g.epoch).toBe(4);
    expect(g.stunUntil).toBeGreaterThan(50);
    expect(g.look).toMatchObject({ crouched: true, aiming: true, special: 'pounce', away: true, grounded: false });
  });
  it('painted out and back: the change is reported, and a guest keeps its own look and balance', () => {
    const g = person();
    const e = { ...freshEntity(), out: true, respawnIn: 2.5, hits: 3, stunned: true, special: 'dance' as const };
    const out = applyEntity(g, e, 0, true);
    expect(out.wentOut).toBe(true);
    expect(g.state.target).toEqual({ status: 'out', hits: 3, respawnIn: 2.5 });
    expect(g.state.shield).toBe(0);
    expect(g.stunUntil).toBe(-Infinity); // its own knocks come as events
    expect(g.look.special).toBe('none');
    const back = applyEntity(g, { ...freshEntity(), shield: 3 }, 0, true);
    expect(back.cameBack).toBe(true);
    expect(g.state.target.status).toBe('ready');
    expect(g.state.shield).toBe(3);
  });
  it('a painted-out host participant sends no shield and its respawn time', () => {
    const h = person();
    h.state.target = { status: 'out', hits: 3, respawnIn: 1.5 };
    h.state.shield = 2;
    const e = entityOf(h, 0, 'splatShot', false, freshEntity());
    expect(e).toMatchObject({ out: true, shielded: false, shield: 0, respawnIn: 1.5, connected: false });
  });
  it('the feed comes back in the match shape', () => {
    expect(feedFrom([[3, 0, 2]], 12)).toEqual([{ id: 3, by: 0, victim: 2, at: 12 }]);
  });
  it('Capture the Flag feed lines keep their kind and flag both ways; a garbled code is a plain line', () => {
    const lines = [
      { id: 1, by: 0, victim: 2, at: 0 },
      { id: 2, by: 3, victim: -1, kind: 'grab' as const, flag: 'pink' as const, at: 0 },
      { id: 3, by: -1, victim: -1, kind: 'home' as const, flag: 'teal' as const, at: 0 },
    ];
    const tuples = lines.map(feedTuple);
    expect(tuples[1]).toEqual([2, 3, -1, flagFeedCode('grab', 'pink')]);
    expect(feedFrom(tuples, 5)).toEqual(lines.map((l) => ({ ...l, at: 5 })));
    expect(feedFrom([[9, 1, -1, 77]], 0)).toEqual([{ id: 9, by: 1, victim: -1, at: 0 }]);
  });
});

const HOMES = { pink: [-20, 0, 0] as [number, number, number], teal: [20, 0.5, 0] as [number, number, number] };
const RULES = { grabRadius: 1.4, captureRadius: 2.2, reachHeight: 1.8, returnTime: 20, capturesToWin: 3, jumpDrop: 3 };
const at = (team: 'pink' | 'teal', x: number, z = 0): FlagPerson => ({ team, x, y: 0, z, inPlay: true });

/** The host's flags → a snapshot's bytes → a guest's mirror (made from the same homes, as the guest builds its own). */
function relay(host: ReturnType<typeof createFlags>, guest: ReturnType<typeof createFlags>, scores = host.captures, participants = 4): boolean {
  const s = decodeSnapshot(encodeSnapshot({ ...freshSnapshot(), pink: scores.pink, teal: scores.teal, flags: flagsOf(host, []) }));
  return applyFlags(guest, s.flags, { pink: s.pink, teal: s.teal }, participants);
}

describe('Capture the Flag state to guests', () => {
  it('Team Splat sends no flags', () => {
    const out: FlagWire[] = [{ status: 'home', carrier: -1, x: 0, y: 0, z: 0, returnIn: 0 }];
    expect(flagsOf(null, out)).toEqual([]);
  });
  it('a grab, carrying it about, a drop with its timer, a capture: the guest mirror follows each step', () => {
    const host = createFlags(HOMES, 4);
    const guest = createFlags(HOMES, 4);
    // Nothing happened yet: nothing changed.
    expect(relay(host, guest)).toBe(false);
    // Teal's participant 1 walks into the pink flag.
    const people = [at('pink', 0), at('teal', -20), at('pink', 0), at('teal', 0)];
    stepFlags(host, people, 0.016, RULES);
    expect(relay(host, guest)).toBe(true);
    expect(guest.flags.pink).toMatchObject({ status: 'carried', carrier: 1 });
    // Walking with it: positions follow, nothing a screen shows changed.
    people[1].x = -18;
    stepFlags(host, people, 0.016, RULES);
    expect(relay(host, guest)).toBe(false);
    expect(guest.flags.pink.x).toBeCloseTo(-18, 2);
    // Painted out: dropped where they were, with the return timer.
    dropFlag(host, 1, -10, 0, 1, 0, RULES);
    expect(relay(host, guest)).toBe(true);
    expect(guest.flags.pink).toMatchObject({ status: 'dropped', carrier: -1 });
    expect(guest.flags.pink.returnIn).toBeCloseTo(20, 1);
    expect([guest.flags.pink.x, guest.flags.pink.z]).toEqual([-10, 1]);
    // The timer counts down: the guest's chip changes only when the whole second does.
    stepFlags(host, people.map((p) => ({ ...p, inPlay: false })), 0.05, RULES);
    expect(relay(host, guest)).toBe(false);
    stepFlags(host, people.map((p) => ({ ...p, inPlay: false })), 1, RULES);
    expect(relay(host, guest)).toBe(true);
    expect(Math.ceil(guest.flags.pink.returnIn)).toBe(19);
    // Grabbed again by teal's participant 3 and walked home to teal's own pad: a capture, the flag home and teal's
    // captures 1 (walked in steps, as a carrier put somewhere else in one step drops the flag).
    people[3].x = -10;
    people[3].z = 1;
    stepFlags(host, people, 0.016, RULES);
    expect(host.flags.pink).toMatchObject({ status: 'carried', carrier: 3 });
    people[3].z = 0;
    for (let x = -10; x <= 20; x += 2) {
      people[3].x = x;
      stepFlags(host, people, 0.016, RULES);
    }
    expect(host.captures.teal).toBe(1);
    expect(relay(host, guest)).toBe(true);
    expect(guest.flags.pink).toMatchObject({ status: 'home', carrier: -1, x: -20, z: 0, returnIn: 0 });
    expect(guest.captures).toEqual({ pink: 0, teal: 1 });
  });
  it('a flag at home sits on the guest\'s own home spot, whatever position came with it', () => {
    const guest = createFlags(HOMES, 2);
    applyFlags(guest, [{ status: 'home', carrier: -1, x: 1, y: 2, z: 3, returnIn: 0 }], { pink: 0, teal: 0 }, 2);
    expect([guest.flags.pink.x, guest.flags.pink.y, guest.flags.pink.z]).toEqual(HOMES.pink);
  });
  it('a carrier outside the roster leaves the flag at home (never a missing body)', () => {
    const guest = createFlags(HOMES, 2);
    applyFlags(guest, [{ status: 'home', carrier: -1, x: 0, y: 0, z: 0, returnIn: 0 }, { status: 'carried', carrier: 7, x: 5, y: 0, z: 5, returnIn: 0 }], { pink: 0, teal: 0 }, 2);
    expect(guest.flags.teal).toMatchObject({ status: 'home', carrier: -1, x: 20 });
  });
  it('a guest carrying a flag knows it from the snapshot alone (its speed and banner come from that)', () => {
    const guest = createFlags(HOMES, 4);
    applyFlags(guest, [{ status: 'carried', carrier: 3, x: 0, y: 0, z: 0, returnIn: 0 }, { status: 'home', carrier: -1, x: 0, y: 0, z: 0, returnIn: 0 }], { pink: 0, teal: 0 }, 4);
    expect(guest.flags.pink.carrier).toBe(3);
  });
});

describe('results on a guest', () => {
  const over = { winner: 'teal' as const, endReason: 'score' as const, scores: { pink: 1, teal: 3 }, awards: [], stats: [[1, 2, 30], [0, 1, 12]] as [number, number, number][] };
  it('Team Splat: its own numbers, no flag numbers', () => {
    const r = guestResult({ ...over, mode: 'splat' }, 1);
    expect(r.mine).toEqual({ paintOuts: 0, timesOut: 1, splatsPlaced: 12 });
    expect(r.mode).toBeUndefined();
    expect(r.flagMine).toBeUndefined();
  });
  it('Capture the Flag: the mode and its own grabs, captures and returns', () => {
    const r = guestResult({ ...over, mode: 'flag', flagStats: [[2, 0, 1], [4, 3, 0]] }, 1);
    expect(r.mode).toBe('flag');
    expect(r.flagMine).toEqual({ grabs: 4, captures: 3, returns: 0 });
    // A place the host sent nothing for (should not happen): zeros, not a crash.
    expect(guestResult({ ...over, mode: 'flag' }, 5).flagMine).toEqual({ grabs: 0, captures: 0, returns: 0 });
  });
});

describe('Free-for-All on a guest', () => {
  it('copies the host\'s points per place into the mirror in place, ignoring junk and extra places', () => {
    const points = [0, 0, 0, 0];
    const same = points;
    applyPoints(points, [3, 1, 0, 2, 9]);
    expect(points).toBe(same);
    expect(points).toEqual([3, 1, 0, 2]);
    applyPoints(points, [4, 'x', -2, 2.6]);
    expect(points).toEqual([4, 1, 0, 3]);
    applyPoints(points, [5]);
    expect(points).toEqual([5, 1, 0, 3]);
  });

  it('results: the host\'s ranking and the guest\'s own place index', () => {
    const over = { winner: 'tie' as const, endReason: 'score' as const, scores: { pink: 0, teal: 0 }, awards: [], stats: [[10, 1, 40], [2, 5, 20]] as [number, number, number][] };
    const ranking = [
      { place: 1, index: 0, name: 'Ana', color: '#ff2d95', points: 10, paintOuts: 10, timesOut: 1 },
      { place: 2, index: 1, name: 'Pip', color: '#14e0c8', points: 2, paintOuts: 2, timesOut: 5 },
    ];
    const r = guestResult({ ...over, mode: 'ffa', ranking }, 1);
    expect(r.mode).toBe('ffa');
    expect(r.ranking).toEqual(ranking);
    expect(r.myIndex).toBe(1);
    expect(r.mine).toEqual({ paintOuts: 2, timesOut: 5, splatsPlaced: 20 });
    expect(guestResult({ ...over, mode: 'ffa' }, 0).ranking).toEqual([]);
    expect(guestResult({ ...over, mode: 'splat' }, 0).ranking).toBeUndefined();
  });
});

describe("a guest's Hide-and-Seek results", () => {
  it('are its own place, with who stayed hidden', () => {
    const over = { winner: 'teal', endReason: 'time', scores: { pink: 1, teal: 2 }, awards: [], stats: [[1, 0, 4], [0, 1, 0], [0, 0, 0]], mode: 'hide', stillHidden: ['Pip', 'Bo'], hideStats: [[1, -1], [0, 42], [0, 180]] } as unknown as Parameters<typeof guestResult>[0];
    expect(guestResult(over, 1)).toMatchObject({ mode: 'hide', stillHidden: ['Pip', 'Bo'], hideMine: { finds: 0, hiddenFor: 42 } });
    expect(guestResult(over, -1).hideMine).toEqual({ finds: 0, hiddenFor: -1 });
  });
});
