import { Vector3 } from 'three';
import { PAINT } from '../../config/constants';
import type { MatchRuntime } from '../match/matchRuntime';
import type { GearRuntime } from '../gear/gearRuntime';
import type { Mine } from '../gear/mines';
import type { Shield } from '../gear/shields';
import type { Vec3Like } from './ballistics';
import type { TargetDef } from '../world/mapTypes';
import { fullTank, type TankState } from './tank';
import type { HitResult, TargetState } from './targetState';

/** A paint target the projectiles can hit, registered by its Rapier collider handle. */
export interface TargetHandle {
  index: number;
  def: TargetDef;
  /** Called from the physics step when a paintball hits it; returns what the hit did. */
  hit: (point: Vector3, normal: Vector3) => HitResult;
  state: () => TargetState;
  /** Current world position (balloon centre including bob, or buddy feet). */
  position: () => Vector3;
}

/**
 * Per-map paint state shared by the paint system, the blaster and the targets. Plain mutable fields read and
 * written in the game loop (refs, not store), so nothing here triggers React renders; the HUD's numbers are
 * mirrored into the store only when they change.
 */
export class PaintRuntime {
  tank: TankState = fullTank(PAINT);
  /** Shots fired since mount; the blaster kicks whenever it changes. */
  shotsFired = 0;
  /** Splats placed since mount (including ones that have since been recycled), and paint hits on targets. */
  splatsPlaced = 0;
  targetHits = 0;
  balloonsPopped = 0;
  buddiesPaintedOut = 0;
  /** Where the barrel ends in world space, and its offset from the camera, written by the blaster every frame. */
  readonly muzzle = new Vector3();
  readonly muzzleOffset = new Vector3();
  /** The latest paintball hit, for the test hooks: what it hit and where. */
  readonly lastHit = { kind: 'none' as 'none' | 'surface' | 'collider' | 'loose' | 'target' | 'participant' | 'boundary' | 'shield' | 'mine', point: new Vector3() };
  readonly targets = new Map<number, TargetHandle>();
  /** The Team Splat match this paint belongs to (null in Practice). */
  match: MatchRuntime | null = null;
  /** Launches a paintball for participant `owner` (a bot) from `origin` along unit `dir`; set by the paint system. */
  launch: (origin: Vec3Like, dir: Vec3Like, owner: number) => void = () => {};
  /** Step 2.6: the arena's gear (pickups, inventories, mines, shields), and its sensor colliders by handle. */
  gear: GearRuntime | null = null;
  readonly sensors = new Map<number, { mine: Mine | null; shield: Shield | null }>();
  /** Paint droplets burst; set by the paint system once its droplet pool exists. */
  burst: (point: Vector3, normal: Vector3, color: string, count: number, speed?: number) => void = () => {};
  /**
   * Step 3b: where someone else's barrel ends in world space (bots and, over the network, other people), written into
   * `out`; false when unknown. Set by `Bots.tsx` (host / solo) or `net/Puppets.tsx` (guest).
   */
  muzzleOf: ((index: number, out: Vector3) => boolean) | null = null;
}
