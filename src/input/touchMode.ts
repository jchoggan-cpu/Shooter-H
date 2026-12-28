/**
 * Step 3a: whether the game runs with touch controls. Three settings (the start screen's "Touch controls" choice,
 * remembered on the device): `on`, `off`, or `auto`. Auto starts with touch controls on a phone or tablet (a coarse
 * primary pointer, or an iPad, which reports itself as a Mac and a fine pointer when a trackpad or keyboard is
 * attached) and then follows what the player actually uses: the first real touch turns touch controls on, a mouse
 * click turns them off (and the click captures the mouse as usual). `?touch` / `?touch=0` in the URL force on / off
 * for that visit. The current mode lives in the game store (`touchMode`); everything here is pure.
 */
export type TouchPref = 'auto' | 'on' | 'off';

export const TOUCH_PREFS: readonly TouchPref[] = ['auto', 'on', 'off'];

export interface DeviceHints {
  /** `(pointer: coarse)`: the primary pointer is a finger. */
  coarse: boolean;
  /** `navigator.maxTouchPoints`. */
  maxTouchPoints: number;
  userAgent: string;
}

export const NO_HINTS: DeviceHints = { coarse: false, maxTouchPoints: 0, userAgent: '' };

/** `?touch` (or `?touch=1`) forces on, `?touch=0` / `?touch=false` off, anything else: no say. */
export function urlTouchPref(search: string): TouchPref | null {
  const p = new URLSearchParams(search);
  if (!p.has('touch')) return null;
  const v = p.get('touch');
  return v === '0' || v === 'false' || v === 'off' ? 'off' : 'on';
}

/** An iPad: its own user agent, or iPadOS's "desktop" Safari (a Mac user agent with a touch screen). */
export function isIPad(h: DeviceHints): boolean {
  return /iPad/.test(h.userAgent) || (/Macintosh/.test(h.userAgent) && h.maxTouchPoints > 1);
}

/** The mode to start with. */
export function detectTouchMode(pref: TouchPref, h: DeviceHints): boolean {
  if (pref !== 'auto') return pref === 'on';
  return h.coarse || isIPad(h);
}

/**
 * Auto switching: what the mode becomes after the player touches the screen or clicks a mouse. Only `auto` ever
 * switches; `on` and `off` stay as they are.
 */
export function switchedMode(pref: TouchPref, current: boolean, input: 'touch' | 'mouse'): boolean {
  if (pref !== 'auto') return current;
  return input === 'touch';
}

const KEY = 'splat-squad:touch';

export function loadTouchPref(): TouchPref {
  try {
    const v = globalThis.localStorage?.getItem(KEY);
    return v === 'on' || v === 'off' || v === 'auto' ? v : 'auto';
  } catch {
    return 'auto'; // storage blocked (private mode)
  }
}

export function saveTouchPref(pref: TouchPref): void {
  try {
    globalThis.localStorage?.setItem(KEY, pref);
  } catch {
    // Not saved; the choice still holds for this visit.
  }
}

/** The device's hints (none outside a browser, such as in unit tests). */
export function readDeviceHints(): DeviceHints {
  const w = globalThis as { matchMedia?: (q: string) => MediaQueryList; navigator?: Navigator };
  if (!w.navigator) return NO_HINTS;
  return {
    coarse: typeof w.matchMedia === 'function' && w.matchMedia('(pointer: coarse)').matches,
    maxTouchPoints: w.navigator.maxTouchPoints ?? 0,
    userAgent: w.navigator.userAgent ?? '',
  };
}
