import { describe, expect, it } from 'vitest';
import { BOT_LEVELS, BOTS, CTF, PAINT } from '../../config/constants';
import { createFlags, type FlagMatchState } from '../match/flagState';
import { arriveRadiusFor, createMemory, goForItem, resetBrain, think, type BrainConfig, type BrainInput, type SeenEnemy } from './botBrain';
import type { TeamGoals } from './botGoals';
import { chooseFlagGoal, defendSpot, flagRoles, freshFlagGoal, type FlagRole, type FlagView } from './botFlag';

const CFG: BrainConfig = { lowPaint: BOTS.lowPaint, minRange: BOTS.minRange, chaseTime: BOTS.chaseTime, muzzleSpeed: PAINT.muzzleSpeed, gravity: PAINT.gravity, aimShare: BOTS.aimShare, fireHeight: 1.17 };
/** Pink's view: home in the south (+z), the enemy in the north. */
const GOALS: TeamGoals = {
  lanes: [
    [-20, 0, 0],
    [0, 0, 0],
    [20, 0, 0],
  ],
  attack: [[0, 0, -20]],
  attackLane: [1],
  guard: [[0, 0, 25]],
  home: [0, 0, 45],
  enemyHome: [0, 0, -45],
  keepOut: 16,
  enemySpawns: [
    [-5, 0, -45],
    [5, 0, -45],
  ],
};
const HOMES = { pink: [0, 0, 44] as [number, number, number], teal: [0, 0, -44] as [number, number, number] };
const fromEnemySpawns = (x: number, z: number) => Math.min(...GOALS.enemySpawns.map((s) => Math.hypot(x - s[0], z - s[2])));

/** Pink bot 1 at (x, z) with the given role, reading `s`. */
const view = (s: FlagMatchState, role: FlagRole, x: number, z: number, index = 1, slot = 0, prev = 'none'): FlagView => ({
  index,
  team: 'pink',
  role,
  x,
  z,
  own: s.flags.pink,
  enemy: s.flags.teal,
  slot,
  slots: 3,
  prev,
});
const choose = (v: FlagView) => chooseFlagGoal(v, GOALS, freshFlagGoal());

describe('Capture the Flag bots: roles', () => {
  it('one in three bots defends (at least one with two or more bots), the first bot of a team always attacks', () => {
    const roster = (pink: number, teal: number) => [
      { team: 'pink' as const, isPlayer: true },
      ...Array.from({ length: pink }, () => ({ team: 'pink' as const, isPlayer: false })),
      ...Array.from({ length: teal }, () => ({ team: 'teal' as const, isPlayer: false })),
    ];
    expect(flagRoles(roster(1, 2))).toEqual(['attacker', 'attacker', 'attacker', 'defender']);
    expect(flagRoles(roster(3, 4))).toEqual(['attacker', 'attacker', 'defender', 'attacker', 'attacker', 'defender', 'attacker', 'attacker']);
    expect(flagRoles(roster(0, 1))).toEqual(['attacker', 'attacker']);
  });
});

describe('Capture the Flag bots: goal choice', () => {
  it('attackers go to grab the enemy flag at its base, urgently', () => {
    const s = createFlags(HOMES, 8);
    expect(choose(view(s, 'attacker', 0, 20))).toMatchObject({ active: true, kind: 'grab', x: 0, z: -44, urgent: true });
  });

  it('attackers go to the enemy flag where it was dropped', () => {
    const s = createFlags(HOMES, 8);
    Object.assign(s.flags.teal, { status: 'dropped', x: 12, y: 0, z: -3, returnIn: 10 });
    expect(choose(view(s, 'attacker', 0, 20))).toMatchObject({ kind: 'grab', x: 12, z: -3 });
  });

  it('the carrier heads home to capture, and waits there while its own flag is away', () => {
    const s = createFlags(HOMES, 8);
    Object.assign(s.flags.teal, { status: 'carried', carrier: 1, x: 0, z: -40 });
    expect(choose(view(s, 'attacker', 0, -40))).toMatchObject({ kind: 'carry', x: 0, z: 44, urgent: true, hold: false });
    Object.assign(s.flags.pink, { status: 'carried', carrier: 5, x: 30, z: -10 });
    expect(choose(view(s, 'attacker', 0, -40))).toMatchObject({ kind: 'carry', z: 44, hold: true });
  });

  it('a carrier near its own dropped flag touches it first (it goes home)', () => {
    const s = createFlags(HOMES, 8);
    Object.assign(s.flags.teal, { status: 'carried', carrier: 1 });
    Object.assign(s.flags.pink, { status: 'dropped', x: 5, y: 0, z: 10, returnIn: 15 });
    expect(choose(view(s, 'attacker', 0, 0))).toMatchObject({ kind: 'return', x: 5, z: 10, urgent: true });
  });

  it('defenders always return their own dropped flag; attackers only when near', () => {
    const s = createFlags(HOMES, 8);
    Object.assign(s.flags.pink, { status: 'dropped', x: 0, y: 0, z: -30, returnIn: 15 });
    expect(choose(view(s, 'defender', 0, 40))).toMatchObject({ kind: 'return', z: -30 });
    expect(choose(view(s, 'attacker', 0, 40)).kind).toBe('grab');
    expect(choose(view(s, 'attacker', 0, -30 + CTF.returnRange - 1)).kind).toBe('return');
  });

  it('defenders always chase the enemy carrier of their flag; attackers only when near', () => {
    const s = createFlags(HOMES, 8);
    Object.assign(s.flags.pink, { status: 'carried', carrier: 6, x: 4, y: 0, z: 10 });
    expect(choose(view(s, 'defender', 0, 44))).toMatchObject({ kind: 'stop', x: 4, z: 10, urgent: true });
    expect(choose(view(s, 'attacker', 0, -40)).kind).toBe('grab');
    expect(choose(view(s, 'attacker', 0, 10 + CTF.chaseRange - 1)).kind).toBe('stop');
  });

  it('chasing the carrier never goes into the enemy base, even while it waits on its own pad among its spawns', () => {
    const s = createFlags(HOMES, 8);
    // Both flags taken: teal's carrier waits on teal's pad for its own flag to come back.
    Object.assign(s.flags.teal, { status: 'carried', carrier: 1, x: 0, z: 30 });
    Object.assign(s.flags.pink, { status: 'carried', carrier: 6, x: 0.5, y: 0, z: -44 });
    for (const [role, x, z] of [
      ['defender', 0, 40],
      ['attacker', 0, -30],
      ['defender', 3, -35],
    ] as const) {
      const g = choose(view(s, role, x, z, 2));
      expect(g).toMatchObject({ kind: 'stop', urgent: true, detour: false });
      expect(fromEnemySpawns(g.x, g.z)).toBeGreaterThanOrEqual(GOALS.keepOut - 1e-6);
    }
    // Out in the open the chase goes right to the carrier.
    Object.assign(s.flags.pink, { x: 4, z: 0 });
    expect(choose(view(s, 'defender', 0, 40, 2))).toMatchObject({ kind: 'stop', x: 4, z: 0 });
  });

  it('chase and return ranges have slack for a bot already on that errand', () => {
    const s = createFlags(HOMES, 8);
    Object.assign(s.flags.pink, { status: 'carried', carrier: 6, x: 0, y: 0, z: 0 });
    const edge = CTF.chaseRange + CTF.goalHysteresis / 2;
    expect(choose(view(s, 'attacker', edge, 0, 1, 0, 'grab')).kind).toBe('grab');
    expect(choose(view(s, 'attacker', edge, 0, 1, 0, 'stop')).kind).toBe('stop');
    expect(choose(view(s, 'attacker', CTF.chaseRange + CTF.goalHysteresis + 0.5, 0, 1, 0, 'stop')).kind).toBe('grab');
    Object.assign(s.flags.pink, { status: 'dropped', x: 0, z: 0, returnIn: 10 });
    const far = CTF.returnRange + CTF.goalHysteresis / 2;
    expect(choose(view(s, 'attacker', 0, far, 1, 0, 'grab')).kind).toBe('grab');
    expect(choose(view(s, 'attacker', 0, far, 1, 0, 'return')).kind).toBe('return');
  });

  it('an item may come first only on a far grab trip or a goal that is not urgent', () => {
    const s = createFlags(HOMES, 8);
    expect(choose(view(s, 'attacker', 0, 40)).detour).toBe(true); // 84 m from the enemy flag
    expect(choose(view(s, 'attacker', 0, -44 + CTF.laneFirst - 1)).detour).toBe(false);
    expect(choose(view(s, 'defender', 0, 40)).detour).toBe(true);
    Object.assign(s.flags.teal, { status: 'carried', carrier: 1, x: 0, z: -10 });
    expect(choose(view(s, 'attacker', 0, -10)).detour).toBe(false); // carrying home
    expect(choose(view(s, 'attacker', 0, 0, 3)).detour).toBe(true); // escorting
  });

  it('attackers escort a team-mate carrying the flag, never into the enemy base', () => {
    const s = createFlags(HOMES, 8);
    Object.assign(s.flags.teal, { status: 'carried', carrier: 2, x: 0, z: -43 });
    const g = choose(view(s, 'attacker', 0, 0));
    expect(g).toMatchObject({ kind: 'escort', urgent: false });
    expect(fromEnemySpawns(g.x, g.z)).toBeGreaterThanOrEqual(GOALS.keepOut - 1e-6);
  });

  it('defenders hold spots near their own flag, towards the enemy, spread by slot', () => {
    const s = createFlags(HOMES, 8);
    const spots = [0, 1, 2].map((slot) => choose(view(s, 'defender', 0, 0, 1, slot)));
    for (const g of spots) {
      expect(g).toMatchObject({ kind: 'defend', hold: true, urgent: false });
      expect(Math.hypot(g.x - 0, g.z - 44)).toBeCloseTo(CTF.defendDistance, 5);
      expect(g.z).toBeLessThan(44); // towards the enemy
      expect(fromEnemySpawns(g.x, g.z)).toBeGreaterThan(GOALS.keepOut);
    }
    expect(new Set(spots.map((g) => g.x.toFixed(2))).size).toBe(3);
    const out = { x: 0, z: 0 };
    expect(defendSpot(s.flags.pink, s.flags.teal, 4, 3, out)).toEqual(defendSpot(s.flags.pink, s.flags.teal, 1, 3, { x: 0, z: 0 }));
  });

  it('flag goals must be walked right into', () => {
    expect(arriveRadiusFor('grab')).toBeLessThan(CTF.grabRadius);
    expect(arriveRadiusFor('return')).toBeLessThan(CTF.grabRadius);
    expect(arriveRadiusFor('carry')).toBeLessThan(CTF.captureRadius);
  });
});

describe('Capture the Flag bots: the brain follows the flag goal', () => {
  const lvl = BOT_LEVELS.buddy;
  const enemy = (index: number, x: number, z: number): SeenEnemy => ({ index, x, y: 0, z, vx: 0, vz: 0, h: 1.8, targetable: true });
  const input = (x: number, z: number, seen: SeenEnemy[] = [], over: Partial<BrainInput> = {}): BrainInput => ({
    time: 1,
    x,
    y: 0,
    z,
    shots: 30,
    tankSize: 30,
    reloading: false,
    seen,
    seenCount: seen.length,
    hitX: 0,
    hitZ: 0,
    hitTime: -Infinity,
    ...over,
  });
  const fresh = () => {
    const m = createMemory();
    resetBrain(m, GOALS, lvl, 0, () => 0.5);
    return m;
  };

  it('a far attacker goes through its lane first, then to the flag', () => {
    const s = createFlags(HOMES, 8);
    const m = fresh();
    const flag = choose(view(s, 'attacker', 0, 40));
    think(m, input(0, 40), GOALS, lvl, CFG, () => 0.5, flag);
    expect(m.goalKind).toBe('lane');
    expect([m.goalX, m.goalZ]).toEqual([GOALS.lanes[m.lane][0], GOALS.lanes[m.lane][2]]);
    think(m, input(m.goalX, m.goalZ + 1), GOALS, lvl, CFG, () => 0.5, flag);
    expect(m.goalKind).toBe('grab');
    expect([m.goalX, m.goalZ]).toEqual([0, -44]);
  });

  it('keeps walking an urgent goal while firing at someone in view', () => {
    const s = createFlags(HOMES, 8);
    Object.assign(s.flags.teal, { status: 'carried', carrier: 1 });
    const m = fresh();
    const flag = choose(view(s, 'attacker', 0, -10));
    const d = think(m, input(0, -10, [enemy(5, 3, -4)], { time: 5 }), GOALS, lvl, CFG, () => 0.5, flag);
    expect(d.hasAim).toBe(true);
    expect(d.hold).toBe(false);
    expect(m.goalKind).toBe('carry');
    // Later, still in view and past the reaction time: it fires on the way.
    const d2 = think(m, input(0, -9, [enemy(5, 3, -4)], { time: 7 }), GOALS, lvl, CFG, () => 0.5, flag);
    expect(d2.fire).toBe(true);
    expect(d2.hold).toBe(false);
    expect(m.goalKind).toBe('carry');
  });

  it('a defender trades paint as usual (not urgent), then goes back to its spot and holds it', () => {
    const s = createFlags(HOMES, 8);
    const m = fresh();
    const flag = choose(view(s, 'defender', 0, 40));
    const d = think(m, input(0, 40, [enemy(5, 3, 32)]), GOALS, lvl, CFG, () => 0.5, flag);
    expect(d.hold).toBe(true);
    const g = choose(view(s, 'defender', flag.x, flag.z));
    m.target = -1;
    const d2 = think(m, input(g.x, g.z, [], { time: 20 }), GOALS, lvl, CFG, () => 0.5, g);
    expect(m.goalKind).toBe('defend');
    expect(d2.hold).toBe(true);
    expect(d2.hasLook).toBe(true);
  });

  it('a new path only when the goal moved more than CTF.replan', () => {
    const s = createFlags(HOMES, 8);
    Object.assign(s.flags.pink, { status: 'carried', carrier: 6, x: 4, y: 0, z: 10 });
    const m = fresh();
    think(m, input(0, 20), GOALS, lvl, CFG, () => 0.5, choose(view(s, 'defender', 0, 20)));
    const serial = m.goalSerial;
    s.flags.pink.x = 5;
    think(m, input(0, 20, [], { time: 2 }), GOALS, lvl, CFG, () => 0.5, choose(view(s, 'defender', 0, 20)));
    expect(m.goalSerial).toBe(serial);
    s.flags.pink.x = 4 + CTF.replan + 1;
    think(m, input(0, 20, [], { time: 3 }), GOALS, lvl, CFG, () => 0.5, choose(view(s, 'defender', 0, 20)));
    expect(m.goalSerial).toBe(serial + 1);
  });

  it('keeps walking to an item while the flag goal allows a detour, and leaves it for an urgent one', () => {
    const s = createFlags(HOMES, 8);
    const m = fresh();
    goForItem(m, 10, 0, 30, 1);
    // A far grab trip: the item first.
    for (let k = 0; k < 6; k++) think(m, input(0, 40, [], { time: 1 + k }), GOALS, lvl, CFG, () => 0.5, choose(view(s, 'attacker', 0, 40)));
    expect([m.goalKind, m.goalX, m.goalZ]).toEqual(['pickup', 10, 30]);
    // Reached: on to the flag (by its lane, as it is far).
    think(m, input(10, 30, [], { time: 8 }), GOALS, lvl, CFG, () => 0.5, choose(view(s, 'attacker', 10, 30)));
    expect(m.goalKind).toBe('lane');
    // On the way to an item when its own flag is carried off nearby: the chase wins.
    goForItem(m, -10, 0, 30, 9);
    Object.assign(s.flags.pink, { status: 'carried', carrier: 6, x: 0, y: 0, z: 25 });
    think(m, input(0, 40, [], { time: 10 }), GOALS, lvl, CFG, () => 0.5, choose(view(s, 'attacker', 0, 40)));
    expect(m.goalKind).toBe('stop');
  });

  it('a new grab trip after another flag errand goes by a lane again', () => {
    const s = createFlags(HOMES, 8);
    const m = fresh();
    m.flagLaneDone = true;
    m.goalKind = 'escort';
    think(m, input(0, 40), GOALS, lvl, CFG, () => 0.5, choose(view(s, 'attacker', 0, 40)));
    expect(m.goalKind).toBe('lane');
    // A grab trip interrupted by a refill keeps its progress.
    m.flagLaneDone = true;
    m.goalKind = 'retreat';
    think(m, input(0, 40, [], { time: 2 }), GOALS, lvl, CFG, () => 0.5, choose(view(s, 'attacker', 0, 40)));
    expect(m.goalKind).toBe('grab');
  });

  it('without a flag goal (Team Splat) the brain plans its usual lane push', () => {
    const a = fresh();
    expect(a.goalKind).toBe('lane');
    expect([a.goalX, a.goalY, a.goalZ]).toEqual(GOALS.lanes[a.lane]);
    const lane = a.lane;
    const d = think(a, input(0, 10), GOALS, lvl, CFG, () => 0.5);
    expect(a.goalKind).toBe('lane');
    expect(a.lane).toBe(lane);
    expect(d.mode).toBe('push');
    // At the lane point: on into the enemy half (the attack point), never a flag goal.
    think(a, input(a.goalX, a.goalZ, [], { time: 2 }), GOALS, lvl, CFG, () => 0.5);
    expect([a.goalKind, a.goalX, a.goalZ]).toEqual(['attack', 0, -20]);
    const b = fresh();
    think(b, input(0, 10), GOALS, lvl, CFG, () => 0.5, null);
    expect({ ...b, out: null, goalSerial: 0 }).toMatchObject({ goalKind: 'lane', mode: 'push', goalSerial: 0 });
  });
});
