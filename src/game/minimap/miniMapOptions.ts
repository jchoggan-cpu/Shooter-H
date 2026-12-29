import type { MatchMode } from '../../state/gameStore';

/**
 * The mini-map choice for a round (pure): whether everyone has a map, and whether team-mates and opponents show on it.
 * The host picks it (or the start screen on one device); it is the same for everyone in the round and travels with the
 * lobby and the round start.
 */
export interface MiniMapOptions {
  on: boolean;
  mates: boolean;
  foes: boolean;
}

export const defaultMiniMap = (): MiniMapOptions => ({ on: true, mates: true, foes: false });

/** Whatever arrived (storage, a message) as a proper choice: anything that isn't true or false takes the default. */
export function cleanMiniMap(raw: unknown): MiniMapOptions {
  const d = defaultMiniMap();
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Record<keyof MiniMapOptions, unknown>>;
  const flag = (k: keyof MiniMapOptions) => (typeof r[k] === 'boolean' ? (r[k] as boolean) : d[k]);
  return { on: flag('on'), mates: flag('mates'), foes: flag('foes') };
}

/** Which of the two "show" choices mean anything in `mode`: Free-for-All has no team-mates, Hide-and-Seek shows nobody. */
export const miniMapChoices = (mode: MatchMode): { mates: boolean; foes: boolean } => ({ mates: mode === 'splat' || mode === 'flag', foes: mode !== 'hide' });

/** The choice in a few words, for guests in the lobby and the get-ready cards. */
export function miniMapLine(mode: MatchMode, raw: MiniMapOptions): string {
  const o = cleanMiniMap(raw);
  if (!o.on) return 'Mini-map off';
  if (mode === 'hide') return 'Mini-map on, but nobody shows on it';
  if (mode === 'ffa') return o.foes ? 'Mini-map on: everyone shows on it' : 'Mini-map on: only you show on it';
  if (o.mates && o.foes) return 'Mini-map on: both teams show on it';
  if (o.mates) return 'Mini-map on: your team shows on it';
  return o.foes ? 'Mini-map on: the other team shows on it' : 'Mini-map on: only you show on it';
}
