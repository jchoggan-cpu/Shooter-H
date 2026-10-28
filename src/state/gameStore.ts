import { create } from 'zustand';

/**
 * Single source of truth for game state that the DOM overlay and the 3D scene both read.
 * Phase 1 only tracks pointer lock; health, ammo and score join in Phase 3.
 */
export interface GameState {
  pointerLocked: boolean;
  /** Set when the browser refused to capture the mouse, so the overlay can explain why. */
  lockRefused: boolean;
  setPointerLocked: (locked: boolean) => void;
  setLockRefused: (refused: boolean) => void;
}

export const useGameStore = create<GameState>()((set) => ({
  pointerLocked: false,
  lockRefused: false,
  setPointerLocked: (pointerLocked) => set(pointerLocked ? { pointerLocked, lockRefused: false } : { pointerLocked }),
  setLockRefused: (lockRefused) => set({ lockRefused }),
}));
