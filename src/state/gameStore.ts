import { create } from 'zustand';
import { DEFAULT_MAP_ID, getMap } from '../game/world/maps';

/** `?map=<id>` in the URL picks the starting map (handy for sharing and screenshots). */
const initialMapId = getMap(new URLSearchParams(globalThis.location?.search ?? '').get('map') ?? DEFAULT_MAP_ID).id;

/**
 * Single source of truth for game state that the DOM overlay and the 3D scene both read.
 * Health, ammo and score join in Phase 3.
 */
export interface GameState {
  pointerLocked: boolean;
  /** Set when the browser refused to capture the mouse, so the overlay can explain why. */
  lockRefused: boolean;
  mapId: string;
  setPointerLocked: (locked: boolean) => void;
  setLockRefused: (refused: boolean) => void;
  setMapId: (id: string) => void;
}

export const useGameStore = create<GameState>()((set) => ({
  pointerLocked: false,
  lockRefused: false,
  mapId: initialMapId,
  setPointerLocked: (pointerLocked) => set(pointerLocked ? { pointerLocked, lockRefused: false } : { pointerLocked }),
  setLockRefused: (lockRefused) => set({ lockRefused }),
  setMapId: (id) => set({ mapId: getMap(id).id }),
}));
