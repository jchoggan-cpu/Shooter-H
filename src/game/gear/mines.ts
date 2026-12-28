import type { Side } from '../match/teams';
import type { MineDef } from './gearDefs';

/**
 * A Sneaky Splat Mine (pure): placed on the floor, it arms after `armTime` s (blinking slowly, then fast), then pops
 * `popDelay` s after someone of the other team comes within `triggerRadius` (a warning beep gives them a moment),
 * splashing everyone of the other team within `splash`. Paint from the other team pops it early and harmlessly
 * (`defuse`), and it fizzles out after `life` s. Each person may have `maxActive` placed at once.
 */
export type MineStatus = 'arming' | 'armed' | 'triggered' | 'gone';
export type MineEvent = 'none' | 'armed' | 'triggered' | 'pop' | 'fizzle';

export interface Mine {
  id: number;
  owner: number;
  /** The owner's side (`sideOf`: their team, or in Free-for-All the owner's own): only rivals count. */
  team: Side;
  x: number;
  y: number;
  z: number;
  status: MineStatus;
  /** Seconds in the current status, and since placed. */
  t: number;
  age: number;
}

export function placeMine(id: number, owner: number, team: Side, x: number, y: number, z: number): Mine {
  return { id, owner, team, x, y, z, status: 'arming', t: 0, age: 0 };
}

/** Whether someone at feet (x, y, z) is close enough to set it off (horizontally, and not on another floor). */
export function inTriggerRange(m: Mine, def: MineDef, x: number, y: number, z: number): boolean {
  return Math.hypot(x - m.x, z - m.z) <= def.triggerRadius && Math.abs(y - m.y) < def.floorGap;
}

/** One step: `enemyNear` says whether anyone of the other team (in play) is in trigger range. */
export function stepMine(m: Mine, def: MineDef, dt: number, enemyNear: boolean): MineEvent {
  if (m.status === 'gone') return 'none';
  m.t += dt;
  m.age += dt;
  if (m.status === 'arming') {
    if (m.t >= def.armTime) {
      m.status = 'armed';
      m.t = 0;
      return 'armed';
    }
  } else if (m.status === 'armed') {
    if (enemyNear) {
      m.status = 'triggered';
      m.t = 0;
      return 'triggered';
    }
  } else if (m.status === 'triggered' && m.t >= def.popDelay) {
    m.status = 'gone';
    return 'pop';
  }
  if (m.status !== 'triggered' && m.age >= def.life) {
    m.status = 'gone';
    return 'fizzle';
  }
  return 'none';
}

/** Paint from the other team popped it before it went off: gone, no splash. Returns whether it was still there. */
export function defuseMine(m: Mine): boolean {
  if (m.status === 'gone') return false;
  m.status = 'gone';
  return true;
}

/** Whether `owner` may place another one (fewer than `maxActive` of theirs still out). */
export function canPlaceMine(mines: readonly Mine[], owner: number, def: MineDef): boolean {
  let n = 0;
  for (const m of mines) if (m.owner === owner && m.status !== 'gone') n++;
  return n < def.maxActive;
}

/** Blink: on or off at match time `t` (slow while arming, quicker armed, very fast once triggered). */
export function mineBlink(m: Mine, t: number): boolean {
  const rate = m.status === 'arming' ? 2 : m.status === 'armed' ? 3 : 14;
  return (t * rate + m.id * 0.37) % 1 < 0.5;
}
