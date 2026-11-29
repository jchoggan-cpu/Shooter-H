import { TEAM_COLORS, type BotLevelId } from '../../config/constants';
import type { CharacterId } from '../characters/characters';
import type { GameMap, SpawnPoint, TeamId, Vec3 } from '../world/mapTypes';

export type { TeamId };

export const TEAMS: readonly TeamId[] = ['pink', 'teal'];
export const TEAM_NAMES: Record<TeamId, string> = { pink: 'Pink', teal: 'Teal' };
export const teamColor = (team: TeamId) => TEAM_COLORS[team];
export const otherTeam = (team: TeamId): TeamId => (team === 'pink' ? 'teal' : 'pink');

/** Silly paint-bot names; a match never uses one twice. */
export const BOT_NAMES = [
  'Sir Drips-a-Lot',
  'Bleep Bloop',
  'Captain Smudge',
  'Professor Splotch',
  'Lady Sprinkles',
  'Wobbles',
  'Doodle',
  'Bubbles',
  'Count Splatula',
  'Noodle',
  'Gloopy',
  'Splishy McSplash',
] as const;

/** `count` different names, in a shuffled order (`rand` returns numbers in [0, 1)). */
export function pickBotNames(count: number, rand: () => number = Math.random): string[] {
  if (count > BOT_NAMES.length) throw new Error(`only ${BOT_NAMES.length} bot names`);
  const pool = [...BOT_NAMES];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

/**
 * One player or bot in a match. On one device (and in `buildRoster`) index 0 is the player; in a Step 3b home Wi-Fi
 * game the roster comes from the host's lobby (net/lobby.ts), `isPlayer` marks every person in it and each device
 * plays its own index (`MatchRuntime.me`).
 */
export interface RosterEntry {
  index: number;
  name: string;
  team: TeamId;
  /** A person (this device's player, or in a home Wi-Fi game anyone's), not a paint-bot. */
  isPlayer: boolean;
  /** Splats that paint this one out: the handicap for the player, MATCH.hitsToOut for bots. */
  hitsToOut: number;
  level: BotLevelId;
  /** Step 3b: the character a person picked (home Wi-Fi games; this device's own player uses the store's pick). */
  character?: CharacterId;
  /** Step 3b: the relay client id of the person playing it (-1 or absent for bots and on one device). */
  client?: number;
}

/**
 * Team Splat line-up: `teamSize` a side. The player is on Pink with `teamSize - 1` bot teammates; Teal is all bots.
 * Pink members come first, then Teal.
 */
export function buildRoster(
  teamSize: number,
  opts: { level: BotLevelId; playerHits: number; botHits: number; playerName?: string },
  rand: () => number = Math.random,
): RosterEntry[] {
  const names = pickBotNames(teamSize * 2 - 1, rand);
  const out: RosterEntry[] = [{ index: 0, name: opts.playerName ?? 'You', team: 'pink', isPlayer: true, hitsToOut: opts.playerHits, level: opts.level }];
  for (let i = 1; i < teamSize * 2; i++)
    out.push({ index: i, name: names[i - 1], team: i < teamSize ? 'pink' : 'teal', isPlayer: false, hitsToOut: opts.botHits, level: opts.level });
  return out;
}

/**
 * Friendly fire is off: paint from a team-mate passes straight through. Only the other team's paint counts.
 * (Your own paint never hits you either: it starts inside your own body.)
 */
export const paintCounts = (shooterTeam: TeamId, targetTeam: TeamId) => shooterTeam !== targetTeam;

/** A team's spawn points: the ones marked for it, or, on a map without teams, the south half for Pink and the north for Teal. */
export function teamSpawns(map: GameMap, team: TeamId): SpawnPoint[] {
  if (map.spawnPoints.some((sp) => sp.team)) return map.spawnPoints.filter((sp) => sp.team === team);
  return map.spawnPoints.filter((sp) => (team === 'pink' ? sp.position[2] >= 0 : sp.position[2] < 0));
}

/** Middle of a team's base. */
export function baseCentre(spawns: SpawnPoint[]): Vec3 {
  const n = Math.max(1, spawns.length);
  return [spawns.reduce((a, s) => a + s.position[0], 0) / n, 0, spawns.reduce((a, s) => a + s.position[2], 0) / n];
}

/**
 * Where to come back: the team spawn point farthest from everyone already standing around (so team-mates do not
 * pop out inside each other). `others` are the (x, z) of everyone in play; ties go to the earlier spawn.
 */
export function pickSpawn(spawns: SpawnPoint[], others: readonly { x: number; z: number }[]): SpawnPoint {
  let best = spawns[0];
  let bestD = -1;
  for (const sp of spawns) {
    let d = Infinity;
    for (const o of others) d = Math.min(d, Math.hypot(o.x - sp.position[0], o.z - sp.position[2]));
    // Anyone further than 6 m away is as good as nobody: keep the spawn order then.
    d = Math.min(d, 6);
    if (d > bestD + 1e-9) {
      best = sp;
      bestD = d;
    }
  }
  return best;
}
