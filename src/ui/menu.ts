import { useEffect } from 'react';
import { create } from 'zustand';

/**
 * Which page of the menu shows while nobody is playing: the title (with its action intro the first time), or setting
 * up a round. Hosting and joining have their own screens (Lobby.tsx) and come back to whichever page they left.
 * `?intro=0` skips the intro; a shared invite goes straight to joining. The smoke tests' `?testhooks` opens a plain
 * title without its 3D scene (`?intro` brings it back), since they run on a processor pretending to be a graphics card.
 */
export type MenuPage = 'title' | 'setup';
export type MenuPanel = 'help' | 'settings' | null;

const params = new URLSearchParams(globalThis.location?.search ?? '');
export const hooks = typeof __SPLAT_TESTHOOKS__ !== 'undefined' && __SPLAT_TESTHOOKS__ && params.has('testhooks');
/** The title is drawn without its 3D scene. */
export const plainTitle = hooks && !params.has('intro');

/** They asked their device for less motion: no film, a still camera, nobody leaping about unasked. */
export const calmDown = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

interface MenuState {
  page: MenuPage;
  panel: MenuPanel;
  /** The intro has played (or was skipped): the title shows its frozen moment at once. */
  introDone: boolean;
  /** Setting up begins with picking a character. */
  pickFirst: boolean;
  /** Someone has gone past the title: the map behind the menus starts loading. */
  wantsMap: boolean;
  /** A full page covers the map: it only ticks over behind it (Game.tsx), leaving the graphics card to the page. */
  covered: number;
  show: (page: MenuPage, opts?: { pickFirst?: boolean }) => void;
  open: (panel: MenuPanel) => void;
}

export const useMenu = create<MenuState>()((set) => ({
  // `?setup` opens the setup page at once (the smoke tests); `?lineup` shows on it (screenshots, comparing sizes).
  page: params.has('setup') || params.has('lineup') ? 'setup' : 'title',
  panel: null,
  introDone: params.get('intro') === '0' || plainTitle || params.has('room') || params.has('join') || calmDown,
  pickFirst: false,
  wantsMap: plainTitle || params.has('setup') || params.has('lineup'),
  covered: 0,
  show: (page, opts) => set((s) => ({ page, panel: null, pickFirst: !!opts?.pickFirst, wantsMap: s.wantsMap || page === 'setup' })),
  open: (panel) => set({ panel }),
}));

/** For a page that hides everything behind it. */
export function useCoversMap(): void {
  useEffect(() => {
    useMenu.setState((s) => ({ covered: s.covered + 1 }));
    return () => useMenu.setState((s) => ({ covered: s.covered - 1 }));
  }, []);
}
