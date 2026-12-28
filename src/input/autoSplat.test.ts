import { describe, expect, it } from 'vitest';
import { AUTO_SPLAT } from '../config/constants';
import { blasterReach, GEAR_DEFS, MAIN_GEAR, blasterDef } from '../game/gear/gearDefs';
import { freshParticipant, isTargetable, type ParticipantState } from '../game/match/splatState';
import { autoReach, autoTrigger, fillAutoCandidates, freshAutoTrigger, pickAutoTarget, type AutoCandidate, type AutoTriggerInput } from './autoSplat';

const EYE = { x: 0, y: 1.6, z: 0 };
const AHEAD = { x: 0, y: 0, z: -1 };
const who = (index: number, x: number, z: number, more: Partial<AutoCandidate> = {}): AutoCandidate => ({ index, enemy: true, targetable: true, x, y: 1.6, z, radius: AUTO_SPLAT.bodyRadius, ...more });

describe('auto-splat: who the crosshair is on', () => {
  it('someone straight ahead in reach; nobody behind, beside or too far', () => {
    expect(pickAutoTarget(EYE, AHEAD, [who(1, 0, -10)], 20)?.index).toBe(1);
    expect(pickAutoTarget(EYE, AHEAD, [who(1, 0, 10)], 20)).toBeNull();
    expect(pickAutoTarget(EYE, AHEAD, [who(1, 5, -10)], 20)).toBeNull();
    expect(pickAutoTarget(EYE, AHEAD, [who(1, 0, -25)], 20)).toBeNull();
  });

  it('the cone is the body plus a small margin: wider up close, narrower far away', () => {
    // The same angle off the line (about 7°): inside a body 4 m away, well off one 30 m away.
    const a = 0.12;
    expect(pickAutoTarget(EYE, AHEAD, [who(1, Math.tan(a) * 4, -4)], 40)).not.toBeNull();
    expect(pickAutoTarget(EYE, AHEAD, [who(1, Math.tan(a) * 30, -30)], 40)).toBeNull();
    // The margin itself: just inside / outside atan(r/d) + cone.
    const d = 15;
    const edge = Math.tan(Math.atan2(AUTO_SPLAT.bodyRadius, d) + AUTO_SPLAT.cone) * d;
    expect(pickAutoTarget(EYE, AHEAD, [who(1, edge * 0.97, -d)], 30)).not.toBeNull();
    expect(pickAutoTarget(EYE, AHEAD, [who(1, edge * 1.05, -d)], 30)).toBeNull();
  });

  it('never a team-mate, a painted-out or a shielded player', () => {
    expect(pickAutoTarget(EYE, AHEAD, [who(1, 0, -8, { enemy: false })], 20)).toBeNull();
    expect(pickAutoTarget(EYE, AHEAD, [who(1, 0, -8, { targetable: false })], 20)).toBeNull();
    // A team-mate in front of an enemy: the enemy is still picked (the sight ray ignores people).
    expect(pickAutoTarget(EYE, AHEAD, [who(1, 0, -5, { enemy: false }), who(2, 0, -9)], 20)?.index).toBe(2);
  });

  it('the most centred one wins, then the nearer', () => {
    expect(pickAutoTarget(EYE, AHEAD, [who(1, 0.3, -8), who(2, 0, -12)], 20)?.index).toBe(2);
    expect(pickAutoTarget(EYE, AHEAD, [who(1, 0, -12), who(2, 0, -6)], 20)?.index).toBe(2);
  });

  it('reach follows the blaster in hand: a share of its paint reach, capped', () => {
    const starter = autoReach(blasterReach(GEAR_DEFS.splatShot));
    expect(starter).toBeCloseTo(Math.min(AUTO_SPLAT.maxRange, blasterReach(GEAR_DEFS.splatShot) * AUTO_SPLAT.reachShare), 9);
    for (const id of MAIN_GEAR) {
      const r = autoReach(blasterReach(blasterDef(id)));
      expect(r).toBeGreaterThan(0);
      expect(r).toBeLessThanOrEqual(AUTO_SPLAT.maxRange);
      expect(r).toBeLessThan(blasterReach(blasterDef(id)) + 1e-9);
    }
    // The pump and the hose reach less far than the Paint Popper, so they wait for closer targets.
    expect(autoReach(blasterReach(blasterDef('bloopPump')))).toBeLessThan(starter);
    expect(autoReach(blasterReach(blasterDef('hoseSprayer')))).toBeLessThan(starter);
    const far = (starter + autoReach(blasterReach(blasterDef('hoseSprayer')))) / 2;
    expect(pickAutoTarget(EYE, AHEAD, [who(1, 0, -far)], starter)).not.toBeNull();
    expect(pickAutoTarget(EYE, AHEAD, [who(1, 0, -far)], autoReach(blasterReach(blasterDef('hoseSprayer'))))).toBeNull();
  });
});

describe('auto-splat: the trigger', () => {
  const base: AutoTriggerInput = { onTarget: true, mode: 'auto', charge: 0, ready: true, enabled: true, dt: 1 / 60 };
  const run = (steps: number, s = freshAutoTrigger(), i: Partial<AutoTriggerInput> = {}) => {
    let held = false;
    for (let k = 0; k < steps; k++) held = autoTrigger(s, { ...base, ...i });
    return held;
  };

  it('holds while on target, a moment after, then lets go', () => {
    const s = freshAutoTrigger();
    expect(autoTrigger(s, base)).toBe(true);
    expect(autoTrigger(s, { ...base, onTarget: false })).toBe(true); // a flicker off the edge
    expect(run(Math.ceil(AUTO_SPLAT.keepFor * 60) + 2, s, { onTarget: false })).toBe(false);
    expect(autoTrigger(s, { ...base, onTarget: false })).toBe(false);
    // Never held without a target first.
    expect(run(5, freshAutoTrigger(), { onTarget: false })).toBe(false);
  });

  it('pump, spin-up and stream hold the same way (their own fire rate and spin-up do the rest)', () => {
    for (const mode of ['pump', 'spin', 'stream'] as const) expect(run(10, freshAutoTrigger(), { mode })).toBe(true);
  });

  it('not while empty or refilling, disabled, painted out (the caller disables)', () => {
    expect(run(3, freshAutoTrigger(), { ready: false })).toBe(false);
    expect(run(3, freshAutoTrigger(), { enabled: false })).toBe(false);
    const s = freshAutoTrigger();
    run(3, s);
    expect(autoTrigger(s, { ...base, enabled: false })).toBe(false);
  });

  it('Long Drip: charges on target, lets go once fully charged (fires), then charges again', () => {
    const s = freshAutoTrigger();
    let charge = 0;
    const seq: boolean[] = [];
    for (let k = 0; k < 200; k++) {
      const held = autoTrigger(s, { ...base, mode: 'charge', charge });
      seq.push(held);
      // A stand-in trigger: charging over 1 s while held, a release fires and starts over.
      charge = held ? Math.min(1, charge + 1 / 60) : 0;
    }
    const releases = seq.filter((h, k) => k > 0 && !h && seq[k - 1]).length;
    expect(releases).toBeGreaterThanOrEqual(2);
    // Every release happened at full charge.
    let c = 0;
    for (let k = 0; k < seq.length; k++) {
      if (k > 0 && !seq[k] && seq[k - 1]) expect(c).toBeGreaterThanOrEqual(AUTO_SPLAT.releaseAt);
      c = seq[k] ? Math.min(1, c + 1 / 60) : 0;
    }
  });

  it('Long Drip: a charge that loses the target is kept a moment, then let go; never started off target', () => {
    const s = freshAutoTrigger();
    autoTrigger(s, { ...base, mode: 'charge', charge: 0 });
    expect(autoTrigger(s, { ...base, mode: 'charge', charge: 0.5, onTarget: false })).toBe(true);
    expect(run(Math.ceil(AUTO_SPLAT.lostGrace * 60) + 2, s, { mode: 'charge', charge: 0.6, onTarget: false })).toBe(false);
    expect(run(5, freshAutoTrigger(), { mode: 'charge', charge: 0, onTarget: false })).toBe(false);
  });
});

describe('auto-splat in every match mode (who counts as a target)', () => {
  // A Capture the Flag line-up on a guest's or the host's mirror: the player (pink 0) and, straight ahead in a row,
  // a pink team-mate carrying the teal flag, a teal carrier of the pink flag, a painted-out teal, a spawn-shielded
  // teal and a teal whose page went away.
  const rules = { hitsToOut: 3, respawnTime: 3, shieldTime: 2 };
  const person = (index: number, team: 'pink' | 'teal', z: number, change: (s: ParticipantState) => void = () => {}) => {
    const state = freshParticipant(rules);
    state.shield = 0;
    change(state);
    return { entry: { index, team }, state, feet: { x: 0, y: 0, z }, height: 1.6, look: { away: false } };
  };
  const people = [
    person(0, 'pink', 0),
    person(1, 'pink', -4),
    person(2, 'teal', -8),
    person(3, 'teal', -12, (s) => (s.target.status = 'out')),
    person(4, 'teal', -16, (s) => (s.shield = 1.5)),
    { ...person(5, 'teal', -20), look: { away: true } },
  ];

  it('marks only other-team people in play, not shielded and not away, as targets (flag carriers included)', () => {
    const list = fillAutoCandidates(people, 0, 'splat', isTargetable, [], []);
    expect(list.map((c) => [c.index, c.enemy && c.targetable])).toEqual([
      [1, false],
      [2, true],
      [3, false],
      [4, false],
      [5, false],
    ]);
    expect(list[1].y).toBeCloseTo(1.6 * AUTO_SPLAT.aimHeight, 6);
  });

  it('picks the enemy carrier behind a team-mate carrier, and nobody once only team-mates and the untargetable are left', () => {
    const list = fillAutoCandidates(people, 0, 'splat', isTargetable, [], []);
    expect(pickAutoTarget({ x: 0, y: 1, z: 0 }, AHEAD, list, 30)?.index).toBe(2);
    const without = fillAutoCandidates(
      people.filter((p) => p.entry.index !== 2),
      0,
      'splat',
      isTargetable,
      [],
      [],
    );
    expect(pickAutoTarget({ x: 0, y: 1, z: 0 }, AHEAD, without, 30)).toBeNull();
  });

  it('reuses its pooled objects step after step', () => {
    const pool: AutoCandidate[] = [];
    const list: AutoCandidate[] = [];
    fillAutoCandidates(people, 0, 'splat', isTargetable, pool, list);
    const first = [...list];
    fillAutoCandidates(people, 3, 'flag', isTargetable, pool, list);
    expect(pool.length).toBe(5);
    expect(list[0]).toBe(first[0]);
    // Seen from teal 3: pink 0 and 1 are the enemies now.
    expect(list.filter((c) => c.enemy && c.targetable).map((c) => c.index)).toEqual([0, 1]);
  });

  it('in Free-for-All everyone else in play is a target, team field or not', () => {
    const list = fillAutoCandidates(people, 0, 'ffa', isTargetable, [], []);
    expect(list.filter((c) => c.enemy && c.targetable).map((c) => c.index)).toEqual([1, 2]);
    expect(list.every((c) => c.enemy)).toBe(true);
  });
});
