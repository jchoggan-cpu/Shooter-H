import { getMap } from './maps';

/** What the gate looks at: the map in use, and the map whose props (map.detail) stand (null: none yet). */
export interface SceneGate {
  mapId: string;
  builtMap: string | null;
}

/**
 * Whether a round may run on this map: at once on a map without detailed props; else once their plain versions are
 * drawn and met by paint and sight (their colliders block from the start, so nobody should play before they show).
 */
export const sceneReady = (s: SceneGate): boolean => s.builtMap === s.mapId || !getMap(s.mapId).detail;

/** How long (ms) props may be built this frame: long while a round waits for them (only a card shows), short in play. */
export function buildBudget(o: { ready: boolean; round: boolean; running: boolean }, ms: { wait: number; menu: number; play: number }): number {
  if (o.round && !o.ready) return ms.wait;
  return o.running ? ms.play : ms.menu;
}

/** Calls `then` once, as soon as `ready()` holds (now, or after a change `subscribe` tells of); returns how to call it off. */
export function onceReady(ready: () => boolean, subscribe: (f: () => void) => () => void, then: () => void): () => void {
  if (ready()) {
    then();
    return () => {};
  }
  let off: (() => void) | null = subscribe(() => {
    if (!off || !ready()) return;
    off();
    off = null;
    then();
  });
  return () => {
    off?.();
    off = null;
  };
}
