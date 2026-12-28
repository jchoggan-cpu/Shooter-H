import { describe, expect, it } from 'vitest';
import { SKILL_TUNING } from '../../config/constants';
import { SKILLS } from './characters';
import {
  cooldownFraction,
  fireRateBoost,
  freshSkill,
  hoverGravityScale,
  onPad,
  pounceVelocity,
  skillReady,
  slideSpeed,
  stompKnock,
  tickSkill,
  useSkill,
} from './skills';

describe('skill cooldowns', () => {
  it('fires when ready, then waits for its cooldown', () => {
    const s = freshSkill();
    const def = SKILLS.pounce;
    expect(useSkill(s, def)).toBe(true);
    expect(s.active).toBe(def.duration);
    expect(useSkill(s, def)).toBe(false);
    expect(cooldownFraction(s, def)).toBe(1);
    let ended = false;
    for (let t = 0; t < def.cooldown - 0.05; t += 0.05) ended = tickSkill(s, 0.05) || ended;
    expect(ended).toBe(true);
    expect(skillReady(s)).toBe(false);
    tickSkill(s, 0.1);
    expect(skillReady(s)).toBe(true);
    expect(useSkill(s, def)).toBe(true);
    expect(s.uses).toBe(2);
  });

  it('does not tick while paused (dt 0)', () => {
    const s = freshSkill();
    useSkill(s, SKILLS.overclock);
    tickSkill(s, 0);
    expect(s.cooldown).toBe(SKILLS.overclock.cooldown);
    expect(s.active).toBe(SKILLS.overclock.duration);
  });

  it('every skill has a positive cooldown longer than its effect', () => {
    for (const def of Object.values(SKILLS)) expect(def.cooldown).toBeGreaterThan(def.duration);
  });
});

describe('skill effects', () => {
  it('pounce leaps along the facing', () => {
    const v = pounceVelocity(0);
    expect(v.z).toBeCloseTo(-SKILL_TUNING.pounceForward);
    expect(v.x).toBeCloseTo(0);
    expect(v.y).toBe(SKILL_TUNING.pounceUp);
    const side = pounceVelocity(Math.PI / 2);
    expect(side.x).toBeCloseTo(-SKILL_TUNING.pounceForward);
  });

  it('stomp pushes outward, harder near the centre, nothing beyond the radius', () => {
    const near = stompKnock(1, 0)!;
    const far = stompKnock(5, 0)!;
    expect(near.vx).toBeGreaterThan(far.vx);
    expect(far.vx).toBeGreaterThan(0);
    expect(near.stun).toBeGreaterThan(far.stun);
    expect(stompKnock(0, -3)!.vz).toBeLessThan(0);
    expect(stompKnock(SKILL_TUNING.stompRadius + 0.1, 0)).toBeNull();
    const centre = stompKnock(0, 0)!;
    expect(Math.hypot(centre.vx, centre.vz)).toBeGreaterThan(0);
  });

  it('stomp runs along the ground: nobody on a roof above or a floor below is reached', () => {
    expect(stompKnock(2, 0, 1)).not.toBeNull();
    expect(stompKnock(2, 0, -1.2)).not.toBeNull();
    expect(stompKnock(2, 0, SKILL_TUNING.stompHeight + 0.1)).toBeNull();
    expect(stompKnock(2, 0, -SKILL_TUNING.stompHeight - 0.1)).toBeNull();
  });

  it('super jump hovers only while active and falling', () => {
    expect(hoverGravityScale(true, -2)).toBe(SKILL_TUNING.hoverGravity);
    expect(hoverGravityScale(true, 3)).toBe(1);
    expect(hoverGravityScale(false, -2)).toBe(1);
  });

  it('overclock boosts the fire rate only while active', () => {
    const s = freshSkill();
    expect(fireRateBoost(s, true)).toBe(1);
    useSkill(s, SKILLS.overclock);
    expect(fireRateBoost(s, true)).toBe(SKILL_TUNING.overclockBoost);
    expect(fireRateBoost(s, false)).toBe(1);
  });

  it('a bounce pad bounces feet on it, not beside it, above it or rising', () => {
    const pad = { x: 0, y: 1, z: 0, life: 5 };
    expect(onPad(pad, 0.3, 1.05, 0, -1)).toBe(true);
    expect(onPad(pad, 0.3, 1.0, 0, 0)).toBe(true);
    expect(onPad(pad, 2, 1.05, 0, -1)).toBe(false);
    expect(onPad(pad, 0, 2, 0, -1)).toBe(false);
    expect(onPad(pad, 0, 1.05, 0, 3)).toBe(false);
    expect(onPad({ ...pad, life: 0 }, 0, 1.05, 0, -1)).toBe(false);
    expect(onPad(null, 0, 1.05, 0, -1)).toBe(false);
  });

  it('a belly slide starts fast and eases down', () => {
    expect(slideSpeed(0, 1)).toBe(SKILL_TUNING.slideSpeed);
    expect(slideSpeed(1, 1)).toBeCloseTo(SKILL_TUNING.slideEnd);
    expect(slideSpeed(0.5, 1)).toBeLessThan(SKILL_TUNING.slideSpeed);
    expect(slideSpeed(0.5, 1)).toBeGreaterThan(SKILL_TUNING.slideEnd);
  });
});
