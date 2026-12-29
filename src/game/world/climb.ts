import { CLIMB } from '../../config/constants';
import type { ClimbDef, GameMap } from './mapTypes';
import { surfaceHeightAt } from './surface';

/**
 * Climbing nets and ladders (map.climbs), pure. Only the local player climbs, on every device (guests move themselves);
 * bots don't. No button: pushing towards the net (keys, thumb stick or tilt) grabs it and goes up, pulling back goes
 * down, letting go of the stick holds on, and Jump lets go. Falling never hurts, so jumping off is the quick way down.
 */
export interface ClimbState {
  /** The climb held, or -1. */
  on: number;
  /** Seconds until a net can be grabbed again after letting go with Jump. */
  wait: number;
  /** Seconds a push at a net has been kept up, and how long the one held has been held. */
  press: number;
  held: number;
  /** This step's velocity while `on` >= 0, or just after letting go (`moved`). */
  vx: number;
  vy: number;
  vz: number;
  moved: boolean;
}

export const freshClimb = (): ClimbState => ({ on: -1, wait: 0, press: 0, held: 0, vx: 0, vy: 0, vz: 0, moved: false });

export interface ClimbInput {
  x: number;
  y: number;
  z: number;
  radius: number;
  /** The way the player pushes (length up to 1) and looks (unit), world x / z. */
  wishX: number;
  wishZ: number;
  faceX: number;
  faceZ: number;
  vy: number;
  grounded: boolean;
  jump: boolean;
  /** Painted out, stunned or sliding: lets go and grabs nothing. */
  blocked: boolean;
  /** Speed share (a flag carrier climbs a little slower). */
  scale: number;
  dt: number;
}

/** Distance in front of the net (m, along -into) and sideways from its middle. */
const front = (c: ClimbDef, x: number, z: number) => -((x - c.position[0]) * c.into[0] + (z - c.position[2]) * c.into[1]);
const aside = (c: ClimbDef, x: number, z: number) => (x - c.position[0]) * c.into[1] - (z - c.position[2]) * c.into[0];

/** One physics step: updates `s`; when `s.moved` the caller moves by (vx, vy, vz) instead of its own velocity. */
export function stepClimb(s: ClimbState, climbs: readonly ClimbDef[] | undefined, i: ClimbInput): ClimbState {
  s.moved = false;
  s.wait = Math.max(0, s.wait - i.dt);
  if (!climbs || i.blocked) {
    s.on = -1;
    return s;
  }
  if (s.on < 0) {
    if (s.wait > 0) return s;
    let pressing = false;
    for (let k = 0; k < climbs.length; k++) {
      const c = climbs[k];
      const top = c.position[1] + c.height;
      if (i.y < c.position[1] - 0.3 || i.y > top - 0.05) continue;
      const d = front(c, i.x, i.z) - i.radius;
      if (d < -i.radius || d > CLIMB.approach || Math.abs(aside(c, i.x, i.z)) > c.width / 2 + 0.1) continue;
      const push = i.wishX * c.into[0] + i.wishZ * c.into[1];
      // Backing off a ledge above, looking at the net: catch it on the way down.
      const backing = !i.grounded && i.vy < 0 && push < -CLIMB.keepPush && i.faceX * c.into[0] + i.faceZ * c.into[1] > 0.5;
      const aimed = push > CLIMB.grabPush && push > CLIMB.grabAim * Math.hypot(i.wishX, i.wishZ);
      if (aimed && s.press < CLIMB.grabTime) pressing = true;
      else if (aimed && d > CLIMB.grab) pressing = true;
      else if (d <= CLIMB.grab && (aimed || backing)) {
        s.on = k;
        s.held = 0;
        break;
      }
    }
    s.press = pressing ? s.press + i.dt : 0;
    if (s.on < 0) return s;
  }
  const c = climbs[s.on];
  const [ix, iz] = c.into;
  const top = c.position[1] + c.height;
  const d = front(c, i.x, i.z) - i.radius;
  const side = aside(c, i.x, i.z);
  const push = i.wishX * ix + i.wishZ * iz;
  s.held += i.dt;
  if (i.jump && s.held > CLIMB.grabHold) {
    s.on = -1;
    s.wait = CLIMB.regrab;
    s.moved = true;
    s.vx = -ix * CLIMB.leapOut;
    s.vz = -iz * CLIMB.leapOut;
    s.vy = CLIMB.leapUp;
    return s;
  }
  if (d > CLIMB.release || Math.abs(side) > c.width / 2 + 0.25 || (i.grounded && push <= 0.05)) {
    s.on = -1;
    return s;
  }
  s.moved = true;
  if (i.y >= top) {
    // Over the top: a little hop in.
    s.on = -1;
    s.vx = ix * CLIMB.topIn;
    s.vz = iz * CLIMB.topIn;
    s.vy = CLIMB.topUp;
    return s;
  }
  const along = i.wishX * iz - i.wishZ * ix;
  const wantIn = Math.max(-2, Math.min(2, (d - CLIMB.gap) * 10));
  // Off to one side of it: drawn back in, so the shoulders clear the edges of the hole it goes up through.
  const spare = Math.max(0, c.width / 2 - i.radius);
  const wantSide = Math.abs(side) > spare + 0.02 ? -Math.sign(side) * CLIMB.sideSpeed : along * CLIMB.sideSpeed * i.scale;
  s.vx = ix * wantIn + iz * wantSide;
  s.vz = iz * wantIn - ix * wantSide;
  s.vy = push > CLIMB.keepPush ? CLIMB.speed * i.scale : push < -CLIMB.keepPush ? -CLIMB.speed * i.scale : 0;
  return s;
}

/** Problems with a map's climbs: sane numbers, inside the map, ground at the foot and something to step on to at the top. */
export function climbProblems(map: GameMap): string[] {
  const out: string[] = [];
  const half = map.size / 2;
  for (const c of map.climbs ?? []) {
    const at = `climb "${c.id}"`;
    const [x, y, z] = c.position;
    const [ix, iz] = c.into;
    if (![x, y, z, ix, iz, c.width, c.height].every(Number.isFinite)) {
      out.push(`${at} has a non-finite number`);
      continue;
    }
    if (Math.abs(ix) + Math.abs(iz) !== 1) out.push(`${at} must face along x or z`);
    if (c.height < CLIMB.minHeight || c.height > CLIMB.maxHeight) out.push(`${at} height must be ${CLIMB.minHeight}..${CLIMB.maxHeight} m`);
    if (!(c.width >= 0.6 && c.width <= 4)) out.push(`${at} width must be 0.6..4 m`);
    if (Math.abs(x) > half - 1 || Math.abs(z) > half - 1) out.push(`${at} is outside the playable area`);
    const foot = surfaceHeightAt(map, x - ix * 0.55, z - iz * 0.55, y + 0.1);
    if (foot === undefined || Math.abs(foot - y) > 0.4) out.push(`${at} has no floor at its foot`);
    const top = surfaceHeightAt(map, x + ix * 0.6, z + iz * 0.6, y + c.height + 0.1);
    if (top === undefined || Math.abs(top - (y + c.height)) > 0.1) out.push(`${at} has nothing to step on to at its top`);
  }
  return out;
}
