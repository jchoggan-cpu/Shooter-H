import { rivalSides, type Side } from '../match/teams';
import type { ShieldDef } from './gearDefs';

/**
 * A Pop-up Paint Shield (pure): a big rainbow umbrella planted `distance` m in front of whoever opened it, facing
 * the way they looked. For `duration` s it stops the other team's paint (from either side, so it is no cover to
 * hide behind for them either), while its own team's paint goes straight through: one-sided by team, not by face.
 * Paint from the other team wears it down: at `health` it pops.
 */
export interface Shield {
  id: number;
  owner: number;
  /** The owner's side (`sideOf`: their team, or in Free-for-All the owner's own): only rivals count. */
  team: Side;
  /** Centre of the canopy at ground level (x, z) and its foot height (y); facing yaw (game convention). */
  x: number;
  y: number;
  z: number;
  yaw: number;
  health: number;
  /** Seconds since it opened; gone once it ran out or popped. */
  t: number;
  gone: boolean;
  /** Seconds since the last hit (the ripple). */
  hitT: number;
}

export function openShield(id: number, owner: number, team: Side, feetX: number, feetY: number, feetZ: number, yaw: number, def: ShieldDef): Shield {
  const d = def.distance;
  return { id, owner, team, x: feetX - Math.sin(yaw) * d, y: feetY, z: feetZ - Math.cos(yaw) * d, yaw, health: def.health, t: 0, gone: false, hitT: 9 };
}

/** Whether paint of `team` stops on it (only the other team's, and only while it is up). */
export const shieldStops = (s: Shield, team: Side): boolean => !s.gone && rivalSides(team, s.team);

/** Paint hit it: other-team paint takes `amount` off. Returns 'popped' when that used it up, else 'hit' (or 'none' when gone / friendly). */
export function hitShield(s: Shield, team: Side, amount: number): 'none' | 'hit' | 'popped' {
  if (s.gone) return 'none';
  s.hitT = 0;
  if (!rivalSides(team, s.team)) return 'hit';
  s.health -= amount;
  if (s.health <= 1e-6) {
    s.health = 0;
    s.gone = true;
    return 'popped';
  }
  return 'hit';
}

/** One step: returns 'expired' on the step its time runs out. */
export function stepShield(s: Shield, def: ShieldDef, dt: number): 'none' | 'expired' {
  if (s.gone) return 'none';
  s.t += dt;
  s.hitT += dt;
  if (s.t >= def.duration) {
    s.gone = true;
    return 'expired';
  }
  return 'none';
}

/**
 * Whether the straight line from a to b passes through the canopy (a disc of `width` / 2 radius, centred at
 * `height` / 2 above its foot, facing its yaw). Used for splashes and the bots' choices; paintballs hit its
 * collider instead.
 */
export function shieldBlocks(s: Shield, def: ShieldDef, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  if (s.gone) return false;
  const nx = -Math.sin(s.yaw);
  const nz = -Math.cos(s.yaw);
  const cy = s.y + def.height / 2;
  const da = (ax - s.x) * nx + (az - s.z) * nz;
  const db = (bx - s.x) * nx + (bz - s.z) * nz;
  if ((da > 0 && db > 0) || (da < 0 && db < 0)) return false;
  const t = da / (da - db || 1e-9);
  const px = ax + (bx - ax) * t - s.x;
  const py = ay + (by - ay) * t - cy;
  const pz = az + (bz - az) * t - s.z;
  const r = def.width / 2;
  return px * px + py * py + pz * pz <= r * r;
}
