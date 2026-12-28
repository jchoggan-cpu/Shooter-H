import { describe, expect, it } from 'vitest';
import { freshTarget } from '../game/paint/targetState';
import { decodeSnapshot, encodeSnapshot, freshEntity } from './protocol';
import { applyEntity, entityOf, feedFrom, type SnapshotParticipant } from './snapshot';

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
    const back = decodeSnapshot(encodeSnapshot({ seq: 1, time: 10, timeLeft: 100, pink: 0, teal: 0, running: true, entities: [e] })).entities[0];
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
});
