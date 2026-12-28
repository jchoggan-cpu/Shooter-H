/**
 * Step 3c: per-step auto-splat state shared between the paint system (which finds out whether the crosshair is on a
 * target) and the look code (which turns a little slower then: light aim magnetism, `AUTO_SPLAT.magnetSlow`). A
 * plain object, written every physics step, never React state.
 */
export const autoAim = { onTarget: false };
