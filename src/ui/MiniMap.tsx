import { useLayoutEffect, useRef } from 'react';
import { miniMapScreen } from '../game/minimap/miniMapScreen';
import { miniMapChoices, type MiniMapOptions } from '../game/minimap/miniMapOptions';
import { useGameStore, type GameState, type MatchMode } from '../state/gameStore';
import { Choice } from './StartScreen';

/** Whether this device's HUD has a mini-map right now: never over the cover on a seeker's eyes. */
export const miniMapShown = (s: Pick<GameState, 'mode' | 'miniMap' | 'roundMiniMap' | 'hide'>): boolean =>
  s.mode === 'practice' ? s.miniMap.on : s.roundMiniMap.on && !(s.hide?.phase === 'hide' && s.hide.role === 'seeker');

/**
 * The mini-map in the top right corner (HUD): an empty canvas and the name of the level; MiniMapFeed draws on it. While it
 * shows, `html.mini-map` makes the rest of the HUD leave the corner free (styles.css); on touch screens its place comes from
 * `withMiniMap` (touchLayout.ts).
 */
export function MiniMap() {
  const on = useGameStore(miniMapShown);
  const canvas = useRef<HTMLCanvasElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!on) return;
    miniMapScreen.canvas = canvas.current;
    miniMapScreen.label = label.current;
    document.documentElement.classList.add('mini-map');
    return () => {
      miniMapScreen.canvas = miniMapScreen.label = null;
      document.documentElement.classList.remove('mini-map');
    };
  }, [on]);
  if (!on) return null;
  return (
    <div className="mini-map-card" data-testid="mini-map" aria-hidden>
      <canvas ref={canvas} />
      <span ref={label} className="mini-map-level" />
    </div>
  );
}

const ON_OFF = [
  { id: 'on', name: 'On' },
  { id: 'off', name: 'Off' },
] as const;

/** The mini-map choices for the next round: the host's in the lobby, or the start screen's (`practice`: only on or off). */
export function MiniMapChoices({ mode, value, practice = false, onChange }: { mode: MatchMode; value: MiniMapOptions; practice?: boolean; onChange: (change: Partial<MiniMapOptions>) => void }) {
  const can = practice ? { mates: false, foes: false } : miniMapChoices(mode);
  const row = (key: keyof MiniMapOptions, label: string) => (
    <div data-mini={key}>
      <Choice<'on' | 'off'> label={label} options={[...ON_OFF]} value={value[key] ? 'on' : 'off'} onPick={(v) => onChange({ [key]: v === 'on' })} />
    </div>
  );
  return (
    <div className="mini-map-choices" data-testid="mini-map-choices">
      {row('on', 'Mini-map')}
      {value.on && can.mates && row('mates', 'Show teammates')}
      {value.on && can.foes && row('foes', 'Show opponents')}
      {value.on && !practice && mode === 'hide' && <p className="hint">Nobody shows on the map in Hide-and-Seek.</p>}
    </div>
  );
}
