import { describe, expect, it } from 'vitest';
import { MOVE, NET, PHYSICS, SKILL_TUNING } from '../../config/constants';
import { freshSample, InterpBuffer } from '../../net/interpolation';
import { padLaunchSpeed } from '../world/bouncePadRules';
import { MAPS } from '../world/maps';
import { CHARACTERS } from '../characters/characters';
import { jumpSpeed } from '../player/movementMath';
import { excuseBounce, freshBounce, stepBounce } from './bounceWatch';

const G = -PHYSICS.gravity[1];
/** Boings heard of somebody thrown up at `up` m/s after arriving at `arrive` m/s, through the real pose buffer. */
function heard(rate: number, fps: number, phase: number, arrive: number, up: number, bounces = 1, excuse = 0): number {
  const buffer = new InterpBuffer(NET.bufferSize * 8, { maxExtrapolate: NET.maxExtrapolate, maxGap: NET.maxGap });
  const flight = (2 * up) / G;
  const first = 1 + phase / rate;
  const vyAt = (t: number) => {
    if (t < first) return arrive ? Math.min(0, arrive + (first - t) * G) : 0;
    const n = Math.min(bounces - 1, Math.floor((t - first) / flight));
    const since = t - first - n * flight;
    return since < flight ? up - G * since : 0;
  };
  const end = first + bounces * flight + 0.5;
  for (let k = 0; k / rate < end; k++) buffer.push({ ...freshSample(), t: k / rate, vy: vyAt(k / rate) });
  const s = freshSample();
  const w = freshBounce();
  let n = 0;
  let excused = false;
  for (let t = 0.3; t < end; t += 1 / fps) {
    if (excuse && !excused && t >= first - 0.05) {
      excuseBounce(w, excuse);
      excused = true;
    }
    buffer.sample(t, s);
    if (stepBounce(w, s.vy, 1 / fps)) n++;
  }
  return n;
}
const cases = (fn: (rate: number, fps: number, phase: number) => void) => {
  for (const rate of [NET.online.poseRate, NET.poseRate]) for (const fps of [5, 10, 30, 60, 120]) for (let p = 0; p < 1; p += 0.05) fn(rate, fps, p);
};
const launches = [...MAPS.flatMap((m) => (m.bouncePads ?? []).map((p) => padLaunchSpeed(p.launch))), SKILL_TUNING.padLaunch];

describe("others' bounces, heard through network poses", () => {
  it('uses the rates the game does', () => expect([NET.online.poseRate, NET.poseRate]).toEqual([20, 30]));
  it('goes boing exactly once, walking on or dropping on, whatever the timing', () => {
    for (const up of launches)
      for (const arrive of [0, -5, -12, -up]) cases((rate, fps, p) => expect(heard(rate, fps, p, arrive, up), `${rate}/s ${fps} fps phase ${p.toFixed(2)} from ${arrive} at ${up.toFixed(1)}`).toBe(1));
  });
  it('goes boing for every bounce of a row', () => {
    for (const up of launches) cases((rate, fps, p) => expect(heard(rate, fps, p, 0, up, 4)).toBe(4));
  });
  it('is silent for the highest jump anyone has, and for a Super Jump', () => {
    const jump = Math.max(...CHARACTERS.map((c) => jumpSpeed(c.jumpHeight, PHYSICS.gravity[1])), jumpSpeed(MOVE.jumpHeight, PHYSICS.gravity[1]));
    cases((rate, fps, p) => {
      expect(heard(rate, fps, p, 0, jump, 3)).toBe(0);
      expect(heard(rate, fps, p, 0, SKILL_TUNING.superJumpSpeed, 1, 1)).toBe(0);
    });
  });
});
