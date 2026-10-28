/** World units are metres. Tuned values live here so gameplay tweaks never touch component code. */
export const PHYSICS = {
  gravity: [0, -20, 0] as [number, number, number], // stronger than Earth's for snappy, game-like jumps
  timeStep: 1 / 60,
} as const;

export const PLAYER = {
  eyeHeight: 1.7,
  /** Standing collision size; the Phase 2 capsule uses these too. */
  height: 1.8,
  radius: 0.4,
} as const;

export const LOOK = {
  /** Radians of rotation per pixel of mouse movement. */
  sensitivity: 0.002,
  /** Just shy of straight up/down so the camera never flips over. */
  maxPitch: Math.PI / 2 - 0.01,
} as const;
