import { create } from 'zustand';
import { PAINT } from '../config/constants';
import { DEFAULT_MAP_ID, getMap } from '../game/world/maps';

/** `?map=<id>` in the URL picks the starting map (handy for sharing and screenshots). */
const initialMapId = getMap(new URLSearchParams(globalThis.location?.search ?? '').get('map') ?? DEFAULT_MAP_ID).id;

/**
 * Single source of truth for game state that the DOM overlay and the 3D scene both read.
 * Only what the HUD shows lives here (paint left, refilling, balloons popped, hit markers); the paint system's
 * per-frame state (paintballs in flight, splats) lives in refs.
 */
export interface GameState {
  pointerLocked: boolean;
  /** Set when the browser refused to capture the mouse, so the overlay can explain why. */
  lockRefused: boolean;
  mapId: string;
  /** Paint shots left in the tank, and whether it is refilling. */
  paintShots: number;
  refilling: boolean;
  balloonsPopped: number;
  /** Counts hits on targets; the crosshair flashes a hit marker each time it changes. */
  hitCount: number;
  setPointerLocked: (locked: boolean) => void;
  setLockRefused: (refused: boolean) => void;
  setMapId: (id: string) => void;
  setTank: (paintShots: number, refilling: boolean) => void;
  /** The paint system's own values, pushed when it mounts. */
  syncPaintHud: (paintShots: number, refilling: boolean, balloonsPopped: number) => void;
  addBalloonPop: () => void;
  addHit: () => void;
}

export const useGameStore = create<GameState>()((set) => ({
  pointerLocked: false,
  lockRefused: false,
  mapId: initialMapId,
  paintShots: PAINT.tankSize,
  refilling: false,
  balloonsPopped: 0,
  hitCount: 0,
  setPointerLocked: (pointerLocked) => set(pointerLocked ? { pointerLocked, lockRefused: false } : { pointerLocked }),
  setLockRefused: (lockRefused) => set({ lockRefused }),
  // A new map starts with a full tank and a fresh balloon count; picking the map already loaded changes nothing
  // (the game keeps running, so the HUD must keep its numbers too).
  setMapId: (id) =>
    set((s) => {
      const mapId = getMap(id).id;
      return mapId === s.mapId ? s : { mapId, paintShots: PAINT.tankSize, refilling: false, balloonsPopped: 0 };
    }),
  syncPaintHud: (paintShots, refilling, balloonsPopped) => set({ paintShots, refilling, balloonsPopped }),
  setTank: (paintShots, refilling) => set({ paintShots, refilling }),
  addBalloonPop: () => set((s) => ({ balloonsPopped: s.balloonsPopped + 1 })),
  addHit: () => set((s) => ({ hitCount: s.hitCount + 1 })),
}));
