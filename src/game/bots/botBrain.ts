import { BRAIN, CTF, GEAR, type BotLevel } from '../../config/constants';
import type { FlagGoal } from './botFlag';
import { keepOutOfBase, type TeamGoals } from './botGoals';

/**
 * A paint-bot's brain (pure: numbers in, a decision out, no three.js or Rapier). The bot component calls `think`
 * about ten times a second with what the bot can see; movement, aiming and firing then follow the decision every
 * physics step until the next one.
 *
 * - Goals: attackers push through one of the lanes to a point on the enemy half (never close to the enemy spawns,
 *   see botGoals.ts), then roam there or switch lanes; guards hold spots on their own half for a few seconds each.
 * - Seeing someone (view cone, range and a line-of-sight ray, checked by the caller): stick to the current target
 *   unless another is much closer, wait the level's reaction time before the first shot, then fire, leading a moving
 *   target a little and aiming up for the paintball's drop. Hold ground and strafe at a good range, close in when
 *   far, back off when too close. Never aim at anyone painted out or behind a spawn shield.
 * - Losing sight: go to where they were last seen for a few seconds (chase).
 * - No goal of any kind (chase, approach, flank included) lies inside the enemy base (`TeamGoals.keepOut` from
 *   their spawns), so no level hangs around anyone's spawn.
 * - Paint: refill (R) when low and nobody is in sight; while refilling under fire, back off towards home.
 * - Splatted from out of view: turn towards where it came from.
 *
 * Tuning numbers are in `BRAIN` (constants.ts).
 */

export type BotMode = 'push' | 'guard' | 'engage' | 'chase' | 'refill';
export type GoalKind =
  | 'none'
  | 'lane'
  | 'attack'
  | 'guard'
  | 'chase'
  | 'approach'
  | 'retreat'
  | 'flank'
  | 'pickup'
  // Capture the Flag (botFlag.ts): grab the other team's flag, carry it home, return their own, stop its carrier,
  // escort a team-mate carrying, defend a spot near their own flag.
  | 'grab'
  | 'carry'
  | 'return'
  | 'stop'
  | 'escort'
  | 'defend'
  // Hide-and-Seek (hideBots.ts): a place to check, a spot to hide in.
  | 'search'
  | 'hide';

/** An enemy the bot can see this decision (in its view cone, in range, nothing in between). */
export interface SeenEnemy {
  index: number;
  x: number;
  y: number;
  z: number;
  /** Ground velocity (m/s), for leading. */
  vx: number;
  vz: number;
  /** Its current body height (m, feet to top: lower while crouched or sliding). */
  h: number;
  /** False while painted out or shielded: never aimed at. */
  targetable: boolean;
}

export interface BrainInput {
  time: number;
  /** Feet position and facing (yaw 0 looks down -z, like the player's camera). */
  x: number;
  y: number;
  z: number;
  shots: number;
  tankSize: number;
  reloading: boolean;
  seen: readonly SeenEnemy[];
  /** How many entries of `seen` are valid (the array is reused). */
  seenCount: number;
  /** Where the latest splat on this bot came from, and when (-Infinity if never). */
  hitX: number;
  hitZ: number;
  hitTime: number;
}

export interface BrainConfig {
  lowPaint: number;
  minRange: number;
  chaseTime: number;
  muzzleSpeed: number;
  gravity: number;
  /** Share of the target's current height a bot aims at (chest), and the height above its feet it fires from. */
  aimShare: number;
  fireHeight: number;
}

export interface BotDecision {
  mode: BotMode;
  /** Stand (and strafe) instead of walking the path to the goal. */
  hold: boolean;
  /** -1 left, 0 still, 1 right, relative to the target, while holding. */
  strafe: number;
  /** Step back from a target that is too close. */
  backOff: boolean;
  fire: boolean;
  reload: boolean;
  /** Point to aim the blaster at (already led and raised for drop), when `hasAim`. */
  hasAim: boolean;
  aimX: number;
  aimY: number;
  aimZ: number;
  /** Extra aim error this decision (radians, yaw and pitch). */
  errYaw: number;
  errPitch: number;
  /** Point to look at when not aiming (a guard watching the enemy side, a turn towards a splat). */
  hasLook: boolean;
  lookX: number;
  lookZ: number;
}

export interface BotMemory {
  role: 'attacker' | 'guard';
  mode: BotMode;
  goalKind: GoalKind;
  goalX: number;
  goalY: number;
  goalZ: number;
  /** Changes whenever the goal does: the bot asks for a new path when it sees a new serial. */
  goalSerial: number;
  lane: number;
  holdUntil: number;
  target: number;
  targetSince: number;
  lastSeenX: number;
  lastSeenY: number;
  lastSeenZ: number;
  lastSeenTime: number;
  /** Where the enemy being approached was when the approach goal was set (the goal itself may be moved out of
   *  their base). */
  approachX: number;
  approachZ: number;
  strafe: number;
  nextWobble: number;
  errYaw: number;
  errPitch: number;
  /** Capture the Flag: went through its lane point on the way to the enemy flag (reset on respawn). */
  flagLaneDone: boolean;
  out: BotDecision;
}

export function createMemory(): BotMemory {
  return {
    role: 'attacker',
    mode: 'push',
    goalKind: 'none',
    goalX: 0,
    goalY: 0,
    goalZ: 0,
    goalSerial: 0,
    lane: 0,
    holdUntil: 0,
    target: -1,
    targetSince: 0,
    lastSeenX: 0,
    lastSeenY: 0,
    lastSeenZ: 0,
    lastSeenTime: -Infinity,
    approachX: 0,
    approachZ: 0,
    strafe: 0,
    nextWobble: 0,
    errYaw: 0,
    errPitch: 0,
    flagLaneDone: false,
    out: {
      mode: 'push',
      hold: false,
      strafe: 0,
      backOff: false,
      fire: false,
      reload: false,
      hasAim: false,
      aimX: 0,
      aimY: 0,
      aimZ: 0,
      errYaw: 0,
      errPitch: 0,
      hasLook: false,
      lookX: 0,
      lookZ: 0,
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Small pure helpers
// ---------------------------------------------------------------------------------------------

/** Yaw that faces along (dx, dz), in the camera convention (0 looks down -z, PI/2 down -x). */
export const yawToward = (dx: number, dz: number) => Math.atan2(-dx, -dz);

/** Wraps an angle into (-PI, PI]. */
export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Turns `from` towards `to` by at most `maxStep` radians. */
export function turnToward(from: number, to: number, maxStep: number): number {
  const d = wrapAngle(to - from);
  return Math.abs(d) <= maxStep ? to : from + Math.sign(d) * maxStep;
}

/** Whether (tx, tz) is within `range` of (x, z) and inside the view cone of half-angle `cone` around `yaw`. */
export function inViewCone(x: number, z: number, yaw: number, tx: number, tz: number, range: number, cone: number): boolean {
  const dx = tx - x;
  const dz = tz - z;
  const d = Math.hypot(dx, dz);
  if (d > range) return false;
  if (d < 1e-6) return true;
  return Math.abs(wrapAngle(yawToward(dx, dz) - yaw)) <= cone;
}

/**
 * Where to aim a paintball (speed `speed`, falling at `gravity`) fired from `from` at a target at `to` moving at
 * (vx, vz): ahead of it by `lead` of its motion during the flight (0 = where it is now), and raised by the drop.
 */
export function aimPoint(
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
  vx: number,
  vz: number,
  speed: number,
  gravity: number,
  lead: number,
  out: { x: number; y: number; z: number },
): { x: number; y: number; z: number } {
  let t = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) / speed;
  let px = to.x + vx * t * lead;
  let pz = to.z + vz * t * lead;
  // One refinement: the flight to the led point takes a little longer or shorter.
  t = Math.hypot(px - from.x, to.y - from.y, pz - from.z) / speed;
  px = to.x + vx * t * lead;
  pz = to.z + vz * t * lead;
  out.x = px;
  out.y = to.y + 0.5 * gravity * t * t;
  out.z = pz;
  return out;
}

const pick = <T>(list: readonly T[], rand: () => number): T | undefined => (list.length ? list[Math.floor(rand() * list.length) % list.length] : undefined);

const kept = { x: 0, z: 0 };

/** Sets a goal that may follow an enemy anywhere (chase, approach, flank), moved out of the enemy base first. */
function setOpenGoal(m: BotMemory, goals: TeamGoals, kind: GoalKind, x: number, y: number, z: number) {
  kept.x = x;
  kept.z = z;
  keepOutOfBase(goals, kept);
  setGoal(m, kind, { x: kept.x, y, z: kept.z });
}

export function setGoal(m: BotMemory, kind: GoalKind, p: readonly number[] | { x: number; y: number; z: number }) {
  m.goalKind = kind;
  if (Array.isArray(p)) {
    m.goalX = p[0];
    m.goalY = p[1];
    m.goalZ = p[2];
  } else {
    const q = p as { x: number; y: number; z: number };
    m.goalX = q.x;
    m.goalY = q.y;
    m.goalZ = q.z;
  }
  m.goalSerial++;
}

/**
 * Step 2.6: walk over to an item lying in the arena (botGear.ts decides which). Like any goal it is dropped as soon as
 * an enemy shows up, and once there (item taken or not) the bot moves straight on to its next goal.
 */
/** How close counts as reaching a goal of this kind: an item must be walked right over to be taken. */
export function arriveRadiusFor(kind: GoalKind): number {
  if (kind === 'pickup') return Math.min(GEAR.botPickupArrive, GEAR.pickupRadius);
  // Capture the Flag: a flag must be walked right into (grab, return), and home right onto the pad.
  if (kind === 'grab' || kind === 'return') return Math.min(BRAIN.flagArrive, CTF.grabRadius);
  if (kind === 'carry') return Math.min(BRAIN.flagArrive, CTF.captureRadius);
  if (kind === 'stop' || kind === 'search') return BRAIN.chaseReach;
  // Hide-and-Seek: right into the corner.
  if (kind === 'hide') return BRAIN.flagArrive;
  return BRAIN.arriveRadius;
}

/** Flag goals other than the grab trip itself. */
const FLAG_ERRANDS: ReadonlySet<GoalKind> = new Set<GoalKind>(['carry', 'return', 'stop', 'escort', 'defend']);

/**
 * Capture the Flag: heads for the flag goal (botFlag.ts), first through its lane point when the enemy flag is far
 * (so attackers come by different routes); a new goal (and path) only when the kind changes or the point moved
 * more than `CTF.replan`.
 */
function followFlag(m: BotMemory, goals: TeamGoals, flag: FlagGoal, x: number, z: number, t: number, rand: () => number): void {
  // On the way to an item (Bots.tsx chose it while the flag goal allowed a detour): keep going until it is reached.
  if (m.goalKind === 'pickup' && flag.detour && Math.hypot(m.goalX - x, m.goalZ - z) >= arriveRadiusFor('pickup')) {
    m.mode = 'push';
    return;
  }
  let kind: GoalKind = flag.kind;
  let gx = flag.x;
  let gy = flag.y;
  let gz = flag.z;
  // A new trip for the enemy flag after another flag errand (it was captured, returned or went home meanwhile): by
  // a lane again when it is far.
  if (kind === 'grab' && FLAG_ERRANDS.has(m.goalKind)) m.flagLaneDone = false;
  if (kind === 'grab' && !m.flagLaneDone) {
    const lane = goals.lanes[m.lane];
    if (!lane || Math.hypot(flag.x - x, flag.z - z) <= CTF.laneFirst || Math.hypot(lane[0] - x, lane[2] - z) < BRAIN.arriveRadius * 2) m.flagLaneDone = true;
    else {
      kind = 'lane';
      [gx, gy, gz] = lane;
    }
  }
  if (m.goalKind !== kind || Math.hypot(m.goalX - gx, m.goalZ - gz) > CTF.replan) {
    setGoal(m, kind, { x: gx, y: gy, z: gz });
    m.holdUntil = kind === 'defend' ? t + BRAIN.guardHoldMin + rand() * BRAIN.guardHoldRandom : t;
  }
  m.mode = kind === 'defend' ? 'guard' : 'push';
}

export function goForItem(m: BotMemory, x: number, y: number, z: number, time: number): void {
  setGoal(m, 'pickup', { x, y, z });
  m.holdUntil = time;
}

/** Picks the next place to go when the current goal is done (or on respawn / when stuck). */
export function nextGoal(m: BotMemory, goals: TeamGoals, time: number, rand: () => number): void {
  if (m.role === 'guard' && goals.guard.length) {
    setGoal(m, 'guard', pick(goals.guard, rand)!);
    m.mode = 'guard';
    m.holdUntil = time + BRAIN.guardHoldMin + rand() * BRAIN.guardHoldRandom;
    return;
  }
  m.mode = 'push';
  const laneAttack = goals.attack.filter((_, i) => goals.attackLane[i] === m.lane);
  if (m.goalKind === 'lane' && (laneAttack.length || goals.attack.length)) {
    // Through the lane: on into the enemy half along it.
    setGoal(m, 'attack', pick(laneAttack.length ? laneAttack : goals.attack, rand)!);
    m.holdUntil = time + BRAIN.attackHoldMin + rand() * BRAIN.attackHoldRandom;
    return;
  }
  if (m.goalKind === 'attack' && rand() < BRAIN.roamChance && goals.attack.length) {
    // Roam the enemy half.
    const i = Math.floor(rand() * goals.attack.length) % goals.attack.length;
    m.lane = goals.attackLane[i];
    setGoal(m, 'attack', goals.attack[i]);
    m.holdUntil = time + BRAIN.attackHoldMin + rand() * BRAIN.attackHoldRandom;
    return;
  }
  // Start a push down a (usually different) lane.
  if (goals.lanes.length) {
    if (goals.lanes.length > 1 && m.goalKind !== 'none') m.lane = (m.lane + 1 + Math.floor(rand() * (goals.lanes.length - 1))) % goals.lanes.length;
    else m.lane = Math.min(m.lane, goals.lanes.length - 1);
    setGoal(m, 'lane', goals.lanes[m.lane]);
  } else setGoal(m, 'lane', goals.enemyHome);
  m.holdUntil = time;
}

/** Fresh start after (re)spawning: a role from the level's guard chance, a random lane, no target. */
export function resetBrain(m: BotMemory, goals: TeamGoals, level: BotLevel, time: number, rand: () => number): void {
  m.role = rand() < level.guardChance ? 'guard' : 'attacker';
  m.lane = goals.lanes.length ? Math.floor(rand() * goals.lanes.length) % goals.lanes.length : 0;
  m.goalKind = 'none';
  m.target = -1;
  m.lastSeenTime = -Infinity;
  m.strafe = 0;
  m.flagLaneDone = false;
  nextGoal(m, goals, time, rand);
}

/** No progress for a while: attackers try a different lane, guards a different spot. */
export function onStuck(m: BotMemory, goals: TeamGoals, time: number, rand: () => number): void {
  m.target = -1;
  m.lastSeenTime = -Infinity;
  // Any kind other than 'none', 'lane' or 'attack' makes nextGoal start a push down another lane.
  m.goalKind = m.role === 'guard' ? 'none' : 'retreat';
  nextGoal(m, goals, time, rand);
}

// ---------------------------------------------------------------------------------------------
// Thinking
// ---------------------------------------------------------------------------------------------

const scratchFrom = { x: 0, y: 0, z: 0 };
const scratchTo = { x: 0, y: 0, z: 0 };
const scratchAim = { x: 0, y: 0, z: 0 };

/**
 * One decision. `flag` (Capture the Flag only, from botFlag.ts): the flag goal this decision; urgent ones are walked
 * even while trading paint, and flag goals replace the lanes, push points and guard spots.
 */
export function think(m: BotMemory, inp: BrainInput, goals: TeamGoals, level: BotLevel, cfg: BrainConfig, rand: () => number, flag: FlagGoal | null = null): BotDecision {
  const flagOn = !!flag?.active;
  const flagRush = flagOn && flag!.urgent;
  const o = m.out;
  o.hold = false;
  o.backOff = false;
  o.fire = false;
  o.reload = false;
  o.hasAim = false;
  o.hasLook = false;
  const t = inp.time;

  // Target: keep the current one while visible, unless someone else is much closer; never a painted-out or shielded one.
  let best = -1;
  let bestD = Infinity;
  let current = -1;
  let currentD = Infinity;
  let lostTargetVisibleButUntargetable = false;
  for (let k = 0; k < inp.seenCount; k++) {
    const e = inp.seen[k];
    const d = Math.hypot(e.x - inp.x, e.z - inp.z);
    if (!e.targetable) {
      if (e.index === m.target) lostTargetVisibleButUntargetable = true;
      continue;
    }
    if (e.index === m.target) {
      current = k;
      currentD = d;
    }
    if (d < bestD) {
      best = k;
      bestD = d;
    }
  }
  const chosen = current >= 0 && !(bestD < currentD * BRAIN.switchTargetRatio) ? current : best;
  if (lostTargetVisibleButUntargetable && chosen < 0) {
    // They got painted out (or respawned behind a shield): nothing to chase.
    m.target = -1;
    m.lastSeenTime = -Infinity;
  }

  if (chosen >= 0) {
    const e = inp.seen[chosen];
    const d = chosen === current ? currentD : bestD;
    if (e.index !== m.target) {
      m.target = e.index;
      m.targetSince = t;
      m.nextWobble = t; // fresh aim error for a fresh target
      // Flank a far target now and then instead of trading paint head-on (not while on an urgent flag errand).
      if (!flagRush && d > BRAIN.flankMinRange && rand() < level.flankChance) {
        const dx = (e.x - inp.x) / d;
        const dz = (e.z - inp.z) / d;
        const side = rand() < 0.5 ? -1 : 1;
        const along = d * BRAIN.flankAlong;
        const off = side * BRAIN.flankOffset;
        setOpenGoal(m, goals, 'flank', inp.x + dx * along - dz * off, e.y, inp.z + dz * along + dx * off);
      }
    }
    m.lastSeenX = e.x;
    m.lastSeenY = e.y;
    m.lastSeenZ = e.z;
    m.lastSeenTime = t;
    m.mode = 'engage';
    if (t >= m.nextWobble) {
      m.errYaw = (rand() * 2 - 1) * level.aimError;
      m.errPitch = (rand() * 2 - 1) * level.aimError * BRAIN.pitchErrorShare;
      m.nextWobble = t + BRAIN.wobbleMin + rand() * BRAIN.wobbleRandom;
    }
    scratchFrom.x = inp.x;
    scratchFrom.y = inp.y + cfg.fireHeight;
    scratchFrom.z = inp.z;
    scratchTo.x = e.x;
    scratchTo.y = e.y + e.h * cfg.aimShare;
    scratchTo.z = e.z;
    aimPoint(scratchFrom, scratchTo, e.vx, e.vz, cfg.muzzleSpeed, cfg.gravity, level.lead, scratchAim);
    o.hasAim = true;
    o.aimX = scratchAim.x;
    o.aimY = scratchAim.y;
    o.aimZ = scratchAim.z;
    o.errYaw = m.errYaw;
    o.errPitch = m.errPitch;
    o.fire = t - m.targetSince >= level.reaction && inp.shots > 0 && !inp.reloading;
    if (flagRush && !inp.reloading) {
      // Capture the Flag: keep going (grab, carry home, return, stop the carrier), firing on the way.
      followFlag(m, goals, flag!, inp.x, inp.z, t, rand);
      m.mode = 'engage';
    } else if (inp.reloading) {
      // Refilling with someone in sight: back off towards home.
      m.mode = 'refill';
      if (m.goalKind !== 'retreat') {
        // Free-for-All has no home: straight away from whoever is in sight.
        const hx = goals.retreatAway ? inp.x - e.x : goals.home[0] - inp.x;
        const hz = goals.retreatAway ? inp.z - e.z : goals.home[2] - inp.z;
        const hl = Math.hypot(hx, hz) || 1;
        setGoal(m, 'retreat', { x: inp.x + (hx / hl) * BRAIN.retreatDistance, y: inp.y, z: inp.z + (hz / hl) * BRAIN.retreatDistance });
      }
    } else if (m.goalKind === 'flank' && Math.hypot(m.goalX - inp.x, m.goalZ - inp.z) > BRAIN.flankReach) {
      // Keep walking the flank while firing.
    } else if (d > level.viewRange * BRAIN.holdRangeShare) {
      // Far away: close in (a new path only when they moved on; never into their base).
      if (m.goalKind !== 'approach' || Math.hypot(m.approachX - e.x, m.approachZ - e.z) > BRAIN.reapproachDistance) {
        m.approachX = e.x;
        m.approachZ = e.z;
        setOpenGoal(m, goals, 'approach', e.x, e.y, e.z);
      }
    } else {
      o.hold = true;
      o.backOff = d < cfg.minRange;
      if (rand() < level.strafeChance) m.strafe = rand() < 0.5 ? -1 : 1;
      else if (rand() < level.strafeChance * BRAIN.strafeStopShare) m.strafe = 0;
      o.strafe = m.strafe;
    }
    o.mode = m.mode;
    return o;
  }

  // Lost sight: chase to the last place they were seen for a while (not while on an urgent flag errand).
  m.strafe = 0;
  if (m.target >= 0 && t - m.lastSeenTime < cfg.chaseTime && !flagRush) {
    m.mode = 'chase';
    if (m.goalKind !== 'chase') setOpenGoal(m, goals, 'chase', m.lastSeenX, m.lastSeenY, m.lastSeenZ);
    if (Math.hypot(m.goalX - inp.x, m.goalZ - inp.z) < BRAIN.chaseReach) {
      m.target = -1;
      m.goalKind = 'none';
      if (flagOn) followFlag(m, goals, flag!, inp.x, inp.z, t, rand);
      else nextGoal(m, goals, t, rand);
    }
  } else if (flagOn) {
    m.target = -1;
    followFlag(m, goals, flag!, inp.x, inp.z, t, rand);
  } else if (m.target >= 0 || m.mode === 'engage' || m.mode === 'chase' || m.goalKind === 'approach' || m.goalKind === 'flank' || m.goalKind === 'retreat') {
    m.target = -1;
    m.goalKind = m.role === 'guard' ? 'none' : 'attack';
    nextGoal(m, goals, t, rand);
  }

  // Refill when low and nobody is around.
  if (inp.shots <= cfg.lowPaint && inp.shots < inp.tankSize && !inp.reloading) o.reload = true;
  if (inp.reloading || o.reload) m.mode = 'refill';
  else if (m.mode === 'refill') m.mode = (m.role === 'guard' && goals.guard.length > 0) || m.goalKind === 'defend' ? 'guard' : 'push';

  // Splatted from out of view: turn towards it.
  if (t - inp.hitTime < BRAIN.awareTime) {
    o.hasLook = true;
    o.lookX = inp.hitX;
    o.lookZ = inp.hitZ;
  }

  // Goal reached (and held long enough): on to the next.
  const arrived = Math.hypot(m.goalX - inp.x, m.goalZ - inp.z) < arriveRadiusFor(m.goalKind);
  if (flagOn) {
    // Capture the Flag: the next decision picks the next flag goal; a defend spot (or home, waiting for their own
    // flag) is held, watching the enemy side, and a defender moves on to another spot after its hold.
    if (arrived && flag!.hold && m.mode !== 'chase') {
      o.hold = true;
      if (!o.hasLook) {
        o.hasLook = true;
        o.lookX = goals.enemyHome[0];
        o.lookZ = goals.enemyHome[2];
      }
      if (m.goalKind === 'defend' && t >= m.holdUntil) m.lane = (m.lane + 1) % Math.max(1, goals.lanes.length);
    }
  } else if (m.goalKind === 'none') nextGoal(m, goals, t, rand);
  else if (arrived && m.mode !== 'chase') {
    if (t >= m.holdUntil) nextGoal(m, goals, t, rand);
    else {
      o.hold = true;
      if (!o.hasLook) {
        // Waiting at a spot: watch the enemy side (Free-for-All: where a rival was last seen, else the middle).
        o.hasLook = true;
        const recent = goals.retreatAway && t - m.lastSeenTime < BRAIN.ffaWatchMemory;
        o.lookX = recent ? m.lastSeenX : goals.enemyHome[0];
        o.lookZ = recent ? m.lastSeenZ : goals.enemyHome[2];
      }
    }
  }
  o.strafe = 0;
  o.mode = m.mode;
  return o;
}
