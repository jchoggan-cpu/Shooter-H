import { describe, expect, it } from 'vitest';
import { MATCH } from '../../config/constants';
import { dropShield, freshParticipant, isOut, isShielded, isTargetable, splatParticipant, tickParticipant, type ParticipantRules, type ParticipantState } from './splatState';

const rules = (hitsToOut = 3): ParticipantRules => ({ hitsToOut, respawnTime: MATCH.respawnTime, shieldTime: MATCH.shieldTime });
/** Ticks a copy (tickParticipant updates in place), so one state can be ticked for different times. */
const tickFor = (start: ParticipantState, seconds: number, r: ParticipantRules) => {
  const s = { ...start, target: { ...start.target } };
  let respawned = 0;
  for (let i = 0; i < Math.round(seconds * 60); i++) if (tickParticipant(s, 1 / 60, r)) respawned++;
  return { s, respawned };
};
const inPlay = (r: ParticipantRules) => ({ ...freshParticipant(r), shield: 0 });

describe('participant splat state', () => {
  it('starts in play behind a spawn shield', () => {
    const s = freshParticipant(rules());
    expect(isShielded(s)).toBe(true);
    expect(isTargetable(s)).toBe(false);
    expect(splatParticipant(s, 'teal', 'pink', rules()).result).toBe('shielded');
  });

  it('paints out on the third splat by default, then ignores more paint', () => {
    const r = rules();
    let s = inPlay(r);
    for (const want of ['splat', 'splat', 'out'] as const) {
      const h = splatParticipant(s, 'teal', 'pink', r);
      expect(h.result).toBe(want);
      s = h.state;
    }
    expect(isOut(s)).toBe(true);
    expect(isTargetable(s)).toBe(false);
    expect(splatParticipant(s, 'teal', 'pink', r).result).toBe('ignored');
  });

  it('follows the handicap: 2 splats in Dad mode, 4 in Kid mode', () => {
    for (const n of [2, 4]) {
      const r = rules(n);
      let s = inPlay(r);
      for (let i = 1; i < n; i++) s = splatParticipant(s, 'teal', 'pink', r).state;
      expect(isOut(s)).toBe(false);
      expect(splatParticipant(s, 'teal', 'pink', r).result).toBe('out');
    }
  });

  it('never counts team-mate paint', () => {
    const r = rules();
    const s = inPlay(r);
    const h = splatParticipant(s, 'pink', 'pink', r);
    expect(h.result).toBe('friendly');
    expect(h.state).toBe(s);
  });

  it('comes back after the respawn time with a fresh shield that runs out', () => {
    const r = rules();
    let s = inPlay(r);
    for (let i = 0; i < 3; i++) s = splatParticipant(s, 'teal', 'pink', r).state;
    const back = tickFor(s, MATCH.respawnTime + 0.05, r);
    expect(back.respawned).toBe(1);
    expect(back.s.target).toEqual({ status: 'ready', hits: 0, respawnIn: 0 });
    expect(isShielded(back.s)).toBe(true);
    const later = tickFor(back.s, MATCH.shieldTime + 0.05, r);
    expect(isShielded(later.s)).toBe(false);
    expect(isTargetable(later.s)).toBe(true);
  });

  it('drops the shield at once when firing', () => {
    const s = freshParticipant(rules());
    const fired = dropShield(s);
    expect(isShielded(fired)).toBe(false);
    expect(splatParticipant(fired, 'teal', 'pink', rules()).result).toBe('splat');
    expect(dropShield(fired)).toBe(fired);
  });
});
