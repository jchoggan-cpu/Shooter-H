import { afterEach, describe, expect, it, vi } from 'vitest';
import { MOVE, SOUND } from '../../config/constants';
import { MAPS } from '../world/maps';
import { hasCollider } from '../world/mapTypes';
import { TEXTURE_SETS } from '../world/assetRegistry.generated';
import { solidUnder, surfaceHeightAt } from '../world/surface';
import { castMember, shotPitch } from './cast';
import { SoundEngine } from './engine';
import { freshFeet, stepFeet } from './feet';
import { addGroundZone, groundKindAt, hitSurfaceAt, kindOfSolid } from './ground';
import { falloff, isSoundLevel, levelGain, loadSoundLevel, pickSlot, pickTake, placeSound, type Placed, type Playing } from './mixing';
import { splatSoundFor, SURFACE_KINDS, surfaceKindOf, unknownTexture } from './surfaceKinds';

const mapOf = (id: string) => MAPS.find((m) => m.id === id)!;

describe('what is underfoot', () => {
  it('knows every photo texture, so no surface falls back by accident', () => {
    expect(Object.keys(TEXTURE_SETS).filter(unknownTexture)).toEqual([]);
  });
  it('gives every solid on every map a kind, and the telling ones the right one', () => {
    for (const map of MAPS) for (const s of map.solids) if (hasCollider(s)) expect(SURFACE_KINDS, `${map.id} ${s.id}`).toContain(kindOfSolid(map, s));
    const kind = (map: string, material: string) => surfaceKindOf(material, mapOf(map).materials[material], mapOf(map).theme.cover);
    expect(kind('park', 'lawn')).toBe('grass');
    expect(kind('park', 'sand')).toBe('sand'); // its relief is a snowfield's
    expect(kind('park', 'rubberPurple')).toBe('rubber'); // and this one's an asphalt's
    expect(kind('park', 'deck')).toBe('wood');
    expect(kind('park', 'pavFloor')).toBe('concrete');
    expect(kind('village', 'grass')).toBe('snow');
    expect(kind('village', 'gravel')).toBe('snow'); // under the theme's snow
    expect(kind('village', 'dirt')).toBe('dirt');
    expect(kind('village', 'floor')).toBe('wood'); // indoors, no snow
    expect(kind('village', 'stoneFloor')).toBe('concrete');
    expect(kind('mall', 'floorTile')).toBe('tile');
    expect(kind('mall', 'escStep')).toBe('metal');
    expect(kind('station', 'deckA')).toBe('metal');
    expect(kind('downtown', 'asphalt')).toBe('concrete');
    expect(kind('downtown', 'rubble')).toBe('dirt');
  });
  it('finds the ground at every spawn from the map data alone', () => {
    for (const map of MAPS)
      for (const sp of map.spawnPoints) {
        const [x, y, z] = sp.position;
        expect(groundKindAt(map, x, y, z), `${map.id} ${sp.id}`).not.toBeNull();
      }
    expect(groundKindAt(mapOf('park'), 0, 60, 0)).toBeNull(); // mid-air
  });
  it('a bounce pad is rubber, and a zone (a ball pit) wins over the floor it stands on until it goes', () => {
    const park = mapOf('park');
    const [x, y, z] = park.bouncePads![0].position;
    expect(groundKindAt(park, x, y, z)).toBe('rubber');
    const pit = park.ballPits![0];
    expect(groundKindAt(park, pit.rect[0] + 0.5, pit.floor, pit.rect[1] + 0.5)).toBe('balls');
    const away = addGroundZone(park, () => 'balls');
    expect(groundKindAt(park, x, y, z)).toBe('balls');
    away();
    expect(groundKindAt(park, x, y, z)).toBe('rubber');
  });
  it('says what paint hit from where it landed', () => {
    const map = mapOf('village');
    const [x, , z] = map.spawnPoints[0].position;
    const y = surfaceHeightAt(map, x, z)!;
    expect(solidUnder(map, x, y, z)).not.toBeNull();
    expect(hitSurfaceAt(map, x, y, z)).not.toBeNull();
    expect(hitSurfaceAt(map, x, 80, z)).toBeNull();
    for (const k of SURFACE_KINDS) expect(splatSoundFor(k)).toMatch(/^splat\./);
    expect(splatSoundFor('tile', true)).toBe('splat.glass');
  });
});

describe('feet', () => {
  /** Walks along x for `seconds` at `speed`, returning the events. */
  const walk = (speed: number, seconds: number, crouched = false, size = 1) => {
    const f = freshFeet();
    const seen: { event: string; hard: boolean; force: number }[] = [];
    for (let i = 0; i < seconds * 60; i++) {
      const r = stepFeet(f, (i * speed) / 60, 0, 0, true, crouched, false, size, 1 / 60);
      if (r.event !== 'none') seen.push({ ...r });
    }
    return seen;
  };
  it('steps faster and harder the faster you go; sneaking is soft', () => {
    const jog = walk(MOVE.walkSpeed, 4);
    const sprint = walk(MOVE.sprintSpeed, 4);
    const sneak = walk(MOVE.crouchSpeed, 4, true);
    // People run at about 3 to 4 steps a second.
    expect(jog.length / 4).toBeGreaterThan(2.4);
    expect(jog.length / 4).toBeLessThan(3.6);
    expect(sprint.length).toBeGreaterThan(jog.length);
    expect(sprint.length / 4).toBeLessThan(4.5);
    expect(sprint.at(-1)!.force).toBeGreaterThan(jog.at(-1)!.force);
    expect(sneak.every((e) => !e.hard && e.force < 0.3)).toBe(true);
    expect(walk(MOVE.walkSpeed, 4, false, 0.7).length).toBeGreaterThan(jog.length);
  });
  it('makes no sound standing still, sliding, paused, or when put somewhere else', () => {
    expect(walk(0, 3)).toEqual([]);
    const f = freshFeet();
    for (let i = 0; i < 60; i++) expect(stepFeet(f, i * 0.2, 0, 0, true, true, true, 1, 1 / 60).event).toBe('none');
    for (let i = 0; i < 60; i++) expect(stepFeet(f, i, 0, 0, true, false, false, 1, 0).event).toBe('none');
    expect(stepFeet(f, 500, 0, -30, true, false, false, 1, 1 / 60).event).toBe('none');
  });
  it('pushes off for a jump and lands harder from higher', () => {
    const drop = (vy: number) => {
      const f = freshFeet();
      stepFeet(f, 0, 0, 0, true, false, false, 1, 1 / 60);
      expect(stepFeet(f, 0, 0, 6, false, false, false, 1, 1 / 60).event).toBe('jump');
      stepFeet(f, 0, 0, vy, false, false, false, 1, 1 / 60);
      const r = stepFeet(f, 0, 0, 0, true, false, false, 1, 1 / 60);
      return { ...r };
    };
    expect(drop(-6).event).toBe('land');
    expect(drop(-12).force).toBeGreaterThan(drop(-6).force);
    expect(drop(-1).event).toBe('none'); // a kerb
  });
});

describe('mixing', () => {
  const out: Placed = { gain: 0, pan: 0, lowpass: 0 };
  const me = { x: 0, y: 0, z: 0, yaw: 0 };
  const def = { near: 3, far: 60, gain: 1 };
  it('fades with distance to nothing at the far end', () => {
    expect(falloff(2, 3, 60)).toBe(1);
    let last = 1;
    for (let d = 4; d <= 60; d += 4) {
      const g = falloff(d, 3, 60);
      expect(g).toBeLessThan(last);
      last = g;
    }
    expect(falloff(60, 3, 60)).toBe(0);
  });
  it('pans to the side it is on, whichever way you face', () => {
    expect(placeSound(out, me, 10, 0, 0, def).pan).toBeGreaterThan(0.6); // yaw 0 looks down -z: +x is right
    expect(placeSound(out, me, -10, 0, 0, def).pan).toBeLessThan(-0.6);
    expect(Math.abs(placeSound(out, me, 0, 0, -10, def).pan)).toBeLessThan(0.01);
    expect(placeSound(out, { ...me, yaw: Math.PI }, 10, 0, 0, def).pan).toBeLessThan(-0.6);
    expect(placeSound(out, { ...me, yaw: Math.PI / 2 }, 0, 0, -10, def).pan).toBeGreaterThan(0.6); // looking down -x
  });
  it('gets duller further away, and a little from behind', () => {
    expect(placeSound(out, me, 0, 0, -3, def).lowpass).toBe(Infinity);
    const near = placeSound(out, me, 0, 0, -15, def).lowpass;
    expect(placeSound(out, me, 0, 0, 15, def).lowpass).toBeLessThan(near);
    expect(placeSound(out, me, 0, 0, -45, def).lowpass).toBeLessThan(near);
  });
  it('when full, a new sound takes the least important slot or gives way', () => {
    const slot = (priority: number, gain: number, started = 0, active = true): Playing => ({ active, priority, gain, started });
    expect(pickSlot([slot(2, 1), slot(0, 1, 0, false)], 0, 0.1, 0)).toBe(1);
    expect(pickSlot([slot(4, 1), slot(0, 0.5), slot(2, 1)], 2, 0.5, 0)).toBe(1);
    expect(pickSlot([slot(4, 1), slot(3, 0.5)], 0, 1, 0)).toBe(-1);
    // The same importance: the one that has nearly died away goes.
    expect(pickSlot([slot(2, 0.9, 9.9), slot(2, 0.9, 8)], 2, 0.6, 10)).toBe(1);
  });
  it('never plays the same take twice running', () => {
    for (const n of [2, 3, 6]) for (let last = 0; last < n; last++) for (let r = 0; r < 1; r += 0.09) {
      const k = pickTake(n, last, r);
      expect(k).not.toBe(last);
      expect(k).toBeGreaterThanOrEqual(0);
      expect(k).toBeLessThan(n);
    }
    expect(pickTake(1, 0, 0.5)).toBe(0);
  });
});

describe('the sound choice', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('is Full until chosen, remembered, and Off is silent', () => {
    expect(loadSoundLevel()).toBe('full');
    vi.stubGlobal('localStorage', { getItem: () => 'low' });
    expect(loadSoundLevel()).toBe('low');
    vi.stubGlobal('localStorage', { getItem: () => 'loud' });
    expect(loadSoundLevel()).toBe('full');
    expect(isSoundLevel('off')).toBe(true);
    expect([levelGain('off'), levelGain('low'), levelGain('full')]).toEqual([0, SOUND.lowVolume, SOUND.volume]);
  });
  it('the engine does nothing, and breaks nothing, before the first tap', () => {
    const e = new SoundEngine();
    e.play('shot.starter');
    e.sustain('a', 'loop.hose', { x: 1, y: 0, z: 0 });
    e.tick();
    e.setLevel('low');
    expect(e.log[0]).toMatchObject({ id: 'shot.starter', state: 'locked', own: true });
    expect(e.ready).toBe(false);
  });
});

describe('who sounds like what', () => {
  it('people have their character\'s voice, bots their own pitch from their name', () => {
    expect(castMember({ name: 'Ana', isPlayer: true, character: 'glub' })).toMatchObject({ speaker: 'glub', pitch: 1 });
    const a = castMember({ name: 'Wobbles', isPlayer: false });
    expect(a).toEqual(castMember({ name: 'Wobbles', isPlayer: false }));
    expect(a.speaker).toBe('bot');
    expect(a.pitch).toBeGreaterThan(0.85);
    expect(a.pitch).toBeLessThan(1.25);
    expect(shotPitch(castMember({ name: '', isPlayer: true, character: 'bigBonk' }).size)).toBeLessThan(shotPitch(castMember({ name: '', isPlayer: true, character: 'pip' }).size));
  });
});
