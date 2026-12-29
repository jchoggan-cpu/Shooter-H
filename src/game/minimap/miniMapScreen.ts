import type { MapFrame } from './draw';

/** Where the HUD's mini-map (ui/MiniMap.tsx) and what draws it (MiniMapFeed.tsx, in the 3D scene) meet. */
export const miniMapScreen: { canvas: HTMLCanvasElement | null; label: HTMLElement | null; frame: MapFrame | null; level: number } = { canvas: null, label: null, frame: null, level: 0 };
