/**
 * The paint tank and trigger (pure): fire rate, shots left and refilling. Stepped once per fixed physics step.
 *
 * - Holding the trigger fires at `fireRate`; the first shot after a pause goes off at once.
 * - Each shot uses one paint; at 0 the tank refills automatically.
 * - Pressing reload (R) refills a tank that is not full; nothing fires while refilling.
 * - `pulses` are single shots requested without holding the trigger (the test hooks use them); they still obey
 *   the fire rate and the paint in the tank.
 */

export interface TankConfig {
  tankSize: number;
  fireRate: number;
  reloadTime: number;
}

export interface TankState {
  shots: number;
  /** Seconds until the next shot may fire (never below 0). */
  cooldown: number;
  /** Seconds of refilling left; 0 when not refilling. */
  reloading: number;
}

export interface TankInput {
  triggerHeld: boolean;
  reloadPressed: boolean;
  /** Queued single shots. */
  pulses: number;
}

export interface TankStep {
  state: TankState;
  /** Shots fired this step (0 or 1 at 60 Hz steps for fire rates below 60/s). */
  fired: number;
  /** Queued pulses used up this step. */
  pulsesUsed: number;
  /** True on the step a refill finished. */
  refilled: boolean;
}

export const fullTank = (cfg: TankConfig): TankState => ({ shots: cfg.tankSize, cooldown: 0, reloading: 0 });

/** Fraction of the refill done (0..1), or 1 when not refilling. */
export const refillProgress = (s: TankState, cfg: TankConfig) => (s.reloading > 0 ? 1 - s.reloading / cfg.reloadTime : 1);

export function stepTank(s: TankState, input: TankInput, dt: number, cfg: TankConfig): TankStep {
  let { shots, cooldown, reloading } = s;
  let fired = 0;
  let pulsesUsed = 0;
  let refilled = false;
  const interval = 1 / cfg.fireRate;

  if (reloading > 0) {
    reloading = Math.max(0, reloading - dt);
    if (reloading === 0) {
      shots = cfg.tankSize;
      refilled = true;
    }
  } else if (input.reloadPressed && shots < cfg.tankSize) {
    reloading = cfg.reloadTime;
  }

  const wantsFire = input.triggerHeld || input.pulses > 0;
  if (reloading === 0 && wantsFire && shots > 0) {
    // Fire as many shots as are due this step (normally one), keeping the leftover so the rate stays exact.
    while (cooldown <= 1e-9 && shots > 0 && (input.triggerHeld || pulsesUsed < input.pulses)) {
      shots--;
      fired++;
      cooldown += interval;
      if (!input.triggerHeld) pulsesUsed++;
    }
  }
  // Time passes after firing, so a shot fired now is followed by the next exactly one interval later. An idle
  // trigger does not bank shots: the next press fires at once, but never faster than the fire rate.
  cooldown = Math.max(0, cooldown - dt);
  if (shots === 0 && reloading === 0) reloading = cfg.reloadTime;

  return { state: { shots, cooldown, reloading }, fired, pulsesUsed, refilled };
}

/**
 * The empty-tank sputter: while the trigger is held and the tank is refilling, a cough every `every` s, the first
 * at once. `timer` keeps the time to the next one (in place). Returns whether one is due this step.
 */
export function sputterDue(timer: { t: number }, wanting: boolean, dt: number, every: number): boolean {
  if (!wanting) {
    timer.t = 0;
    return false;
  }
  timer.t -= dt;
  if (timer.t > 0) return false;
  timer.t += every;
  if (timer.t <= 0) timer.t = every;
  return true;
}
