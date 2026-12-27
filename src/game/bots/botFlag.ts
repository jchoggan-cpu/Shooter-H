import { CTF } from '../../config/constants';
import type { FlagState } from '../match/flagState';
import type { TeamId } from '../match/teams';
import { keepOutOfBase, type TeamGoals } from './botGoals';

/**
 * Capture the Flag bots (pure): each bot's role and, every decision, where it should be going. The brain
 * (botBrain.ts `think`) follows the goal: urgent goals are walked even while trading paint (firing on the way),
 * the others give way to a fight like any push or guard goal.
 *
 * In order of importance:
 * - Carrying the other team's flag: home to capture (waiting there if their own flag is away), or first to their own
 *   flag lying near, since touching it sends it home.
 * - Their own flag lying on the ground: defenders, and anyone within `CTF.returnRange`, run to touch it (return).
 * - Their own flag carried off: defenders, and anyone within `CTF.chaseRange` of the carrier, chase the carrier.
 * - Attackers: to the other team's flag (at its base or dropped) to grab it; when a team-mate carries it, escort
 *   the carrier.
 * - Defenders (and attackers with nothing better): hold spots `CTF.defendDistance` from their flag towards the enemy.
 *
 * Goals that stay a while (escort, defend) are kept out of the enemy base like every other goal (`keepOutOfBase`),
 * so nobody camps a spawn; grabbing the flag from its base, chasing the carrier and returning a flag are trips that
 * end the moment the flag moves.
 */
export type FlagRole = 'attacker' | 'defender';
export type FlagGoalKind = 'grab' | 'carry' | 'return' | 'stop' | 'escort' | 'defend';

export interface FlagGoal {
  active: boolean;
  kind: FlagGoalKind;
  x: number;
  y: number;
  z: number;
  /** Walk it even while trading paint (fire on the way). */
  urgent: boolean;
  /** Once there, stand and watch the enemy side (a defend spot; home while their own flag is away). */
  hold: boolean;
}

export const freshFlagGoal = (): FlagGoal => ({ active: false, kind: 'defend', x: 0, y: 0, z: 0, urgent: false, hold: false });

/**
 * Roles for a line-up: on each team, the paint-bots in roster order, one in three (at least one when a team has two
 * or more bots) defends, the rest attack. People (`isPlayer`) play as they like; they get 'attacker'.
 */
export function flagRoles(roster: readonly { team: TeamId; isPlayer: boolean }[]): FlagRole[] {
  const roles: FlagRole[] = roster.map(() => 'attacker');
  for (const team of ['pink', 'teal'] as const) {
    const bots = roster.map((r, i) => (r.team === team && !r.isPlayer ? i : -1)).filter((i) => i >= 0);
    const defenders = bots.length >= 2 ? Math.max(1, Math.round(bots.length / 3)) : 0;
    // Every other bot from the second one, so a team's first bot always attacks.
    for (let k = 0, made = 0; k < bots.length && made < defenders; k++)
      if (k % 2 === 1) {
        roles[bots[k]] = 'defender';
        made++;
      }
  }
  return roles;
}

/** What one bot knows about the flags this decision. */
export interface FlagView {
  index: number;
  team: TeamId;
  role: FlagRole;
  /** Feet. */
  x: number;
  z: number;
  own: Readonly<FlagState>;
  enemy: Readonly<FlagState>;
  /** Which of the `slots` defend spots to use (the bot's lane number, changed after each hold). */
  slot: number;
  slots: number;
}

const kept = { x: 0, z: 0 };

function set(out: FlagGoal, kind: FlagGoalKind, x: number, y: number, z: number, urgent: boolean, hold: boolean): FlagGoal {
  out.active = true;
  out.kind = kind;
  out.x = x;
  out.y = y;
  out.z = z;
  out.urgent = urgent;
  out.hold = hold;
  return out;
}

/** A goal that stays a while: moved out of the enemy base. */
function setKept(out: FlagGoal, goals: Pick<TeamGoals, 'keepOut' | 'enemySpawns'>, kind: FlagGoalKind, x: number, y: number, z: number, hold: boolean): FlagGoal {
  kept.x = x;
  kept.z = z;
  keepOutOfBase(goals, kept);
  return set(out, kind, kept.x, y, kept.z, false, hold);
}

/** A defend spot: from the flag's home towards the enemy flag's home, turned aside by the slot. */
export function defendSpot(own: Readonly<FlagState>, enemy: Readonly<FlagState>, slot: number, slots: number, out: { x: number; z: number }): { x: number; z: number } {
  const ax = enemy.homeX - own.homeX;
  const az = enemy.homeZ - own.homeZ;
  const len = Math.hypot(ax, az) || 1;
  const n = Math.max(1, slots);
  // Spread over ±0.9 rad either side of the line to the enemy.
  const turn = n === 1 ? 0 : -0.9 + (1.8 * (((slot % n) + n) % n)) / (n - 1);
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const fx = ax / len;
  const fz = az / len;
  out.x = own.homeX + (fx * c - fz * s) * CTF.defendDistance;
  out.z = own.homeZ + (fx * s + fz * c) * CTF.defendDistance;
  return out;
}

const spot = { x: 0, z: 0 };

/** Where this bot should go now in Capture the Flag (written into `out`, which is returned). */
export function chooseFlagGoal(v: FlagView, goals: Pick<TeamGoals, 'keepOut' | 'enemySpawns'>, out: FlagGoal): FlagGoal {
  const { own, enemy } = v;
  const dist = (x: number, z: number) => Math.hypot(x - v.x, z - v.z);
  const defender = v.role === 'defender';
  if (enemy.status === 'carried' && enemy.carrier === v.index) {
    // Carrying: their own flag lying near is touched first (it goes home), else home, waiting there if it is away.
    if (own.status === 'dropped' && dist(own.x, own.z) <= CTF.returnRange) return set(out, 'return', own.x, own.y, own.z, true, false);
    return set(out, 'carry', own.homeX, own.homeY, own.homeZ, true, own.status !== 'home');
  }
  if (own.status === 'dropped' && (defender || dist(own.x, own.z) <= CTF.returnRange)) return set(out, 'return', own.x, own.y, own.z, true, false);
  if (own.status === 'carried' && (defender || dist(own.x, own.z) <= CTF.chaseRange)) return set(out, 'stop', own.x, own.y, own.z, true, false);
  if (!defender) {
    if (enemy.status !== 'carried') return set(out, 'grab', enemy.x, enemy.y, enemy.z, true, false);
    // A team-mate has it: go along with the carrier.
    return setKept(out, goals, 'escort', enemy.x, enemy.y, enemy.z, false);
  }
  defendSpot(own, enemy, v.slot, v.slots, spot);
  return setKept(out, goals, 'defend', spot.x, own.homeY, spot.z, true);
}
