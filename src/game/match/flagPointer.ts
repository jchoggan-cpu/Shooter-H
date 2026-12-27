/**
 * Capture the Flag: the HUD's edge pointer towards the player's current goal (the other team's flag, home while
 * carrying it, or their own flag when it is away). Changes every physics step, so it lives here as a plain object
 * (written by MatchRuntime, read by the HUD's FlagPointer each frame), never in the store.
 */
export const flagPointer = {
  show: false,
  /** Direction of the goal relative to where the player looks (radians, 0 = straight ahead, positive = right). */
  angle: 0,
  /** Horizontal distance (m). */
  dist: 0,
  color: '#ffffff',
  /** What the goal is, in a word or two ("Teal flag", "Home", "Your flag"). */
  label: '',
};
