import { describe, expect, it } from 'vitest';
import { CTF } from '../../config/constants';
import { createFlags, carriedBy, dropFlag, flagAwards, stepFlags, withinReach, type FlagEventKind, type FlagPerson, type FlagRules } from './flagState';
import { createMatch, recordSplat } from './matchState';
import type { TeamId } from './teams';

const RULES: FlagRules = { grabRadius: CTF.grabRadius, captureRadius: CTF.captureRadius, reachHeight: CTF.reachHeight, returnTime: CTF.returnTime, capturesToWin: CTF.capturesToWin };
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
  return { s, people, events, emit, put };
}

describe('Capture the Flag rules', () => {
  it('starts with both flags at home, no captures', () => {
    const { s } = setup();
    expect(s.flags.pink).toMatchObject({ status: 'home', carrier: -1, x: 0, z: 40 });
    expect(s.flags.teal).toMatchObject({ status: 'home', z: -40 });
    expect(s.captures).toEqual({ pink: 0, teal: 0 });
    expect(s.winner).toBeNull();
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
    const { s, people, put } = setup();
    put(0, 0, 0, -40);
    stepFlags(s, people, DT, RULES);
    put(0, 3, 1, -20);
    stepFlags(s, people, DT, RULES);
    expect(s.flags.teal).toMatchObject({ x: 3, y: 1, z: -20 });
  });

  it('carrying it to your own pad while your flag is home captures it', () => {
    const { s, people, events, emit, put } = setup();
    put(0, 0, 0, -40);
    stepFlags(s, people, DT, RULES, emit);
    put(0, 1.5, 0, 39);
    expect(stepFlags(s, people, DT, RULES, emit)).toBe(false);
    expect(s.captures.pink).toBe(1);
    expect(s.flags.teal).toMatchObject({ status: 'home', carrier: -1, x: 0, z: -40 });
    expect(s.stats[0].captures).toBe(1);
    expect(events.at(-1)).toEqual(['capture', 'teal', 0]);
  });

  it('no capture while your own flag is away; it counts once it is back', () => {
    const { s, people, put } = setup();
    put(0, 0, 0, -40); // pink grabs teal's flag
    put(2, 0, 0, 40); // teal grabs pink's flag
    stepFlags(s, people, DT, RULES);
    expect(s.flags.pink.carrier).toBe(2);
    put(0, 0, 0, 40);
    stepFlags(s, people, DT, RULES);
    expect(s.captures.pink).toBe(0);
    expect(s.flags.teal.carrier).toBe(0);
    // Teal's carrier is painted out and drops pink's flag; pink touches it (returned), then the capture counts.
    put(2, 5, 0, 10);
    stepFlags(s, people, DT, RULES);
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
    const { s, people, put } = setup();
    for (let k = 0; k < RULES.capturesToWin; k++) {
      put(2, 0, 0, 40);
      stepFlags(s, people, DT, RULES);
      put(2, 0, 0, -40);
      const won = stepFlags(s, people, DT, RULES);
      expect(won).toBe(k === RULES.capturesToWin - 1);
    }
    expect(s.winner).toBe('teal');
    expect(s.captures).toEqual({ pink: 0, teal: 3 });
    put(0, 0, 0, -40);
    stepFlags(s, people, DT, RULES);
    expect(s.flags.teal.status).toBe('home');
  });

  it('allocates nothing visible per step: the same state objects are kept', () => {
    const { s, people, put } = setup();
    const pinkFlag = s.flags.pink;
    put(2, 0, 0, 40);
    for (let k = 0; k < 100; k++) stepFlags(s, people, DT, RULES);
    expect(s.flags.pink).toBe(pinkFlag);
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
