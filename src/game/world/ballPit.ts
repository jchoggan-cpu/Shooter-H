import { BALL_PIT } from '../../config/constants';
import type { BallPitDef, GameMap, Rect } from './mapTypes';
import { surfaceHeightAt } from './surface';

/**
 * Ball pits (map.ballPits), pure: who is wading, who is hidden, and the secret trapdoor. Every device applies the same
 * rules to the bodies it moves (the player, the host's bots); a slower walk needs nothing from the host's pose checks.
 */
const inRect = (r: Rect, x: number, z: number, margin = 0) => x >= r[0] - margin && x <= r[2] + margin && z >= r[1] - margin && z <= r[3] + margin;

/** The pit whose balls someone with feet at (x, y, z) wades through, or -1. */
export function pitAt(pits: readonly BallPitDef[] | undefined, x: number, y: number, z: number, depth: number = BALL_PIT.wadeDepth): number {
  if (!pits) return -1;
  for (let k = 0; k < pits.length; k++) {
    const p = pits[k];
    if (y <= p.surface - depth && y >= p.floor - 0.5 && inRect(p.rect, x, z)) return k;
  }
  return -1;
}

/** Whether someone crouched in the balls is out of sight from (ex, ey, ez): deep enough, the eye not close by, and
 *  no paint fired in the last `seenAfterShot` s. */
export function hiddenInPit(pits: readonly BallPitDef[] | undefined, x: number, y: number, z: number, crouched: boolean, ex: number, ey: number, ez: number, sinceShot = Infinity): boolean {
  if (!pits || !crouched || sinceShot < BALL_PIT.seenAfterShot || pitAt(pits, x, y, z, BALL_PIT.hideDepth) < 0) return false;
  return Math.hypot(ex - x, ey - y, ez - z) > BALL_PIT.seeWithin;
}

export interface TrapState {
  /** 0..1: how nearly it has opened under the player. */
  charge: number;
  /** Seconds it stays open. */
  open: number;
  /** While it is open and they stand on it: the way (m/s) they are drawn to its middle, so the rim never holds them up. */
  pullX: number;
  pullZ: number;
}
export const freshTrap = (): TrapState => ({ charge: 0, open: 0, pullX: 0, pullZ: 0 });

/** Feet this far under the lid (m) are through it: that opening is over. */
const DROPPED = 1;

/**
 * One step of a trapdoor for one player: it opens after `crouchTime` s crouched on it, or `standTime` s standing still
 * (Tilt and Thumbs have no Crouch button). Returns whether the player passes through its lid this step: while it is
 * open, or from below (climbing back up), always.
 */
export function stepTrapdoor(s: TrapState, pit: BallPitDef, x: number, y: number, z: number, radius: number, grounded: boolean, crouched: boolean, speed: number, dt: number, climbing = false): boolean {
  const door = pit.trapdoor;
  if (!door) return false;
  s.pullX = s.pullZ = 0;
  const on = inRect(door.rect, x, z, -0.1) && Math.abs(y - pit.floor) < 0.15;
  if (on && grounded && s.open <= 0 && (crouched || speed < BALL_PIT.stillSpeed)) s.charge += dt / (crouched ? BALL_PIT.crouchTime : BALL_PIT.standTime);
  else s.charge = 0;
  if (s.charge >= 1) {
    s.charge = 0;
    s.open = BALL_PIT.openTime;
  }
  if (s.open > 0) {
    if (climbing || y < pit.floor - DROPPED) s.open = 0; // they are through (or on their way up): no more drawing in
    else if (y < pit.floor + 0.6 && inRect(door.rect, x, z, 0.2)) {
      // It waits for them, and keeps them off the edge all the way through: every opening ends in a drop.
      const dx = (door.rect[0] + door.rect[2]) / 2 - x;
      const dz = (door.rect[1] + door.rect[3]) / 2 - z;
      const d = Math.hypot(dx, dz);
      if (d > 0.02) {
        const v = Math.min(BALL_PIT.drawIn, d * 8);
        s.pullX = (dx / d) * v;
        s.pullZ = (dz / d) * v;
      }
    } else s.open = Math.max(0, s.open - dt);
  }
  if (!inRect(door.rect, x, z, radius)) return false;
  return s.open > 0 || y < pit.floor - 0.03;
}

/** Whether a body at (x, y, z) is passing through a trapdoor's hole (its lid is drawn swung open for everyone). */
export const throughTrapdoor = (pit: BallPitDef, x: number, y: number, z: number, height = 1.6) =>
  !!pit.trapdoor && inRect(pit.trapdoor.rect, x, z, 0.2) && y < pit.floor - 0.05 && y + height > pit.floor - 0.4;

/** Problems with a map's ball pits: sane numbers, a floor all over, a hole under the trapdoor with ground below. */
export function ballPitProblems(map: GameMap): string[] {
  const out: string[] = [];
  const half = map.size / 2;
  for (const p of map.ballPits ?? []) {
    const at = `ball pit "${p.id}"`;
    const [x0, z0, x1, z1] = p.rect;
    if (![...p.rect, p.floor, p.surface].every(Number.isFinite) || !(x0 < x1 && z0 < z1)) {
      out.push(`${at} has a bad rectangle or height`);
      continue;
    }
    if (Math.max(Math.abs(x0), Math.abs(x1), Math.abs(z0), Math.abs(z1)) > half - 1) out.push(`${at} is outside the playable area`);
    const depth = p.surface - p.floor;
    if (!(depth >= 1.2 && depth <= 1.7)) out.push(`${at} must be 1.2..1.7 m deep, to hide a crouched player and show a standing one`);
    const door = p.trapdoor?.rect;
    if (door && !(door[0] >= x0 && door[2] <= x1 && door[1] >= z0 && door[3] <= z1 && door[2] - door[0] >= 1.3 && door[3] - door[1] >= 1.3)) out.push(`${at} has a trapdoor that is too small or outside it`);
    for (let x = x0 + 0.5; x < x1; x += 1)
      for (let z = z0 + 0.5; z < z1; z += 1) {
        const y = surfaceHeightAt(map, x, z, p.surface + 0.3);
        if (door && inRect(door, x, z, 0.05) !== inRect(door, x, z, -0.05)) continue; // right on the hole's edge
        const hole = !!door && inRect(door, x, z);
        if (hole ? y !== undefined && y > p.floor - 2 : y === undefined || y < p.floor - 0.05) out.push(`${at} ${hole ? 'has floor in its trapdoor' : 'has no floor'} at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      }
    if (door && surfaceHeightAt(map, (door[0] + door[2]) / 2, (door[1] + door[3]) / 2, p.floor - 1) === undefined) out.push(`${at} has nothing under its trapdoor`);
    for (const sp of [...map.spawnPoints, ...(map.pickups ?? []), ...(map.ffaSpawns ?? [])])
      if (inRect(p.rect, sp.position[0], sp.position[2], 1)) out.push(`${at} is too close to a spawn or pickup at ${sp.position.join(', ')}`);
  }
  return out;
}
