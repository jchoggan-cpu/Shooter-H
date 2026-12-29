import { SOUND } from '../../config/constants';
import type { SkillId } from '../characters/characters';
import type { GearFx } from '../gear/gearRuntime';
import type { GameMap, SwingerKind } from '../world/mapTypes';
import type { CastMember } from './cast';
import type { SoundId } from './catalog';
import { sounds, type PlayOptions } from './engine';
import { hitSurfaceAt } from './ground';
import type { HideNoiseSound } from './hideSoundDefs';
import { SWINGER_SOUNDS } from './playgroundSounds';
import { splatSoundFor, type SurfaceKind } from './surfaceKinds';

/**
 * The game's sounds by what happened. `at` is where (null: the player's own, right here, in both ears); the engine works
 * out how that reaches the listener. All of these do nothing before the first tap or with the sound off.
 */
export type Spot = { x: number; y: number; z: number } | null;

const o: PlayOptions = {};
/** Fills the one options object (nothing is made per sound). */
function spot(at: Spot, gain = 1, rate = 1, delay = 0): PlayOptions {
  o.x = at?.x;
  o.y = at?.y;
  o.z = at?.z;
  o.gain = gain;
  o.rate = rate;
  o.delay = delay;
  return o;
}

export const unlockPaintAudio = (touch = false): void => sounds.unlock(touch ? SOUND.touchVoices : SOUND.voices);

// -- Blasters ----------------------------------------------------------------------------------------------------

/** The Paint Popper. `pitch`: a bigger holder's is a little deeper (`shotPitch`). */
export function playFire(at: Spot, pitch = 1): void {
  sounds.play(at ? 'shot.starter.far' : 'shot.starter', spot(at, 1, pitch));
}

/** A shot of a pickup blaster; `power` is the Long Drip's charge, `owner` tells one hose from another. */
export function playGearShot(gear: string, at: Spot, power = 1, owner = 0): void {
  switch (gear) {
    case 'bloopPump':
      return sounds.play(at ? 'shot.pump.far' : 'shot.pump', spot(at));
    case 'rapidSplatter':
      return sounds.play('shot.buzz', spot(at));
    case 'hoseSprayer':
      if (sounds.sustain(`hose${owner}`, 'loop.hose', spot(at))) sounds.play('shot.hoseStart', spot(at));
      return;
    case 'longDrip': {
      // A tap coughs, a full charge booms; in between it grows.
      if (power >= 0.95) return sounds.play('shot.dripFull', spot(at));
      return sounds.play('shot.drip', spot(at, 0.8 + power * 0.6, 1.12 - power * 0.25));
    }
    default:
      playFire(at);
  }
}
/** The Buzz Blaster's barrels turning (`spin` 0..1), and pressure building in the Long Drip (`charge` 0..1): each step. */
export const playSpin = (spin: number): void => void sounds.sustain('spin', 'loop.spin', spot(null, 0.35 + 0.65 * spin, 0.45 + 0.65 * spin));
export const playCharge = (charge: number): void => void sounds.sustain('charge', 'loop.charge', spot(null, 0.35 + 0.65 * charge, 0.65 + 0.85 * charge));

/** A blaster coming up into the hands: hoppers, bolts, pumps and valves, each its own. */
export function playSwitch(gear: string, at: Spot = null): void {
  const id = `switch.${gear}`;
  if (id === 'switch.splatShot' || id === 'switch.bloopPump' || id === 'switch.rapidSplatter' || id === 'switch.hoseSprayer' || id === 'switch.longDrip') sounds.play(id, spot(at));
}
/** The Paint Popper's refill: paintballs pouring in, and the bolt going home. */
export const playRefillStart = (): void => sounds.play('reload.start', spot(null));
export const playRefill = (): void => sounds.play('reload.done', spot(null));
export const playSputter = (): void => sounds.play('shot.sputter', spot(null));

// -- Paint landing -----------------------------------------------------------------------------------------------

/** At most this many paint hits in a moment: a pump's eight pellets are one wet smack, not eight. */
const WINDOW = 0.045;
const PER_WINDOW = 3;
let windowAt = -1;
let inWindow = 0;
function roomForSplat(): boolean {
  const t = performance.now() / 1000;
  if (t - windowAt > WINDOW) {
    windowAt = t;
    inWindow = 0;
  }
  return ++inWindow <= PER_WINDOW;
}

/** Paint on the map: what it hit is worked out from the map's own data. `size`: 1 a paintball, less for droplets. */
export function playSplat(at: { x: number; y: number; z: number }, map: GameMap | null, size = 1): void {
  if (!roomForSplat()) return;
  const s = map ? hitSurfaceAt(map, at.x, at.y, at.z) : null;
  sounds.play(s ? splatSoundFor(s.kind, s.glass) : 'splat.soft', spot(at, 0.45 + 0.55 * Math.min(1.4, size), 1.12 - 0.12 * Math.min(2, size)));
}
/** Paint on somebody (`at` null: on you), or bouncing off their shield. */
export function playPersonSplat(at: Spot, index = -1): void {
  splatAt.set(index, performance.now() / 1000);
  sounds.play(at ? 'splat.person' : 'splat.me', spot(at));
}
/** When each person was last heard being splatted (performance time, s). */
const splatAt = new Map<number, number>();
/** `index`: on a guest, whose shield; its own paint may already have splatted them before the host said "shielded". */
export function playDeflect(at: Spot, index = -1): void {
  if (index >= 0 && performance.now() / 1000 - (splatAt.get(index) ?? -Infinity) < SOUND.sameHit) return;
  sounds.play('splat.deflect', spot(at));
}
/** The paint balloon going off, and a practice balloon popping. */
export const playBalloonBurst = (at: Spot): void => sounds.play('balloon.burst', spot(at));
export const playBalloonPop = (at: Spot): void => sounds.play('balloon.small', spot(at));

const GEAR_FX: Partial<Record<GearFx, SoundId>> = {
  pickup: 'gear.pickup',
  drop: 'gear.drop',
  appear: 'gear.appear',
  mineArmed: 'mine.armed',
  mineTriggered: 'mine.trigger',
  minePop: 'mine.pop',
  mineFizzle: 'mine.fizzle',
  shieldOpen: 'shield.open',
  shieldHit: 'shield.hit',
  shieldPop: 'shield.pop',
  splash: 'balloon.burst',
  lucky: 'shot.lucky',
  throw: 'balloon.throw',
  minePlace: 'mine.place',
  empty: 'shot.dry',
};
/** Gear moments: pickups, throws, splashes, mines and shields. */
export function playGearFx(kind: GearFx, at: Spot, owner = 0): void {
  if (kind === 'pump') return playGearShot('bloopPump', at, 1, owner);
  const id = GEAR_FX[kind];
  if (id) sounds.play(id, spot(at));
}

// -- People ------------------------------------------------------------------------------------------------------

/** Each person's latest reaction (performance time, s), so rapid fire gets one "oof", not ten. */
const spokeAt = new Map<number, number>();
/**
 * Someone reacts to paint: a short noise, or when painted out a longer one (always heard). `index` is their place in the
 * round, so each has their own pause between noises.
 */
export function playReaction(index: number, who: Pick<CastMember, 'speaker' | 'pitch'>, kind: 'hit' | 'out', at: Spot): void {
  const t = performance.now() / 1000;
  if (kind === 'hit' && t - (spokeAt.get(index) ?? -Infinity) < SOUND.hitVoiceGap) return;
  spokeAt.set(index, t);
  // A beat after the splat, as people do.
  sounds.play(`voice.${who.speaker}.${kind}`, spot(at, 1, who.pitch, 0.035));
}

/** A special move going off, and ending (the ones that end with something to hear). */
export const playSkill = (skill: SkillId, at: Spot): void => sounds.play(`skill.${skill}`, spot(at));
export function playSkillEnd(skill: SkillId, at: Spot): void {
  if (skill === 'pounce' || skill === 'bubbleShield' || skill === 'overclock') sounds.play(`skillEnd.${skill}`, spot(at));
}
/** Boing: off the map's trampolines (`launch`: how high it throws, m), or a small one off Bloop's own pad. */
export const playBoing = (at: Spot, launch = 5): void => sounds.play('pad.boing', spot(at, 1, 1.18 - 0.03 * launch));
export const playSmallBoing = (at: Spot): void => sounds.play('pad.small', spot(at));

/** One footstep: on what, how hard (0..1), running or not, by someone `size` big (1: a grown-up); robots' knees whirr. */
export function playStep(kind: SurfaceKind, hard: boolean, force: number, size: number, robot: boolean, at: Spot): void {
  const heavy = 0.55 + 0.45 * size * size;
  sounds.play(`step.${kind}.${hard ? 'hard' : 'soft'}`, spot(at, (0.35 + 0.75 * force) * heavy, 1.25 - 0.25 * size));
  if (robot && force > 0.3) sounds.play('step.servo', spot(at, force));
}
export const playLanding = (kind: SurfaceKind, force: number, size: number, at: Spot): void => sounds.play(`land.${kind}`, spot(at, (0.4 + 0.75 * force) * (0.6 + 0.4 * size * size), 1.2 - 0.2 * size - 0.08 * force));
export const playJump = (size: number, at: Spot): void => sounds.play('step.jump', spot(at, 1, 1.25 - 0.25 * size));

/** Capture the Flag's big moments (heard by everyone, wherever they happen). */
export function playFlag(kind: 'grab' | 'capture' | 'return' | 'home' | 'drop'): void {
  sounds.play(kind === 'home' ? 'flag.return' : `flag.${kind}`, spot(null));
}

/** Hide-and-Seek's sounds (match/hideSounds.ts says when). */
export const playHideSound = (id: HideNoiseSound | 'hide.found' | 'hide.seek', at: Spot, rate = 1): void => sounds.play(id, spot(at, 1, rate));

// -- The playground ----------------------------------------------------------------------------------------------

/** When each playground thing was last heard (performance time, s), so rapid paint on a swing is one creak. */
const creakedAt = new Map<number, number>();
/** Something on the playground (`index`: which) set moving by paint or by somebody, `strength` 0..1. */
export function playSwinger(index: number, kind: SwingerKind, at: Spot, strength: number): void {
  const t = performance.now() / 1000;
  if (t - (creakedAt.get(index) ?? -Infinity) < SOUND.swingerGap) return;
  creakedAt.set(index, t);
  sounds.play(SWINGER_SOUNDS[kind], spot(at, 0.4 + 0.6 * Math.min(1, strength)));
}
/** A ball pit's secret trapdoor swinging open (`at` null: under this device's own player). */
export const playTrapdoor = (at: Spot): void => sounds.play('play.trapdoor', spot(at));
