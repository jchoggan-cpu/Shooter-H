import { SWINGERS } from '../../config/constants';
import type { GameMap, SwingerDef, SwingerKind } from './mapTypes';

/**
 * Playground physics (map.swingers), pure: small damped motions about one pivot, nudged by paint and by people running
 * into things. Looks only: every device works it out for itself from the paint and people it draws, so there is no
 * network traffic, and nothing here blocks, pushes or carries anyone or stops paint. A thing at rest is asleep and
 * costs nothing.
 *
 * Each has up to two angles in its own frame (yaw turned away): `a` turns about its x axis (a swing going back and
 * forth along z), about z for a seesaw, about y for spinning things and about the hub (z) for wheels; `b` is the
 * second lean of things that sway both ways (tyres, ropes, riders).
 */
export type Motion = 'hang' | 'hang2' | 'spring2' | 'tilt' | 'spinY' | 'spinZ';

interface KindSpec {
  motion: Motion;
  /** Hanging length or arm from the pivot to the part that is hit (m), at scale 1. */
  length: number;
  /** Where the part that can be hit is at rest, from the pivot (own frame), and its radius (m). */
  hit: [number, number, number];
  hitRadius: number;
  /** Damping (1/s) and largest angle (rad; Infinity for things that spin). */
  damping: number;
  max: number;
  /** Springs and seesaws: stiffness (1/s²). */
  stiffness?: number;
}

export const SWINGER_KINDS: Record<SwingerKind, KindSpec> = {
  swing: { motion: 'hang', length: 2.1, hit: [0, -2.05, 0], hitRadius: 0.48, damping: 0.42, max: 1.25 },
  tyre: { motion: 'hang2', length: 1.7, hit: [0, -1.65, 0], hitRadius: 0.62, damping: 0.5, max: 0.9 },
  rope: { motion: 'hang2', length: 2.4, hit: [0, -1.5, 0], hitRadius: 0.5, damping: 0.8, max: 0.8 },
  bell: { motion: 'hang', length: 0.4, hit: [0, -0.3, 0], hitRadius: 0.42, damping: 0.55, max: 1 },
  seesaw: { motion: 'tilt', length: 1.7, hit: [0, 0.1, 0], hitRadius: 2.1, damping: 1.1, max: 0.17, stiffness: 7 },
  rider: { motion: 'spring2', length: 0.75, hit: [0, 0.65, 0], hitRadius: 0.6, damping: 1.5, max: 0.55, stiffness: 95 },
  merry: { motion: 'spinY', length: 1.8, hit: [0, 0.55, 0], hitRadius: 2.25, damping: 0.35, max: Infinity },
  wheel: { motion: 'spinZ', length: 0.6, hit: [0, 0, 0], hitRadius: 0.8, damping: 0.45, max: Infinity },
  pinwheel: { motion: 'spinZ', length: 0.6, hit: [0, 0, 0], hitRadius: 0.75, damping: 0.28, max: Infinity },
  spinner: { motion: 'spinY', length: 0.55, hit: [0, 0, 0], hitRadius: 0.7, damping: 0.4, max: Infinity },
};

export interface SwingerState {
  a: number;
  va: number;
  b: number;
  vb: number;
  awake: boolean;
}

/** At rest: a seesaw lies on one end (which one differs from seesaw to seesaw). */
export function restSwinger(def: SwingerDef, index = 0): SwingerState {
  const tilt = SWINGER_KINDS[def.kind].motion === 'tilt' ? SWINGER_KINDS[def.kind].max * (index % 2 ? -1 : 1) : 0;
  return { a: tilt, va: 0, b: 0, vb: 0, awake: false };
}

const clampSpeed = (v: number) => Math.max(-SWINGERS.maxSpeed, Math.min(SWINGERS.maxSpeed, v));

/** One step of `dt` s; long frames are cut into short ones by the caller. */
export function stepSwinger(def: SwingerDef, s: SwingerState, dt: number): void {
  if (!s.awake || dt <= 0) return;
  const k = SWINGER_KINDS[def.kind];
  const L = Math.max(0.2, def.length ?? k.length * (def.scale ?? 1));
  const drag = Math.exp(-k.damping * dt);
  switch (k.motion) {
    case 'spinY':
    case 'spinZ':
      s.va = clampSpeed(s.va * drag);
      s.a = (s.a + s.va * dt) % (Math.PI * 2);
      if (Math.abs(s.va) < SWINGERS.sleepSpeed) {
        s.va = 0;
        s.awake = false;
      }
      return;
    case 'tilt': {
      // Falls to whichever side is lower and knocks softly against the ground there.
      s.va = clampSpeed((s.va + (s.a >= 0 ? 1 : -1) * k.stiffness! * dt) * drag);
      s.a += s.va * dt;
      if (Math.abs(s.a) >= k.max) {
        const side = Math.sign(s.a);
        s.a = side * k.max;
        s.va = s.va * side > 0.35 ? -s.va * 0.3 : 0;
        if (s.va === 0) s.awake = false;
      }
      return;
    }
    default: {
      const pull = k.motion === 'spring2' ? k.stiffness! : SWINGERS.gravity / L;
      const spring = k.motion === 'spring2';
      s.va = clampSpeed((s.va - pull * (spring ? s.a : Math.sin(s.a)) * dt) * drag);
      s.a += s.va * dt;
      s.vb = clampSpeed((s.vb - pull * (spring ? s.b : Math.sin(s.b)) * dt) * drag);
      s.b += s.vb * dt;
      if (Math.abs(s.a) > k.max) {
        s.a = Math.sign(s.a) * k.max;
        if (s.a * s.va > 0) s.va *= -0.2;
      }
      if (Math.abs(s.b) > k.max) {
        s.b = Math.sign(s.b) * k.max;
        if (s.b * s.vb > 0) s.vb *= -0.2;
      }
      if (Math.abs(s.va) < SWINGERS.sleepSpeed && Math.abs(s.vb) < SWINGERS.sleepSpeed && Math.abs(s.a) < SWINGERS.sleepAngle && Math.abs(s.b) < SWINGERS.sleepAngle) {
        s.a = s.b = s.va = s.vb = 0;
        s.awake = false;
      }
    }
  }
}

/** Where the part that can be hit is now (world), written into `out`. */
export function swingerHitPoint(def: SwingerDef, s: SwingerState, out: { x: number; y: number; z: number }): void {
  const k = SWINGER_KINDS[def.kind];
  const sc = def.scale ?? 1;
  const [hx] = k.hit;
  let y = (def.length && k.motion.startsWith('hang') ? (k.hit[1] * def.length) / k.length : k.hit[1] * sc);
  let x = hx * sc;
  let z = k.hit[2] * sc;
  if (k.motion === 'hang' || k.motion === 'hang2' || k.motion === 'spring2') {
    // Turned about the pivot: forward (a, about x), then sideways (b, about z).
    const r = y;
    z = r * Math.sin(s.a) + z;
    x = -r * Math.sin(s.b);
    y = r * Math.cos(s.a) * Math.cos(s.b);
  }
  const yaw = def.yaw ?? 0;
  const c = Math.cos(yaw);
  const n = Math.sin(yaw);
  out.x = def.position[0] + x * c + z * n;
  out.y = def.position[1] + y;
  out.z = def.position[2] - x * n + z * c;
}

/**
 * A push: `strength` m/s along the unit direction (dx, dy, dz) at the world point (px, py, pz). `limit` caps the turn to
 * what a runner moving at that speed would give (it is never pushed faster than the person runs); paint just adds up.
 */
export function pushSwinger(def: SwingerDef, s: SwingerState, px: number, py: number, pz: number, dx: number, dy: number, dz: number, strength: number, limit: boolean): void {
  const k = SWINGER_KINDS[def.kind];
  const sc = def.scale ?? 1;
  const yaw = def.yaw ?? 0;
  const c = Math.cos(yaw);
  const n = Math.sin(yaw);
  // Into the thing's own frame.
  const rx = px - def.position[0];
  const rz = pz - def.position[2];
  const x = rx * c - rz * n;
  const z = rx * n + rz * c;
  const y = py - def.position[1];
  const ux = dx * c - dz * n;
  const uz = dx * n + dz * c;
  const give = (v: number, want: number) => {
    if (!limit) return clampSpeed(v + want);
    // A runner: up to their speed, never beyond, and never braking something already going faster.
    return want > 0 ? Math.max(v, want) : Math.min(v, want);
  };
  const L = Math.max(0.25, def.length ?? k.length * sc);
  switch (k.motion) {
    case 'spinY': {
      const r2 = Math.max(0.25, x * x + z * z);
      const turn = ((z * ux - x * uz) / r2) * strength;
      // Dead centre: anything still sets it going one way.
      const v = Math.abs(turn) > 0.05 ? turn : 0.4 * strength * (ux + uz >= 0 ? 1 : -1);
      s.va = give(s.va, v);
      break;
    }
    case 'spinZ': {
      const off = Math.hypot(x, y);
      const turn = off > 0.08 ? ((x * dy - y * ux) / Math.max(0.2, off)) * strength : 0;
      // Paint hits a wheel face on: the side it lands on goes away and round.
      const face = (x >= 0 ? 1 : -1) * Math.abs(uz) * strength * 1.6;
      s.va = give(s.va, turn + face);
      break;
    }
    case 'tilt':
      // Whatever lands on the high end pushes it down; the low end is on the ground already, so it kicks up. Either way
      // one good push is enough to tip the plank over.
      s.va = -Math.sign(s.a || x || 1) * Math.max(Math.abs(s.va), Math.min(2.8, 2.1 + strength * 0.1));
      break;
    case 'spring2':
      s.va = give(s.va, (uz * strength * 1.6) / L);
      s.vb = give(s.vb, (-ux * strength * 1.6) / L);
      break;
    default:
      // Hanging: pushed along z, the angle about x goes the other way (the weight is below the pivot).
      s.va = give(s.va, (-uz * strength) / L);
      if (k.motion === 'hang2') s.vb = give(s.vb, (ux * strength) / L);
  }
  s.awake = true;
}

/** Distance along the segment (unit direction, `length` m) to the first point within `r` of (cx, cy, cz), or -1. */
export function segmentToSphere(fx: number, fy: number, fz: number, dx: number, dy: number, dz: number, length: number, cx: number, cy: number, cz: number, r: number): number {
  const mx = fx - cx;
  const my = fy - cy;
  const mz = fz - cz;
  const b = mx * dx + my * dy + mz * dz;
  const cc = mx * mx + my * my + mz * mz - r * r;
  if (cc <= 0) return 0;
  if (b > 0) return -1;
  const disc = b * b - cc;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  return t <= length ? t : -1;
}

/** Problems with a map's swingers: known kinds, finite numbers, unique ids, inside the map, within the budget. */
export function swingerProblems(map: GameMap): string[] {
  const out: string[] = [];
  const list = map.swingers ?? [];
  const half = map.size / 2;
  if (list.length > SWINGERS.max) out.push(`${list.length} swingers exceeds ${SWINGERS.max}`);
  const ids = new Set<string>();
  for (const s of list) {
    if (ids.has(s.id)) out.push(`duplicate swinger id "${s.id}"`);
    ids.add(s.id);
    if (!SWINGER_KINDS[s.kind]) {
      out.push(`swinger "${s.id}" has unknown kind "${s.kind}"`);
      continue;
    }
    if (![...s.position, s.yaw ?? 0, s.scale ?? 1, s.length ?? 1].every(Number.isFinite) || !((s.scale ?? 1) > 0) || !((s.length ?? 1) > 0)) out.push(`swinger "${s.id}" has a bad number`);
    if (Math.abs(s.position[0]) > half || Math.abs(s.position[2]) > half) out.push(`swinger "${s.id}" is outside the map`);
  }
  return out;
}
