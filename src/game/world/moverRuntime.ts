import type { RapierRigidBody } from '@react-three/rapier';
import { CHARACTER, MOVERS, PHYSICS } from '../../config/constants';
import type { EscalatorDef } from './detail/escalator';
import type { GameMap, MoverDef } from './mapTypes';
import { moverExit, moverHeight, platformCarry, type Carry } from './movers';

/** The bit of the Rapier world the runtime needs (so this file stays free of React, and testable). */
export interface WorldLike {
  propagateModifiedBodyPositionsToColliders(): void;
}

/** The bit of a kinematic body the runtime moves. */
export type BodyLike = Pick<RapierRigidBody, 'setTranslation' | 'setNextKinematicTranslation'>;

/** The bit of a collider the runtime switches on and off (landing gates). */
export type GateLike = { setEnabled(on: boolean): void };

/** One landing gate: the mover, the stop it guards, and its collider (MoverCabins.tsx makes them). */
export interface Gate {
  mover: number;
  stop: number;
  colliders: GateLike[];
  /** One collider per open side (MoverCabins.tsx fills them in). Shut now (drawn and solid): the cabin floor is not at this landing. */
  shut: boolean;
}

/**
 * The map's moving platforms during play (glue between the pure timetable in movers.ts and Rapier). One per map
 * scene, made in Game.tsx; MoverCabins.tsx owns the kinematic bodies and gates and draws the cabins; Player.tsx and
 * Bots.tsx ask it how to carry a character.
 *
 * Each physics step, before anyone moves, `prepare` works out every cabin's height for this step: the body is put
 * where it was last step and given this step's height as its next kinematic position, so the solver moves it with a
 * real velocity (ragdolls and loose things ride it) and the floor is where the carry says once the step has run.
 * `prevTop` keeps last step's height so riders move by exactly the same amount. Whoever runs first in the step
 * (MoverCabins' step callback, the player's or the bots') prepares; `endStep` re-arms it.
 *
 * The clock: the runtime keeps its own time, one physics step per prepare. With a match clock (`match.match.elapsed`:
 * frozen while paused; on a home Wi-Fi guest set from the host's clock, which may only change once per frame and
 * jump when it is corrected) the own time is pulled gently towards it (MOVERS.clockPull a step), snaps to it when
 * further than MOVERS.clockSnap apart, and stands still once the match clock has not moved for MOVERS.clockHold
 * (paused; on the host or one device, where the clock moves every step, at once), so the cabin moves smoothly on every step and every device still draws it in the same place. Without a
 * match clock (the practice scene) it simply counts steps.
 */
export class MoverRuntime {
  readonly defs: MoverDef[];
  /** The map's escalators, which carry people on the same clock (escalatorMove.ts). */
  readonly escalators: readonly EscalatorDef[];
  /** How far the runtime's time moved in the latest step (s): 0 while the clock stands still. */
  advanced = 0;
  readonly prevTop: number[];
  readonly curTop: number[];
  /** Kinematic bodies by mover (MoverCabins.tsx sets and clears them). */
  readonly bodies: (BodyLike | null)[];
  /** Landing gates, one per stop and mover (MoverCabins.tsx fills in the colliders). */
  readonly gates: Gate[];
  /** The player's camera blend for this frame (Player.tsx writes it before MoverCabins.tsx draws), if a player is mounted. */
  playerAlpha: number | null = null;
  /** The latest step's carry of the local player, for the test hooks. */
  lastCarry: Carry | null = null;
  /** The runtime's own time (s). */
  time = 0;
  private lastClock: number | null = null;
  private stillFor = 0;
  private prepared = false;

  constructor(
    map: GameMap,
    private readonly clock: () => number | null = () => null,
    /** How long the match clock may stand still before the cabin stands still too (s): 0 where it moves every step (the host, one device), MOVERS.clockHold on a guest (set once a frame from the host's clock). */
    private readonly holdAfter: number = MOVERS.clockHold,
  ) {
    this.defs = map.movers ?? [];
    this.escalators = map.detail?.escalators ?? [];
    const c = this.clock();
    if (c !== null) {
      this.time = c;
      this.lastClock = c;
    }
    this.curTop = this.defs.map((d) => moverHeight(d, this.time));
    this.prevTop = [...this.curTop];
    this.bodies = this.defs.map(() => null);
    this.gates = this.defs.flatMap((d, mover) => d.stops.map((_, stop) => ({ mover, stop, colliders: [] as GateLike[], shut: false })));
    this.updateGates();
  }

  /** Advance the own time by one step, following the match clock if there is one (see the class comment). */
  private tick(): void {
    const dt = PHYSICS.timeStep;
    const c = this.clock();
    if (c === null) {
      this.time += dt;
      return;
    }
    if (this.lastClock === null || c !== this.lastClock) {
      this.lastClock = c;
      this.stillFor = 0;
    } else this.stillFor += dt;
    if (this.stillFor > 0 && this.stillFor > this.holdAfter - 1e-9) return; // paused: stand still
    // Where the clock would be now if it ran on since it last changed (it may change only once per frame).
    const target = c + this.stillFor;
    const next = this.time + dt;
    if (Math.abs(target - next) > MOVERS.clockSnap) this.time = target;
    else this.time = next + (target - next) * MOVERS.clockPull;
  }

  /** Moves every cabin to this step's height (once per physics step; later calls in the same step do nothing). */
  prepare(world: WorldLike): void {
    if (this.prepared) return;
    this.prepared = true;
    const before = this.time;
    this.tick();
    this.advanced = this.time - before;
    let moved = false;
    this.defs.forEach((d, i) => {
      this.prevTop[i] = this.curTop[i];
      this.curTop[i] = moverHeight(d, this.time);
      const body = this.bodies[i];
      if (!body) return;
      body.setTranslation({ x: d.x, y: this.prevTop[i], z: d.z }, false);
      body.setNextKinematicTranslation({ x: d.x, y: this.curTop[i], z: d.z });
      moved = true;
    });
    if (moved) world.propagateModifiedBodyPositionsToColliders();
    this.updateGates();
  }

  /** Shuts every landing gate whose cabin is away from it (MOVERS.gateOpen), opens the rest. */
  updateGates(force = false): void {
    for (const g of this.gates) {
      const shut = Math.abs(this.curTop[g.mover] - this.defs[g.mover].stops[g.stop]) > MOVERS.gateOpen;
      if (shut !== g.shut || force) {
        g.shut = shut;
        for (const c of g.colliders) c.setEnabled(shut);
      }
    }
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

  /**
   * The carry for a bot (bots never plan rides, but a stomp or the hose can push one in): carried like anyone while
   * the cabin travels, and walked straight out of the nearest open side once it stands at a landing.
   */
  botCarry(x: number, y: number, z: number, vy: number, radius: number): Carry | null {
    for (let i = 0; i < this.defs.length; i++) {
      const c = platformCarry({ x, y, z }, vy, radius, this.defs[i], this.prevTop[i], this.curTop[i], CHARACTER.offset);
      if (!c) continue;
      if (c.riding && this.curTop[i] === this.prevTop[i]) {
        const out = moverExit(this.defs[i], { x, z }, radius);
        if (out) return { ...c, dx: c.dx + out.dx, dz: c.dz + out.dz };
      }
      return c;
    }
    return null;
  }

  /** For the test hooks: each cabin's floor height now. */
  inspect() {
    return this.defs.map((d, i) => ({ id: d.id, y: this.curTop[i], prevY: this.prevTop[i] }));
  }
}
