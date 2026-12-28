import { describe, expect, it } from 'vitest';
import { endTumble, fallBackToFlop, idleTumble, RagdollBudget, startTumble, stepTumble, tumblePoseWeight } from './ragdollState';

const cfg = { tumbleTime: 2, getUpTime: 0.5 };

describe('ragdoll lifecycle', () => {
  it('tumbles, gets up, then ends, freeing its slot when the get-up starts', () => {
    const budget = new RagdollBudget(4);
    const s = idleTumble();
    expect(startTumble(s, budget)).toBe(true);
    expect(budget.active).toBe(1);
    expect(tumblePoseWeight(s, cfg)).toBe(1);
    let event: string | null = null;
    for (let i = 0; i < 100; i++) event = stepTumble(s, 1 / 60, budget, cfg) ?? event;
    expect(s.phase).toBe('tumble');
    expect(event).toBeNull();
    for (let i = 0; i < 30 && !event; i++) event = stepTumble(s, 1 / 60, budget, cfg);
    expect(event).toBe('getUp');
    expect(budget.active).toBe(0);
    expect(s.physics).toBe(false);
    const mid = tumblePoseWeight({ ...s, t: 0.25 }, cfg);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    for (let i = 0; i < 40 && s.phase !== 'off'; i++) event = stepTumble(s, 1 / 60, budget, cfg);
    expect(event).toBe('done');
    expect(s.phase).toBe('off');
    expect(tumblePoseWeight(s, cfg)).toBe(0);
  });

  it('caps simultaneous ragdolls: the rest use the animated flop', () => {
    const budget = new RagdollBudget(4);
    const tumbles = Array.from({ length: 6 }, idleTumble);
    const physical = tumbles.map((t) => startTumble(t, budget));
    expect(physical).toEqual([true, true, true, true, false, false]);
    expect(budget.active).toBe(4);
    expect(budget.refused).toBe(2);
    expect(tumbles[5].phase).toBe('tumble');
    endTumble(tumbles[0], budget);
    expect(budget.active).toBe(3);
    expect(startTumble(tumbles[5], budget)).toBe(true);
    expect(budget.active).toBe(4);
  });

  it('respawn or unmount ends it at once and never double-frees', () => {
    const budget = new RagdollBudget(2);
    const s = idleTumble();
    startTumble(s, budget);
    endTumble(s, budget);
    endTumble(s, budget);
    expect(budget.active).toBe(0);
    // Starting again while still tumbling reuses the slot instead of taking a second one.
    startTumble(s, budget);
    startTumble(s, budget);
    expect(budget.active).toBe(1);
  });

  it('falls back to the animated flop when the physics ragdoll fails, freeing its slot once', () => {
    const budget = new RagdollBudget(2);
    const s = idleTumble();
    startTumble(s, budget);
    expect(fallBackToFlop(s, budget)).toBe(true);
    expect(s).toMatchObject({ phase: 'tumble', physics: false });
    expect(budget.active).toBe(0);
    expect(fallBackToFlop(s, budget)).toBe(false);
    endTumble(s, budget);
    expect(budget.active).toBe(0);
    // The tumble then carries on and gets up as a flop would.
    startTumble(s, budget);
    fallBackToFlop(s, budget);
    for (let i = 0; i < 200; i++) stepTumble(s, 1 / 60, budget, cfg);
    expect(s.phase).toBe('off');
    expect(budget.active).toBe(0);
  });

  it('waits while paused', () => {
    const budget = new RagdollBudget();
    const s = idleTumble();
    startTumble(s, budget);
    expect(stepTumble(s, 0, budget, cfg)).toBeNull();
    expect(s.t).toBe(0);
  });

  it('handles a huge step by going straight through', () => {
    const budget = new RagdollBudget();
    const s = idleTumble();
    startTumble(s, budget);
    expect(stepTumble(s, 5, budget, cfg)).toBe('done');
    expect(budget.active).toBe(0);
  });
});
