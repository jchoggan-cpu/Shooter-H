/**
 * Step 3c: whether tilt to move can work on this device right now, as a small pure state machine (tiltInput.ts keeps
 * the current status and the browser glue). Browsers only give orientation readings to secure pages (https, or
 * localhost), iPhones and iPads (iOS 13+) only after `DeviceOrientationEvent.requestPermission()` was granted from a
 * tap, and a device without a sensor gives none at all. Whenever tilt can't work the controls fall back to Thumbs and
 * the player gets a friendly note.
 */
export type TiltStatus =
  /** Not in use (not touch mode, or another controls choice). */
  | 'idle'
  /** The page is plain http on the network: no readings will come. */
  | 'insecure'
  /** No DeviceOrientationEvent at all. */
  | 'unsupported'
  /** iOS: needs a tap that asks for permission (Play, Resume, Tap to start, or the Turn on tilt button). */
  | 'needs-permission'
  /** The permission prompt is showing. */
  | 'asking'
  /** The player (or iOS) said no. */
  | 'denied'
  /** Listening; no reading yet. */
  | 'waiting'
  /** Readings are coming. */
  | 'on'
  /** No reading came in time (no sensor, or the browser keeps it to itself). */
  | 'no-data';

export interface TiltEnv {
  /** `window.isSecureContext`. */
  secure: boolean;
  /** `'DeviceOrientationEvent' in window`. */
  hasEvent: boolean;
  /** `typeof DeviceOrientationEvent.requestPermission === 'function'` (iOS 13+ Safari). */
  needsPermission: boolean;
}

export type Permission = 'unknown' | 'granted' | 'denied';

export type TiltEvent =
  | { t: 'start'; env: TiltEnv; permission: Permission }
  | { t: 'ask' }
  | { t: 'granted' }
  | { t: 'denied' }
  | { t: 'sample' }
  | { t: 'timeout' }
  | { t: 'stop' };

/** What tilt does when it starts (or restarts), before any reading. */
export function tiltStart(env: TiltEnv, permission: Permission): TiltStatus {
  if (!env.secure) return 'insecure';
  if (!env.hasEvent) return 'unsupported';
  if (env.needsPermission) {
    if (permission === 'denied') return 'denied';
    if (permission !== 'granted') return 'needs-permission';
  }
  return 'waiting';
}

/** The next status after an event. Failures stay put until tilt is stopped and started again. */
export function tiltNext(status: TiltStatus, e: TiltEvent): TiltStatus {
  switch (e.t) {
    case 'start':
      return tiltStart(e.env, e.permission);
    case 'stop':
      return 'idle';
    case 'ask':
      return status === 'needs-permission' || status === 'denied' ? 'asking' : status;
    case 'granted':
      return status === 'asking' || status === 'needs-permission' || status === 'denied' ? 'waiting' : status;
    case 'denied':
      return status === 'asking' || status === 'needs-permission' ? 'denied' : status;
    case 'sample':
      return status === 'waiting' || status === 'no-data' ? 'on' : status;
    case 'timeout':
      return status === 'waiting' ? 'no-data' : status;
  }
}

/** For controlsFeatures: 'on' readings are coming, 'off' tilt can't work, 'starting' anything in between. */
export const tiltReadiness = (s: TiltStatus): 'on' | 'starting' | 'off' => (s === 'on' ? 'on' : tiltFailed(s) ? 'off' : 'starting');

/** Tilt can't work: the controls fall back to Thumbs. */
export const tiltFailed = (s: TiltStatus): boolean => s === 'insecure' || s === 'unsupported' || s === 'denied' || s === 'no-data';

/** The friendly note for a status (null: nothing to say). `secureUrl`: the https address, if known. */
export function tiltNote(s: TiltStatus, secureUrl: string | null = null): string | null {
  switch (s) {
    case 'insecure':
      return secureUrl
        ? `Tilt needs the secure address: open ${secureUrl} (the phone warns once; see the guide). Using thumbs for now.`
        : 'Tilt needs the secure address (the https one that "npm run host" shows). Using thumbs for now.';
    case 'unsupported':
      return "This browser can't tell which way the device is tilted. Using thumbs instead.";
    case 'needs-permission':
      return 'To move by tilting, tap "Tilt on" (bottom right) and then Allow. Until then, use your left thumb to move.';
    case 'asking':
      return 'Tap Allow so tilting can move you. Until then, use your left thumb to move.';
    case 'denied':
      return 'Tilt was not allowed, so it is thumbs for now. To be asked again, close Safari completely, open the game again and tap Play.';
    case 'no-data':
      return "This device didn't send any tilt readings. Using thumbs instead.";
    default:
      return null;
  }
}
