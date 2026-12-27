import type { RapierRigidBody } from '@react-three/rapier';
import { CHARACTER, PHYSICS } from '../../config/constants';
import type { GameMap, MoverDef } from './mapTypes';
import { moverHeight, platformCarry, type Carry } from './movers';

/** The bit of the Rapier world the runtime needs (so this file stays free of React). */
interface WorldLike {
  propagateModifiedBodyPositionsToColliders(): void;
}

/**
 * The map's moving platforms during play (glue between the pure timetable in movers.ts and Rapier). One per map
 * scene, made in Game.tsx; MoverCabins.tsx owns the kinematic bodies and draws the cabins; Player.tsx asks it how to
 * carry the player.
 *
 * Each physics step, before anyone moves, `prepare` puts every cabin at its timetable height for this step (the
 * body teleported, not eased by the solver, so the floor collider is already where it will be when the player's
 * character controller runs); `prevTop` keeps last step's height so riders move by exactly the same amount.
 * Whoever runs first in the step (MoverCabins' step callback or the player's) prepares; `endStep` re-arms it.
 *
 * The clock: the match clock in Team Splat (`match.match.elapsed`: it stands still while paused, and on a home
 * Wi-Fi guest it follows the host's clock, so every device draws the cabin in the same place); outside a match,
 * this runtime's own step count.
 */
export class MoverRuntime {
  readonly defs: MoverDef[];
  readonly prevTop: number[];
  readonly curTop: number[];
  /** Kinematic bodies by mover (MoverCabins.tsx sets and clears them). */
  readonly bodies: (RapierRigidBody | null)[];
  /** The player's camera blend for this frame (Player.tsx writes it before MoverCabins.tsx draws), if a player is mounted. */
  playerAlpha: number | null = null;
  /** The latest step's carry of the local player, for the test hooks. */
  lastCarry: Carry | null = null;
  private local = 0;
  private prepared = false;

  constructor(
    map: GameMap,
    private readonly clock: () => number | null = () => null,
  ) {
    this.defs = map.movers ?? [];
    const t = this.time();
    this.curTop = this.defs.map((d) => moverHeight(d, t));
    this.prevTop = [...this.curTop];
    this.bodies = this.defs.map(() => null);
  }

  private time(): number {
    return this.clock() ?? this.local;
  }

  /** Moves every cabin to this step's height (once per physics step; later calls in the same step do nothing). */
  prepare(world: WorldLike): void {
    if (this.prepared) return;
    this.prepared = true;
    if (this.clock() === null) this.local += PHYSICS.timeStep;
    const t = this.time();
    let moved = false;
    this.defs.forEach((d, i) => {
      this.prevTop[i] = this.curTop[i];
      this.curTop[i] = moverHeight(d, t);
      const body = this.bodies[i];
      if (!body) return;
      const p = { x: d.x, y: this.curTop[i], z: d.z };
      body.setTranslation(p, false);
      body.setNextKinematicTranslation(p);
      moved = true;
    });
    if (moved) world.propagateModifiedBodyPositionsToColliders();
  }

  /** After the physics step: the next step prepares again. */
  endStep(): void {
    this.prepared = false;
  }

  /** How this step's cabin moves carry (or nudge) a character with feet at (x, y, z), or null. */
  carry(x: number, y: number, z: number, vy: number, radius: number): Carry | null {
    for (let i = 0; i < this.defs.length; i++) {
      const c = platformCarry({ x, y, z }, vy, radius, this.defs[i], this.prevTop[i], this.curTop[i], CHARACTER.offset);
      if (c) return c;
    }
    return null;
  }

  /** For the test hooks: each cabin's floor height now. */
  inspect() {
    return this.defs.map((d, i) => ({ id: d.id, y: this.curTop[i], prevY: this.prevTop[i] }));
  }
}
