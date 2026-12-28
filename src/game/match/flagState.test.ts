import { describe, expect, it } from 'vitest';
import { BOUNCE_PADS, CTF, MOVE, MOVERS, PHYSICS } from '../../config/constants';
import { MAPS } from '../world/maps';
import { createFlags, carriedBy, dropFlag, flagAwards, flagEventToMatch, flagWinner, stepFlags, withinReach, type FlagEventKind, type FlagLander, type FlagPerson, type FlagRules } from './flagState';
import { createMatch, recordPaintOut, recordSplat, tickMatch, type MatchRules } from './matchState';
import type { TeamId } from './teams';

const RULES: FlagRules = { grabRadius: CTF.grabRadius, captureRadius: CTF.captureRadius, reachHeight: CTF.reachHeight, returnTime: CTF.returnTime, capturesToWin: CTF.capturesToWin, jumpDrop: CTF.jumpDrop };
const HOMES = { pink: [0, 0, 40] as [number, number, number], teal: [0, 0, -40] as [number, number, number] };
const DT = 1 / 60;

/** Pink 0, 1; Teal 2, 3 — all far from both flags, in play. */
function setup() {
  const s = createFlags(HOMES, 4);
  const people: FlagPerson[] = [
    { team: 'pink', x: 10, y: 0, z: 0, inPlay: true },
    { team: 'pink', x: -10, y: 0, z: 0, inPlay: true },
    { team: 'teal', x: 10, y: 0, z: 5, inPlay: true },
    { team: 'teal', x: -10, y: 0, z: 5, inPlay: true },
  ];
  const events: [FlagEventKind, TeamId, number][] = [];
  const emit = (k: FlagEventKind, t: TeamId, by: number) => events.push([k, t, by]);
  const put = (i: number, x: number, y: number, z: number) => Object.assign(people[i], { x, y, z });
  /** Walks participant i to (x, y, z) in steps of at most 1 m, one flag step each (a carrier put somewhere else in
   *  one step drops the flag); returns whether any step won. */
  const walk = (i: number, x: number, y: number, z: number, rules: FlagRules = RULES, e?: typeof emit) => {
    const p = people[i];
    const n = Math.max(1, Math.ceil(Math.hypot(x - p.x, y - p.y, z - p.z)));
    const [sx, sy, sz] = [p.x, p.y, p.z];
    let won = false;
    for (let k = 1; k <= n; k++) {
      put(i, sx + ((x - sx) * k) / n, sy + ((y - sy) * k) / n, sz + ((z - sz) * k) / n);
      won = stepFlags(s, people, DT, rules, e) || won;
    }
    return won;
  };
  return { s, people, events, emit, put, walk };
}

describe('Capture the Flag rules', () => {
  it('starts with both flags at home, no captures', () => {
    const { s } = setup();
    expect(s.flags.pink).toMatchObject({ status: 'home', carrier: -1, x: 0, z: 40 });
    expect(s.flags.teal).toMatchObject({ status: 'home', z: -40 });
    expect(s.captures).toEqual({ pink: 0, teal: 0 });
    expect(flagWinner(s, RULES)).toBeNull();
  });

  it('reach is horizontal within the radius and limited up and down', () => {
    expect(withinReach(1, 0, 0, 0, 0, 0, 1.4, 1.8)).toBe(true);
    expect(withinReach(1.5, 0, 0, 0, 0, 0, 1.4, 1.8)).toBe(false);
    expect(withinReach(0, 2, 0, 0, 0, 0, 1.4, 1.8)).toBe(false);
  });

  it('walking into the enemy flag grabs it; walking into your own flag at home does nothing', () => {
    const { s, people, events, emit, put } = setup();
    put(0, 0, 0, 40); // own flag
    stepFlags(s, people, DT, RULES, emit);
    expect(s.flags.pink.status).toBe('home');
    expect(events).toEqual([]);
    put(0, 0.5, 0.2, -40.5); // enemy flag
    stepFlags(s, people, DT, RULES, emit);
    expect(s.flags.teal).toMatchObject({ status: 'carried', carrier: 0 });
    expect(carriedBy(s, 0)).toBe('teal');
    expect(carriedBy(s, 1)).toBeNull();
    expect(s.stats[0].grabs).toBe(1);
    expect(events).toEqual([['grab', 'teal', 0]]);
  });

  it('the lower index wins when two reach a flag in the same step', () => {
    const { s, people, put } = setup();
    put(1, 0, 0, -40);
    put(0, 0.3, 0, -40);
    stepFlags(s, people, DT, RULES);
    expect(s.flags.teal.carrier).toBe(0);
  });

  it('painted-out (not in play) people cannot grab', () => {
    const { s, people, put } = setup();
    put(0, 0, 0, -40);
    people[0].inPlay = false;
    stepFlags(s, people, DT, RULES);
    expect(s.flags.teal.status).toBe('home');
  });

  it('the flag follows its carrier', () => {
    const { s, people, put, walk } = setup();
    put(0, 0, 0, -40);
    stepFlags(s, people, DT, RULES);
    walk(0, 3, 1, -20);
    expect(s.flags.teal).toMatchObject({ status: 'carried', x: 3, y: 1, z: -20 });
  });

  it('carrying it to your own pad while your flag is home captures it', () => {
    const { s, people, events, emit, put, walk } = setup();
    put(0, 0, 0, -40);
    stepFlags(s, people, DT, RULES, emit);
    expect(walk(0, 1.5, 0, 39, RULES, emit)).toBe(false);
    expect(s.captures.pink).toBe(1);
    expect(s.flags.teal).toMatchObject({ status: 'home', carrier: -1, x: 0, z: -40 });
    expect(s.stats[0].captures).toBe(1);
    expect(events.at(-1)).toEqual(['capture', 'teal', 0]);
  });

  it('no capture while your own flag is away; it counts once it is back', () => {
    const { s, people, put, walk } = setup();
    put(0, 0, 0, -40); // pink grabs teal's flag
    put(2, 0, 0, 40); // teal grabs pink's flag
    stepFlags(s, people, DT, RULES);
    expect(s.flags.pink.carrier).toBe(2);
    walk(2, 5, 0, 30);
    walk(0, 0, 0, 40);
    expect(s.captures.pink).toBe(0);
    expect(s.flags.teal.carrier).toBe(0);
    // Teal's carrier is painted out and drops pink's flag; pink touches it (returned), then the capture counts.
    walk(2, 5, 0, 10);
    expect(dropFlag(s, 2, 5, 0, 10, 1, RULES)).toBe(true);
    expect(s.stats[1].carrierStops).toBe(1);
    put(1, 5, 0, 10.5);
    stepFlags(s, people, DT, RULES);
    expect(s.flags.pink.status).toBe('home');
    expect(s.stats[1].returns).toBe(1);
    // The carrier (index 0) was checked before the return this step: the capture counts on the next one.
    stepFlags(s, people, DT, RULES);
    expect(s.captures.pink).toBe(1);
  });

  it('a dropped flag is picked up again by the other team', () => {
    const { s, people, events, emit, put } = setup();
    put(0, 0, 0, -40);
    stepFlags(s, people, DT, RULES);
    dropFlag(s, 0, 4, 0, -10, 3, RULES, emit);
    expect(s.flags.teal).toMatchObject({ status: 'dropped', carrier: -1, x: 4, z: -10, returnIn: RULES.returnTime });
    expect(events).toEqual([['drop', 'teal', 0]]);
    put(1, 4.5, 0, -10);
    stepFlags(s, people, DT, RULES, emit);
    expect(s.flags.teal).toMatchObject({ status: 'carried', carrier: 1, returnIn: 0 });
    expect(s.stats[1].grabs).toBe(1);
  });

  it('touched by its own team a dropped flag goes home at once', () => {
    const { s, people, events, emit, put } = setup();
    put(0, 0, 0, -40);
    stepFlags(s, people, DT, RULES);
    dropFlag(s, 0, 4, 0, -10, -1, RULES);
    put(3, 4, 0.5, -11);
    stepFlags(s, people, DT, RULES, emit);
    expect(s.flags.teal).toMatchObject({ status: 'home', x: 0, z: -40, returnIn: 0 });
    expect(s.stats[3].returns).toBe(1);
    expect(events).toEqual([['return', 'teal', 3]]);
  });

  it('untouched, a dropped flag goes home by itself after the return time', () => {
    const { s, people, events, emit, put } = setup();
    put(0, 0, 0, -40);
    stepFlags(s, people, DT, RULES);
    put(0, 20, 0, 0);
    dropFlag(s, 0, 4, 0, -10, -1, RULES);
    for (let t = 0; t < RULES.returnTime - 0.1; t += DT) stepFlags(s, people, DT, RULES, emit);
    expect(s.flags.teal.status).toBe('dropped');
    expect(s.flags.teal.returnIn).toBeGreaterThan(0);
    for (let k = 0; k < 10; k++) stepFlags(s, people, DT, RULES, emit);
    expect(s.flags.teal.status).toBe('home');
    expect(events).toEqual([['home', 'teal', -1]]);
  });

  it('timers stop at dt 0', () => {
    const { s, people, put } = setup();
    put(0, 0, 0, -40);
    stepFlags(s, people, DT, RULES);
    put(0, 20, 0, 0);
    dropFlag(s, 0, 4, 0, -10, -1, RULES);
    stepFlags(s, people, 0, RULES);
    expect(s.flags.teal.returnIn).toBe(RULES.returnTime);
  });

  it('a carrier no longer in play drops the flag where they stand', () => {
    const { s, people, events, emit, put } = setup();
    put(0, 0, 0, -40);
    stepFlags(s, people, DT, RULES);
    put(0, 7, 0, -12);
    people[0].inPlay = false;
    stepFlags(s, people, DT, RULES, emit);
    expect(s.flags.teal).toMatchObject({ status: 'dropped', x: 7, z: -12 });
    expect(events).toEqual([['drop', 'teal', 0]]);
  });

  it('dropFlag does nothing for someone not carrying', () => {
    const { s } = setup();
    expect(dropFlag(s, 1, 0, 0, 0, 2, RULES)).toBe(false);
    expect(s.stats[2].carrierStops).toBe(0);
  });

  it('the first team to the target wins, and nothing happens after', () => {
    const { s, people, walk, put } = setup();
    for (let k = 0; k < RULES.capturesToWin; k++) {
      walk(2, 0, 0, 40);
      expect(s.flags.pink.carrier).toBe(2);
      const won = walk(2, 0, 0, -40);
      expect(won).toBe(k === RULES.capturesToWin - 1);
    }
    expect(flagWinner(s, RULES)).toBe('teal');
    expect(s.captures).toEqual({ pink: 0, teal: 3 });
    put(0, 0, 0, -40);
    stepFlags(s, people, DT, RULES);
    expect(s.flags.teal.status).toBe('home');
  });

  it('keeps its own objects through grabs, drops, returns and captures (the runtime and the HUD hold them)', () => {
    const scores = { pink: 0, teal: 0 };
    const s = createFlags(HOMES, 4, scores);
    const people: FlagPerson[] = [{ team: 'teal', x: 0, y: 0, z: 40, inPlay: true }];
    const kept = [s.flags, s.flags.pink, s.flags.teal, s.captures, s.stats, s.stats[0]];
    stepFlags(s, people, DT, RULES);
    dropFlag(s, 0, 0, 0, 30, -1, RULES);
    people[0].z = 25;
    stepFlags(s, people, DT, RULES);
    people[0].z = 30;
    stepFlags(s, people, DT, RULES);
    for (let z = 30; z >= -40; z -= 1) {
      people[0].z = z;
      stepFlags(s, people, DT, RULES);
    }
    expect(scores.teal).toBe(1);
    expect([s.flags, s.flags.pink, s.flags.teal, s.captures, s.stats, s.stats[0]]).toEqual(kept);
    kept.forEach((o, i) => expect([s.flags, s.flags.pink, s.flags.teal, s.captures, s.stats, s.stats[0]][i]).toBe(o));
  });
});

describe('Capture the Flag: carriers put somewhere else, places changing hands, landing spots', () => {
  it('a carrier whose feet jump further than jumpDrop in one step drops the flag where they last were', () => {
    const { s, people, events, emit, put, walk } = setup();
    put(0, 0, 0, -40);
    stepFlags(s, people, DT, RULES, emit);
    walk(0, 2, 0, -30);
    // Fell out of the map and put back at a spawn (or a stuck bot moved): no free ride home.
    put(0, 1, 0, 38);
    stepFlags(s, people, DT, RULES, emit);
    expect(s.flags.teal).toMatchObject({ status: 'dropped', carrier: -1, x: 2, z: -30, returnIn: RULES.returnTime });
    expect(s.captures.pink).toBe(0);
    expect(events.at(-1)).toEqual(['drop', 'teal', 0]);
  });

  it('a move just under jumpDrop in one step keeps the flag', () => {
    const { s, people, put } = setup();
    put(0, 0, 0, -40);
    stepFlags(s, people, DT, RULES);
    put(0, 0, 0, -40 + CTF.jumpDrop - 0.01);
    stepFlags(s, people, DT, RULES);
    expect(s.flags.teal.carrier).toBe(0);
    expect(CTF.jumpDrop).toBeGreaterThan(32 / 60); // the fastest real move in one 60 Hz step
  });

  it('a ride on an elevator or a map bounce pad never moves a carrier as far as jumpDrop in one step', () => {
    // Elevators: the fastest cabin at its peak (π/2 times its average), plus the biggest clock snap a guest's cabin can make in one step.
    expect(MOVERS.maxSpeed * (Math.PI / 2) * (PHYSICS.timeStep + MOVERS.clockSnap)).toBeLessThan(CTF.jumpDrop);
    // Bounce pads: the take-off speed of the highest launch, plus a sprint across.
    const takeOff = Math.sqrt(2 * -PHYSICS.gravity[1] * BOUNCE_PADS.maxLaunch);
    expect(Math.hypot(takeOff, MOVE.sprintSpeed) * PHYSICS.timeStep).toBeLessThan(CTF.jumpDrop);
    for (const map of MAPS) for (const m of map.movers ?? []) expect(m.speed, map.id).toBeLessThanOrEqual(MOVERS.maxSpeed);
  });

  it('the jump drop lands through the lander, and goes home (told) when there is nowhere to land', () => {
    const { s, people, events, emit, put } = setup();
    const ground: FlagLander = (x, _y, z, out) => {
      out[0] = Math.round(x);
      out[1] = 0;
      out[2] = Math.round(z);
      return true;
    };
    put(0, 0, 0, -40);
    stepFlags(s, people, DT, RULES);
    put(0, 0.4, 2.6, -39.2); // in the air
    stepFlags(s, people, DT, RULES);
    put(0, 30, 0, 0);
    stepFlags(s, people, DT, RULES, emit, ground);
    expect(s.flags.teal).toMatchObject({ status: 'dropped', x: 0, y: 0, z: -39 });
    // Nowhere to land: 'drop' then 'home', the flag on its pad.
    const nowhere: FlagLander = () => false;
    put(1, 0, 0, -39);
    stepFlags(s, people, DT, RULES);
    expect(s.flags.teal.carrier).toBe(1);
    events.length = 0;
    expect(dropFlag(s, 1, 0, -50, -39, -1, RULES, emit, nowhere)).toBe(true);
    expect(s.flags.teal).toMatchObject({ status: 'home', carrier: -1, x: 0, z: -40, returnIn: 0 });
    expect(events).toEqual([
      ['drop', 'teal', 1],
      ['home', 'teal', -1],
    ]);
  });

  it('a carrier gone from the list sends the flag home and says so', () => {
    const { s, people, events, emit, put } = setup();
    put(3, 0, 0, 40);
    stepFlags(s, people, DT, RULES);
    expect(s.flags.pink.carrier).toBe(3);
    stepFlags(s, people.slice(0, 3), DT, RULES, emit);
    expect(s.flags.pink).toMatchObject({ status: 'home', carrier: -1, z: 40 });
    expect(events).toEqual([['home', 'pink', -1]]);
  });

  it('whoever dropped a flag (a paint-bot taking over their place) cannot grab it again until out of reach', () => {
    const { s, people, events, emit, put, walk } = setup();
    put(0, 0, 0, -40);
    stepFlags(s, people, DT, RULES);
    walk(0, 0, 0, -30);
    // The place changes hands: the flag drops at its feet, and the bot standing there does not just pick it up.
    dropFlag(s, 0, 0, 0, -30, -1, RULES, emit);
    for (let k = 0; k < 30; k++) stepFlags(s, people, DT, RULES, emit);
    expect(s.flags.teal.status).toBe('dropped');
    expect(s.stats[0].grabs).toBe(1);
    // It walks out of reach and back: now it may.
    walk(0, 0, 0, -27, RULES, emit);
    expect(s.flags.teal.status).toBe('dropped');
    walk(0, 0, 0, -30, RULES, emit);
    expect(s.flags.teal).toMatchObject({ status: 'carried', carrier: 0 });
    expect(events.filter((e) => e[0] === 'grab')).toEqual([['grab', 'teal', 0]]);
  });

  it('someone else may grab a flag another dropped at once', () => {
    const { s, people, put } = setup();
    put(0, 0, 0, -40);
    stepFlags(s, people, DT, RULES);
    dropFlag(s, 0, 0, 0, -40, -1, RULES);
    put(1, 0.5, 0, -40);
    stepFlags(s, people, DT, RULES);
    expect(s.flags.teal.carrier).toBe(1);
  });
});

describe('Capture the Flag in the match (the runtime glue, pure)', () => {
  const MR: MatchRules = { scoreToWin: CTF.capturesToWin, duration: CTF.duration, feedSize: 8, paintOutsScore: false };
  const roster = [
    { index: 0, name: 'Ana', team: 'pink' as const, isPlayer: true, hitsToOut: 3, level: 'rookie' as const },
    { index: 1, name: 'Pip', team: 'pink' as const, isPlayer: false, hitsToOut: 3, level: 'rookie' as const },
    { index: 2, name: 'Bo', team: 'teal' as const, isPlayer: false, hitsToOut: 3, level: 'rookie' as const },
    { index: 3, name: 'Cy', team: 'teal' as const, isPlayer: false, hitsToOut: 3, level: 'rookie' as const },
  ];
  /** Flags counting into the match's scores, events going through flagEventToMatch like MatchRuntime.onFlag. */
  function glued() {
    const m = createMatch(4, MR);
    const t = setup();
    const s = createFlags(HOMES, 4, m.scores);
    let won = false;
    const emit = (k: FlagEventKind, team: TeamId, by: number) => {
      t.events.push([k, team, by]);
      if (flagEventToMatch(m, k, team, by, MR)) won = true;
    };
    const step = () => stepFlags(s, t.people, DT, RULES, emit);
    return { ...t, m, s, emit, step, won: () => won };
  }

  it('the score lives once: captures are the match scores, and a paint-out never scores', () => {
    const { m, s, put, step } = glued();
    expect(s.captures).toBe(m.scores);
    put(2, 0, 0, 40);
    step();
    for (let z = 40; z >= -40; z--) {
      put(2, 0, 0, z);
      step();
    }
    expect(m.scores).toEqual({ pink: 0, teal: 1 });
    expect(recordPaintOut(m, 0, 2, roster, MR)).toBe(false);
    expect(m.scores).toEqual({ pink: 0, teal: 1 });
    expect(m.feed.map((f) => f.kind ?? 'out')).toEqual(['grab', 'capture', 'out']);
  });

  it('a carrier painted out drops the flag where they were (landed), credited as a carrier stop, with no feed line', () => {
    const { m, s, put, step, emit, events } = glued();
    put(2, 0, 0, 40);
    step();
    const land: FlagLander = (x, _y, z, out) => ((out[0] = x), (out[1] = 0), (out[2] = z), true);
    expect(dropFlag(s, 2, 0, 1.2, 40, 0, RULES, emit, land)).toBe(true);
    expect(s.flags.pink).toMatchObject({ status: 'dropped', y: 0 });
    expect(s.stats[0].carrierStops).toBe(1);
    expect(events.at(-1)).toEqual(['drop', 'pink', 2]);
    expect(m.feed.map((f) => f.kind)).toEqual(['grab']);
  });

  it('a drop with nowhere to land goes home with a feed line', () => {
    const { m, s, put, step, emit } = glued();
    put(2, 0, 0, 40);
    step();
    dropFlag(s, 2, 0, 0, 40, -1, RULES, emit, () => false);
    expect(s.flags.pink.status).toBe('home');
    expect(m.feed.map((f) => [f.kind, f.flag, f.by])).toEqual([
      ['grab', 'pink', 2],
      ['home', 'pink', -1],
    ]);
  });

  it('the winning capture finishes the match, and nothing moves after it', () => {
    const { m, s, put, step, won } = glued();
    for (let k = 0; k < CTF.capturesToWin; k++) {
      put(2, 0, 0, 40);
      step();
      for (let z = 40; z >= -40; z--) {
        put(2, 0, 0, z);
        step();
      }
    }
    expect(won()).toBe(true);
    expect(m).toMatchObject({ over: true, winner: 'teal', endReason: 'score', scores: { pink: 0, teal: 3 } });
    expect(flagWinner(s, RULES)).toBe('teal');
    put(0, 0, 0, -40);
    expect(step()).toBe(false);
    expect(s.flags.teal.status).toBe('home');
    expect(tickMatch(m, 1)).toBe(false);
  });
});

describe('Capture the Flag awards', () => {
  it('Flag Hero goes to most captures, ties to more grabs; Best Defender to returns plus carrier stops', () => {
    const m = createMatch(4, { scoreToWin: 3, duration: 300, feedSize: 5 });
    const { s } = setup();
    s.stats[1] = { grabs: 3, captures: 1, returns: 0, carrierStops: 0 };
    s.stats[2] = { grabs: 1, captures: 1, returns: 0, carrierStops: 0 };
    s.stats[3] = { grabs: 0, captures: 0, returns: 1, carrierStops: 2 };
    s.stats[0] = { grabs: 0, captures: 0, returns: 2, carrierStops: 0 };
    recordSplat(m, 0);
    const [hero, defender, spread] = flagAwards(m, s);
    expect(hero).toMatchObject({ title: 'Flag Hero', winner: 1, value: 1, detail: 'capture' });
    expect(defender).toMatchObject({ title: 'Best Defender', winner: 3, value: 3, detail: 'flag saves' });
    expect(spread).toMatchObject({ title: 'Most Paint Spread', winner: 0 });
  });

  it('with no captures the hero is whoever grabbed most; with nothing at all nobody wins', () => {
    const m = createMatch(4, { scoreToWin: 3, duration: 300, feedSize: 5 });
    const { s } = setup();
    expect(flagAwards(m, s).map((a) => a.winner)).toEqual([-1, -1, -1]);
    s.stats[2].grabs = 2;
    expect(flagAwards(m, s)[0]).toMatchObject({ winner: 2, value: 2, detail: 'grabs' });
  });

  it('a full tie goes to the lower index (the player)', () => {
    const m = createMatch(4, { scoreToWin: 3, duration: 300, feedSize: 5 });
    const { s } = setup();
    s.stats[0].captures = s.stats[3].captures = 1;
    expect(flagAwards(m, s)[0].winner).toBe(0);
  });

  it('uses friendly words only', () => {
    const m = createMatch(4, { scoreToWin: 3, duration: 300, feedSize: 5 });
    const { s } = setup();
    const text = flagAwards(m, s).map((a) => `${a.title} ${a.detail}`).join(' ').toLowerCase();
    expect(text).not.toMatch(/kill|die|dead|damage|steal/);
  });
});
