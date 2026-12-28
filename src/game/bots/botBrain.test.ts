import { describe, expect, it } from 'vitest';
import { BOT_LEVELS, BOTS, BRAIN, FFA, GEAR, MOVE, PAINT } from '../../config/constants';
import { ffaSpots } from '../world/ffaSpawns';
import { teamSpawns } from '../match/teams';
import { MAPS } from '../world/maps';
import { aimPoint, arriveRadiusFor, createMemory, goForItem, inViewCone, nextGoal, onStuck, resetBrain, think, yawToward, type BrainConfig, type BrainInput, type SeenEnemy } from './botBrain';
import { buildFfaGoals, buildTeamGoals, keepOutOfBase, type TeamGoals } from './botGoals';
import { buildNavGrid } from './navGrid';

const CFG: BrainConfig = { lowPaint: BOTS.lowPaint, minRange: BOTS.minRange, chaseTime: BOTS.chaseTime, muzzleSpeed: PAINT.muzzleSpeed, gravity: PAINT.gravity, aimShare: BOTS.aimShare, fireHeight: 1.17 };
const GOALS: TeamGoals = {
  lanes: [
    [-20, 0, 0],
    [0, 0, 0],
    [20, 0, 0],
  ],
  attack: [
    [-20, 0, -20],
    [0, 0, -20],
    [20, 0, -20],
  ],
  attackLane: [0, 1, 2],
  guard: [
    [-10, 0, 25],
    [10, 0, 25],
  ],
  home: [0, 0, 45],
  enemyHome: [0, 0, -45],
  keepOut: 16,
  enemySpawns: [
    [-5, 0, -45],
    [5, 0, -45],
    [0, 0, -48],
    [0, 0, -42],
  ],
};
const outsideBase = (x: number, z: number) => Math.min(...GOALS.enemySpawns.map((s) => Math.hypot(x - s[0], z - s[2])));
const enemy = (index: number, x: number, z: number, targetable = true): SeenEnemy => ({ index, x, y: 0, z, vx: 0, vz: 0, h: 1.8, targetable });
const input = (seen: SeenEnemy[], over: Partial<BrainInput> = {}): BrainInput => ({
  time: 0,
  x: 0,
  y: 0,
  z: 10,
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
const fixed = (v: number) => () => v;

describe('bot levels', () => {
  it('get harder from Rookie to Buddy to Tricky', () => {
    const { rookie, buddy, tricky } = BOT_LEVELS;
    expect(rookie.reaction).toBeGreaterThan(buddy.reaction);
    expect(buddy.reaction).toBeGreaterThan(tricky.reaction);
    expect(rookie.aimError).toBeGreaterThan(buddy.aimError);
    expect(buddy.aimError).toBeGreaterThan(tricky.aimError);
    expect(rookie.fireFraction).toBeLessThan(buddy.fireFraction);
    expect(buddy.fireFraction).toBeLessThan(tricky.fireFraction);
    expect(rookie.speed).toBeLessThan(buddy.speed);
    expect(buddy.speed).toBeLessThan(tricky.speed);
    expect(rookie.strafeChance).toBeLessThan(tricky.strafeChance);
    expect(rookie.flankChance).toBeLessThan(tricky.flankChance);
  });

  it('keep Rookie beatable: slow to react, wobbly aim, half the fire rate or less, slower than you walk, no flanking', () => {
    const r = BOT_LEVELS.rookie;
    expect(r.reaction).toBeGreaterThanOrEqual(1);
    expect(r.aimError).toBeGreaterThanOrEqual(0.1);
    expect(r.fireFraction).toBeLessThanOrEqual(0.5);
    expect(r.speed).toBeLessThan(MOVE.walkSpeed * 0.7);
    expect(r.flankChance).toBe(0);
  });
});

describe('bot brain: targets', () => {
  it('aims at the nearest visible enemy and waits its reaction time before the first shot', () => {
    const lvl = BOT_LEVELS.buddy;
    const m = createMemory();
    resetBrain(m, GOALS, lvl, 0, fixed(0.9));
    let d = think(m, input([enemy(5, 0, 0), enemy(6, 8, 2)], { time: 1 }), GOALS, lvl, CFG, fixed(0.9));
    expect(m.target).toBe(5);
    expect(d.mode).toBe('engage');
    expect(d.hasAim).toBe(true);
    expect(d.fire).toBe(false);
    d = think(m, input([enemy(5, 0, 0), enemy(6, 8, 2)], { time: 1 + lvl.reaction - 0.05 }), GOALS, lvl, CFG, fixed(0.9));
    expect(d.fire).toBe(false);
    d = think(m, input([enemy(5, 0, 0), enemy(6, 8, 2)], { time: 1 + lvl.reaction + 0.01 }), GOALS, lvl, CFG, fixed(0.9));
    expect(d.fire).toBe(true);
  });

  it('aims at the chest of the target as tall as it is right now, so crouched small players are not missed', () => {
    const lvl = BOT_LEVELS.buddy;
    const aimAt = (h: number) => {
      const m = createMemory();
      resetBrain(m, GOALS, lvl, 0, fixed(0.5));
      return think(m, input([{ ...enemy(5, 0, 0), h }], { time: 1 }), GOALS, lvl, CFG, fixed(0.5)).aimY;
    };
    const tall = aimAt(1.8);
    const crouchedPip = aimAt(0.87);
    // Ten metres away the drop is small: the aim height tracks the target height.
    expect(tall - crouchedPip).toBeGreaterThan((1.8 - 0.87) * BOTS.aimShare * 0.8);
    expect(crouchedPip).toBeLessThan(0.87);
  });

  it('takes longer to start firing on Rookie than on Tricky', () => {
    const firstShot = (level: keyof typeof BOT_LEVELS) => {
      const m = createMemory();
      for (let t = 0; t < 5; t += 0.1) if (think(m, input([enemy(5, 0, 0)], { time: t }), GOALS, BOT_LEVELS[level], CFG, fixed(0.9)).fire) return t;
      return Infinity;
    };
    expect(firstShot('rookie')).toBeGreaterThan(firstShot('buddy'));
    expect(firstShot('buddy')).toBeGreaterThan(firstShot('tricky'));
  });

  it('sticks to its target unless someone else is much closer', () => {
    const lvl = BOT_LEVELS.buddy;
    const m = createMemory();
    think(m, input([enemy(5, 0, 2)]), GOALS, lvl, CFG, fixed(0.9));
    expect(m.target).toBe(5);
    think(m, input([enemy(5, 0, 2), enemy(6, 0, 4)], { time: 0.1 }), GOALS, lvl, CFG, fixed(0.9));
    expect(m.target).toBe(5);
    think(m, input([enemy(5, 0, -10), enemy(6, 0, 8)], { time: 0.2 }), GOALS, lvl, CFG, fixed(0.9));
    expect(m.target).toBe(6);
  });

  it('never aims at or shoots anyone painted out or behind a spawn shield', () => {
    const lvl = BOT_LEVELS.tricky;
    const m = createMemory();
    for (let t = 0; t < 3; t += 0.1) {
      const d = think(m, input([enemy(5, 0, 2, false), enemy(6, 3, 5, false)], { time: t }), GOALS, lvl, CFG, fixed(0.9));
      expect(d.fire).toBe(false);
      expect(d.hasAim).toBe(false);
      expect(m.target).toBe(-1);
    }
    // A target that gets painted out mid-fight is dropped at once (no chasing it to its spawn).
    think(m, input([enemy(5, 0, 2)], { time: 5 }), GOALS, lvl, CFG, fixed(0.9));
    expect(m.target).toBe(5);
    const d = think(m, input([enemy(5, 0, 2, false)], { time: 5.1 }), GOALS, lvl, CFG, fixed(0.9));
    expect(m.target).toBe(-1);
    expect(d.fire).toBe(false);
    expect(d.mode).not.toBe('chase');
  });

  it('chases to where a target was last seen, then gives up', () => {
    const lvl = BOT_LEVELS.buddy;
    const m = createMemory();
    resetBrain(m, GOALS, lvl, 0, fixed(0.9));
    think(m, input([enemy(5, 4, 0)]), GOALS, lvl, CFG, fixed(0.9));
    let d = think(m, input([], { time: 0.5 }), GOALS, lvl, CFG, fixed(0.9));
    expect(d.mode).toBe('chase');
    expect([m.goalX, m.goalZ]).toEqual([4, 0]);
    d = think(m, input([], { time: BOTS.chaseTime + 1 }), GOALS, lvl, CFG, fixed(0.9));
    expect(d.mode).not.toBe('chase');
    expect(m.target).toBe(-1);
  });

  it('holds and strafes at a good range, closes in from far away, and backs off when too close', () => {
    const lvl = BOT_LEVELS.tricky;
    const m = createMemory();
    let d = think(m, input([enemy(5, 0, -2)]), GOALS, lvl, CFG, fixed(0.01));
    expect(d.hold).toBe(true);
    expect(d.strafe).not.toBe(0);
    expect(d.backOff).toBe(false);
    d = think(m, input([enemy(5, 0, 7)], { time: 0.1 }), GOALS, lvl, CFG, fixed(0.9));
    expect(d.backOff).toBe(true);
    const far = createMemory();
    d = think(far, input([enemy(5, 0, 10 - lvl.viewRange * 0.9)]), GOALS, lvl, CFG, fixed(0.9));
    expect(d.hold).toBe(false);
    expect(far.goalKind).toBe('approach');
  });

  it('leads a moving target and aims up for the paintball’s drop', () => {
    const out = { x: 0, y: 0, z: 0 };
    const from = { x: 0, y: 1, z: 0 };
    const to = { x: 0, y: 1, z: -22.5 };
    aimPoint(from, to, 3, 0, 45, 9.81, 0, out);
    expect(out.x).toBeCloseTo(0);
    expect(out.y).toBeCloseTo(1 + 0.5 * 9.81 * 0.25, 2);
    aimPoint(from, to, 3, 0, 45, 9.81, 1, out);
    expect(out.x).toBeGreaterThan(1.4);
    expect(out.x).toBeLessThan(1.6);
  });

  it('sees only inside its view cone and range', () => {
    expect(inViewCone(0, 0, 0, 0, -10, 20, 1)).toBe(true);
    expect(inViewCone(0, 0, 0, 0, 10, 20, 1)).toBe(false);
    expect(inViewCone(0, 0, 0, 0, -30, 20, 1)).toBe(false);
    expect(inViewCone(0, 0, Math.PI / 2, -10, 0, 20, 0.2)).toBe(true);
    expect(yawToward(0, -1)).toBeCloseTo(0);
    expect(yawToward(-1, 0)).toBeCloseTo(Math.PI / 2);
  });
});

describe('bot brain: paint and goals', () => {
  it('refills when low and nobody is in sight, but keeps trading paint while someone is', () => {
    const lvl = BOT_LEVELS.buddy;
    const m = createMemory();
    resetBrain(m, GOALS, lvl, 0, fixed(0.5));
    let d = think(m, input([], { shots: BOTS.lowPaint }), GOALS, lvl, CFG, fixed(0.5));
    expect(d.reload).toBe(true);
    expect(d.mode).toBe('refill');
    d = think(m, input([], { shots: BOTS.lowPaint + 1, time: 1 }), GOALS, lvl, CFG, fixed(0.5));
    expect(d.reload).toBe(false);
    d = think(m, input([enemy(5, 0, 2)], { shots: 3, time: 2 }), GOALS, lvl, CFG, fixed(0.5));
    expect(d.reload).toBe(false);
    expect(d.mode).toBe('engage');
  });

  it('backs off towards home while refilling under fire', () => {
    const lvl = BOT_LEVELS.buddy;
    const m = createMemory();
    const d = think(m, input([enemy(5, 0, 2)], { shots: 0, reloading: true }), GOALS, lvl, CFG, fixed(0.5));
    expect(d.mode).toBe('refill');
    expect(d.fire).toBe(false);
    expect(m.goalKind).toBe('retreat');
    expect(m.goalZ).toBeGreaterThan(10);
  });

  it('pushes through a lane into the enemy half, then roams there or switches lanes', () => {
    const lvl = BOT_LEVELS.buddy;
    const m = createMemory();
    resetBrain(m, GOALS, lvl, 0, fixed(0.9)); // 0.9 ≥ guard chance: an attacker
    expect(m.role).toBe('attacker');
    expect(m.goalKind).toBe('lane');
    const lane = m.lane;
    nextGoal(m, GOALS, 1, fixed(0.9));
    expect(m.goalKind).toBe('attack');
    expect(GOALS.attackLane[GOALS.attack.findIndex((p) => p[0] === m.goalX && p[2] === m.goalZ)]).toBe(lane);
  });

  it('guards hold a spot on their own half and watch the enemy side', () => {
    const lvl = BOT_LEVELS.tricky;
    const m = createMemory();
    resetBrain(m, GOALS, lvl, 0, fixed(0.01));
    expect(m.role).toBe('guard');
    expect(m.goalKind).toBe('guard');
    const d = think(m, input([], { x: m.goalX, z: m.goalZ, time: 0.5 }), GOALS, lvl, CFG, fixed(0.01));
    expect(d.hold).toBe(true);
    expect(d.hasLook).toBe(true);
    expect(d.lookZ).toBe(GOALS.enemyHome[2]);
  });

  it('picks a new goal (and so a new path) when stuck', () => {
    const lvl = BOT_LEVELS.rookie;
    const m = createMemory();
    resetBrain(m, GOALS, lvl, 0, fixed(0.9));
    const before = { serial: m.goalSerial, lane: m.lane };
    onStuck(m, GOALS, 3, fixed(0.9));
    expect(m.goalSerial).toBeGreaterThan(before.serial);
    expect(m.lane).not.toBe(before.lane);
  });

  it('turns towards where a splat came from', () => {
    const lvl = BOT_LEVELS.rookie;
    const m = createMemory();
    resetBrain(m, GOALS, lvl, 0, fixed(0.9));
    const d = think(m, input([], { time: 2, hitX: 9, hitZ: 3, hitTime: 1.5 }), GOALS, lvl, CFG, fixed(0.9));
    expect(d.hasLook).toBe(true);
    expect([d.lookX, d.lookZ]).toEqual([9, 3]);
  });
});

describe('bot brain: no camping the enemy base', () => {
  // An enemy seen standing in its own base, far off: approaching, flanking or chasing it must stop at the edge.
  for (const id of Object.keys(BOT_LEVELS) as (keyof typeof BOT_LEVELS)[]) {
    it(`${id}: approach, flank and chase goals stay out of the enemy base`, () => {
      const lvl = BOT_LEVELS[id];
      for (const r of [0.05, 0.3, 0.6, 0.95]) {
        const m = createMemory();
        resetBrain(m, GOALS, lvl, 0, fixed(r));
        // Standing at the edge of the enemy half, looking at someone deep in their base.
        const at = { x: 3, z: -16 };
        think(m, input([enemy(5, 0, -44)], { time: 1, ...at }), GOALS, lvl, CFG, fixed(r));
        expect(['approach', 'flank']).toContain(m.goalKind);
        expect(outsideBase(m.goalX, m.goalZ)).toBeGreaterThanOrEqual(GOALS.keepOut - 1e-6);
        // Lost sight: the chase to where they were seen stops at the edge too.
        think(m, input([], { time: 1.5, ...at }), GOALS, lvl, CFG, fixed(r));
        expect(m.goalKind).toBe('chase');
        expect(outsideBase(m.goalX, m.goalZ)).toBeGreaterThanOrEqual(GOALS.keepOut - 1e-6);
      }
    });
  }

  it('keepOutOfBase leaves points outside alone and moves points inside to the edge', () => {
    const p = { x: 0, z: 0 };
    expect(keepOutOfBase(GOALS, p)).toBe(false);
    expect(p).toEqual({ x: 0, z: 0 });
    const q = { x: 0, z: -45 };
    expect(keepOutOfBase(GOALS, q)).toBe(true);
    expect(outsideBase(q.x, q.z)).toBeGreaterThanOrEqual(GOALS.keepOut - 1e-6);
  });
});

describe('team goals on the real maps', () => {
  it('keep push points well away from the enemy spawns, so nobody camps them, and have lanes and guard spots', () => {
    for (const map of MAPS) {
      const g = buildNavGrid(map);
      for (const team of ['pink', 'teal'] as const) {
        const own = teamSpawns(map, team).map((s) => s.position);
        const enemy = teamSpawns(map, team === 'pink' ? 'teal' : 'pink').map((s) => s.position);
        const goals = buildTeamGoals(g, map.size, own, enemy, { lanes: BOTS.lanes, spawnKeepOut: BOTS.spawnKeepOut });
        expect(goals.lanes.length, map.id).toBeGreaterThanOrEqual(3);
        expect(goals.attack.length, map.id).toBeGreaterThanOrEqual(2);
        expect(goals.guard.length, map.id).toBeGreaterThanOrEqual(2);
        for (const p of goals.attack) for (const s of enemy) expect(Math.hypot(p[0] - s[0], p[2] - s[2]), map.id).toBeGreaterThanOrEqual(goals.keepOut);
        expect(goals.keepOut).toBeGreaterThanOrEqual(9);
      }
    }
  });
});

describe('bot brain: gear pickups (Step 2.6)', () => {
  it('walks to an item, drops the errand for an enemy in sight, and moves on once there', () => {
    const lvl = BOT_LEVELS.buddy;
    const m = createMemory();
    resetBrain(m, GOALS, lvl, 0, fixed(0.9));
    goForItem(m, 6, 0, 4, 0);
    expect(m.goalKind).toBe('pickup');
    let d = think(m, input([], { time: 0.1 }), GOALS, lvl, CFG, fixed(0.5));
    expect(m.goalKind).toBe('pickup');
    expect(d.hold).toBe(false);
    // Arrived: on to a normal goal straight away.
    d = think(m, input([], { time: 0.2, x: 6, z: 4 }), GOALS, lvl, CFG, fixed(0.5));
    expect(m.goalKind).not.toBe('pickup');
    goForItem(m, 6, 0, 4, 1);
    d = think(m, input([enemy(5, 0, 2)], { time: 1.1 }), GOALS, lvl, CFG, fixed(0.5));
    expect(d.mode).toBe('engage');
  });

  it('only counts as at an item once inside the pickup radius (it must be walked over to be taken)', () => {
    const lvl = BOT_LEVELS.buddy;
    const m = createMemory();
    resetBrain(m, GOALS, lvl, 0, fixed(0.9));
    expect(arriveRadiusFor('pickup')).toBeLessThan(GEAR.pickupRadius);
    expect(arriveRadiusFor('attack')).toBe(BRAIN.arriveRadius);
    goForItem(m, 6, 0, 4, 0);
    // 1.5 m short: inside the normal arrive radius but outside the pickup radius, so keep walking.
    think(m, input([], { time: 0.1, x: 6, z: 5.5 }), GOALS, lvl, CFG, fixed(0.5));
    expect(m.goalKind).toBe('pickup');
    think(m, input([], { time: 0.2, x: 6, z: 4.2 }), GOALS, lvl, CFG, fixed(0.5));
    expect(m.goalKind).not.toBe('pickup');
  });
});

describe('Free-for-All goals and thinking', () => {
  it('roam points spread over the whole of every map, clear of the spawn spots, all reachable', () => {
    for (const map of MAPS) {
      const g = buildNavGrid(map);
      const spots = ffaSpots(map, g).map((s) => s.position);
      const goals = buildFfaGoals(g, spots, { count: FFA.roamPoints, lanes: FFA.lanes, keepOut: FFA.spawnKeepOut });
      expect(goals.attack.length, map.id).toBe(FFA.roamPoints);
      expect(goals.lanes.length, map.id).toBe(FFA.lanes);
      expect(goals.guard, map.id).toEqual([]);
      expect(goals.retreatAway).toBe(true);
      for (const p of goals.attack) for (const s of spots) expect(Math.hypot(p[0] - s[0], p[2] - s[2]), map.id).toBeGreaterThanOrEqual(FFA.spawnKeepOut);
      // Not just one end: points in at least three of the map's four quarters, and across both team halves.
      const quarters = new Set(goals.attack.map((p) => `${p[0] >= 0}${p[2] >= 0}`));
      expect(quarters.size, map.id).toBeGreaterThanOrEqual(3);
      const pink = teamSpawns(map, 'pink').map((s) => s.position);
      const teal = teamSpawns(map, 'teal').map((s) => s.position);
      const nearer = (p: number[], a: number[][], b: number[][]) => Math.min(...a.map((s) => Math.hypot(p[0] - s[0], p[2] - s[2]))) < Math.min(...b.map((s) => Math.hypot(p[0] - s[0], p[2] - s[2])));
      expect(goals.attack.some((p) => nearer(p, pink, teal)), map.id).toBe(true);
      expect(goals.attack.some((p) => nearer(p, teal, pink)), map.id).toBe(true);
      goals.attackLane.forEach((l) => expect(l).toBeLessThan(goals.lanes.length));
    }
  });

  const FFA_GOALS = buildFfaGoals(buildNavGrid(MAPS.find((m) => m.id === 'training')!), [[0, 0, 0]], { count: 8, lanes: 3, keepOut: FFA.spawnKeepOut });

  it('every bot roams (no guards), lane first, then roam points, never a spawn spot', () => {
    for (const r of [0.01, 0.5, 0.95]) {
      const m = createMemory();
      resetBrain(m, FFA_GOALS, BOT_LEVELS.tricky, 0, fixed(r));
      expect(m.goalKind).toBe('lane');
      for (let k = 0; k < 6; k++) {
        nextGoal(m, FFA_GOALS, k + 1, fixed(r));
        expect(['lane', 'attack']).toContain(m.goalKind);
        expect(Math.hypot(m.goalX, m.goalZ)).toBeGreaterThanOrEqual(FFA.spawnKeepOut - 1e-6);
      }
    }
  });

  it('targets the nearest rival it can see, and refilling under fire backs off away from them', () => {
    const lvl = BOT_LEVELS.buddy;
    const m = createMemory();
    resetBrain(m, FFA_GOALS, lvl, 0, fixed(0.9));
    think(m, input([enemy(3, 20, 10), enemy(6, 4, 14), enemy(2, -9, 10, false)]), FFA_GOALS, lvl, CFG, fixed(0.9));
    expect(m.target).toBe(6);
    const r = createMemory();
    think(r, input([enemy(5, 0, 4)], { shots: 0, reloading: true, x: 0, z: 10 }), FFA_GOALS, lvl, CFG, fixed(0.5));
    expect(r.goalKind).toBe('retreat');
    // Away from the rival at z 4 (not towards the map's centre at z 0).
    expect(r.goalZ).toBeGreaterThan(10);
  });

  it('a bot that rolled the guard role goes back to roaming after a refill (no guard spots in Free-for-All)', () => {
    const lvl = BOT_LEVELS.tricky;
    const m = createMemory();
    resetBrain(m, FFA_GOALS, lvl, 0, fixed(0.01)); // 0.01 is below every guard chance: a guard
    expect(m.role).toBe('guard');
    m.mode = 'refill';
    think(m, input([], { time: 1 }), FFA_GOALS, lvl, CFG, fixed(0.5));
    expect(m.mode).toBe('push');
    // In Team Splat the same bot guards again after its refill.
    const t = createMemory();
    resetBrain(t, GOALS, lvl, 0, fixed(0.01));
    t.mode = 'refill';
    think(t, input([], { time: 1 }), GOALS, lvl, CFG, fixed(0.5));
    expect(t.mode).toBe('guard');
  });

  it('waiting at a roam point it watches where it last saw a rival, then the middle once that is old', () => {
    const lvl = BOT_LEVELS.buddy;
    const wait = (lastSeenTime: number) => {
      const m = createMemory();
      resetBrain(m, FFA_GOALS, lvl, 0, fixed(0.9));
      m.goalKind = 'attack';
      m.goalX = 0;
      m.goalZ = 10;
      m.holdUntil = 100;
      m.lastSeenX = 12;
      m.lastSeenZ = -7;
      m.lastSeenTime = lastSeenTime;
      return think(m, input([], { time: 10 }), FFA_GOALS, lvl, CFG, fixed(0.9));
    };
    expect(wait(8)).toMatchObject({ hold: true, hasLook: true, lookX: 12, lookZ: -7 });
    expect(wait(10 - BRAIN.ffaWatchMemory - 1)).toMatchObject({ hold: true, hasLook: true, lookX: FFA_GOALS.enemyHome[0], lookZ: FFA_GOALS.enemyHome[2] });
  });
});
