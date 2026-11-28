import type { BlasterDef } from './gearDefs';

/**
 * The trigger of a pickup blaster (pure): how holding the trigger turns into shots for each fire mode. The Splat
 * Shot keeps Step 1's paint tank (paint/tank.ts); this is for the gear found in the arena, whose paint is limited
 * per pickup (the caller takes it off the inventory and switches back to the Paint Popper when it runs out).
 *
 * - auto, stream: a shot every 1/fireRate s while held; the first one at once.
 * - pump: the same, at the pump's slow rate (one blast per pump).
 * - spin: holding spins the barrels up over `spinUp` s and nothing fires until they are up to speed; letting go
 *   spins them down twice as fast.
 * - charge: holding charges over `chargeTime` s (no shots); letting go fires one shot with that charge, then the
 *   next charge waits 1/fireRate s. A tap fires a weak drop at once.
 * Queued `pulses` (the test hooks, no mouse) act like a held trigger: for the charge mode each pulse is a full
 * charge and release.
 * State is changed in place and the result object is reused, so stepping never allocates.
 */
export interface TriggerState {
  /** Seconds until the next shot may fire. */
  cooldown: number;
  /** Barrel spin 0..1 (spin mode). */
  spin: number;
  /** Charge 0..1 while held (charge mode). */
  charge: number;
  /** Whether the trigger was held last step (a release fires a charge). */
  wasHeld: boolean;
}

export interface TriggerStep {
  /** Shots fired this step. */
  fired: number;
  /** Charge of the shot fired this step (charge mode), else 1. */
  charge: number;
  /** Queued pulses used up this step. */
  pulsesUsed: number;
  /** Firing, spinning up or charging: the holder walks at the item's `moveScale`. */
  busy: boolean;
}

export const freshTrigger = (): TriggerState => ({ cooldown: 0, spin: 0, charge: 0, wasHeld: false });

export function resetTrigger(s: TriggerState): void {
  s.cooldown = 0;
  s.spin = 0;
  s.charge = 0;
  s.wasHeld = false;
}

/**
 * Cancels whatever the trigger was doing, without firing: a charge or spin-up is lost (painted out, knocked off
 * balance, the game paused). The cooldown is kept, so cancelling never lets a blaster fire sooner.
 */
export function cancelTrigger(s: TriggerState): void {
  s.spin = 0;
  s.charge = 0;
  s.wasHeld = false;
}

const out: TriggerStep = { fired: 0, charge: 1, pulsesUsed: 0, busy: false };

/**
 * One physics step of the trigger. `paint` is the shots left (never fires more); `held` the trigger (or a queued
 * pulse) this step; `rate` scales the fire rate and charge speed (a bot level's share of the fire rate, 1 for
 * players). Returns the (reused) step result.
 */
export function stepTrigger(s: TriggerState, def: BlasterDef, held: boolean, pulses: number, paint: number, dt: number, rate = 1): TriggerStep {
  out.fired = 0;
  out.charge = 1;
  out.pulsesUsed = 0;
  out.busy = false;
  const interval = 1 / (def.fireRate * rate);
  const pressing = held || pulses > 0;

  if (def.mode === 'charge') {
    const chargeTime = (def.chargeTime ?? 1) / rate;
    // A pulse is a held trigger until fully charged, then a release.
    const pulseHold = !held && pulses > 0 && s.charge < 1;
    const holding = held || pulseHold;
    if (holding && paint > 0 && s.cooldown <= 1e-9) {
      s.charge = Math.min(1, s.charge + dt / chargeTime);
      out.busy = true;
    } else if (s.wasHeld && s.charge > 0 && paint > 0) {
      // Let go: the drop flies.
      out.fired = 1;
      out.charge = s.charge;
      s.charge = 0;
      s.cooldown = interval;
      if (!held && pulses > 0) out.pulsesUsed = 1;
    } else if (!holding) s.charge = 0;
    s.wasHeld = holding && paint > 0 && s.charge > 0;
    s.cooldown = Math.max(0, s.cooldown - dt);
    return out;
  }

  if (def.mode === 'spin') {
    const spinUp = def.spinUp ?? 0.5;
    if (pressing && paint > 0) {
      s.spin = Math.min(1, s.spin + dt / spinUp);
      out.busy = true;
    } else s.spin = Math.max(0, s.spin - (2 * dt) / spinUp);
    if (s.spin < 1) {
      s.cooldown = Math.max(0, s.cooldown - dt);
      s.wasHeld = pressing;
      return out;
    }
  }

  if (pressing && paint > 0) {
    out.busy = true;
    // As many shots as are due this step (normally one), keeping the leftover so the rate stays exact.
    while (s.cooldown <= 1e-9 && out.fired < paint && (held || out.pulsesUsed < pulses)) {
      out.fired++;
      s.cooldown += interval;
      if (!held) out.pulsesUsed++;
    }
  }
  // An idle trigger never banks shots: the next press fires at once, but never faster than the rate. While held, up
  // to one step's worth of lateness is kept, so rates that are not a whole number of steps stay exact (24/s at 60 Hz).
  s.cooldown = Math.max(pressing && paint > 0 ? -dt : 0, s.cooldown - dt);
  s.wasHeld = pressing;
  return out;
}
