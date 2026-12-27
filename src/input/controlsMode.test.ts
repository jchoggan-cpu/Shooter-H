import { afterEach, describe, expect, it } from 'vitest';
import { controlsFeatures, CONTROLS_MODES, DEFAULT_CONTROLS, isControlsMode, loadAutoSplat, loadControls, saveAutoSplat, saveControls, urlControls } from './controlsMode';

/** A tiny localStorage stand-in (unit tests run in Node). */
function fakeStorage(fail = false) {
  const data = new Map<string, string>();
  const store = {
    getItem: (k: string) => {
      if (fail) throw new Error('blocked');
      return data.get(k) ?? null;
    },
    setItem: (k: string, v: string) => {
      if (fail) throw new Error('blocked');
      data.set(k, v);
    },
  };
  (globalThis as { localStorage?: unknown }).localStorage = store;
  return data;
}

afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

describe('controls mode', () => {
  it('Tilt: no stick, tilt, auto-splat; Thumbs: stick and auto-splat; Classic: the Step 3a controls, no auto-splat', () => {
    expect(controlsFeatures('tilt')).toEqual({ layout: 'tilt', stick: false, tilt: true, autoSplat: true });
    expect(controlsFeatures('thumbs')).toEqual({ layout: 'thumbs', stick: true, tilt: false, autoSplat: true });
    expect(controlsFeatures('classic')).toEqual({ layout: 'classic', stick: true, tilt: false, autoSplat: false });
  });

  it('the Auto-splat choice turns it off in Tilt and Thumbs, and never on in Classic', () => {
    expect(controlsFeatures('tilt', false).autoSplat).toBe(false);
    expect(controlsFeatures('thumbs', false).autoSplat).toBe(false);
    expect(controlsFeatures('classic', true).autoSplat).toBe(false);
  });

  it('Tilt that cannot work becomes Thumbs (stick back, auto-splat kept)', () => {
    expect(controlsFeatures('tilt', true, 'off')).toEqual({ layout: 'thumbs', stick: true, tilt: false, autoSplat: true });
    expect(controlsFeatures('classic', true, 'off').layout).toBe('classic');
  });

  it('while tilt starts (no reading or permission yet) the Tilt buttons stay and the thumb stick moves', () => {
    expect(controlsFeatures('tilt', true, 'starting')).toEqual({ layout: 'tilt', stick: true, tilt: false, autoSplat: true });
    expect(controlsFeatures('thumbs', true, 'starting')).toEqual(controlsFeatures('thumbs'));
  });

  it('?controls= for one visit', () => {
    expect(urlControls('?controls=classic')).toBe('classic');
    expect(urlControls('?testhooks&controls=tilt')).toBe('tilt');
    expect(urlControls('?controls=joystick')).toBeNull();
    expect(urlControls('')).toBeNull();
    expect(CONTROLS_MODES.every(isControlsMode)).toBe(true);
    expect(isControlsMode('nope')).toBe(false);
  });

  it('remembers the choices on the device, with defaults (Tilt, auto-splat on)', () => {
    const data = fakeStorage();
    expect(loadControls()).toBe(DEFAULT_CONTROLS);
    expect(DEFAULT_CONTROLS).toBe('tilt');
    expect(loadAutoSplat()).toBe(true);
    saveControls('classic');
    saveAutoSplat(false);
    expect(loadControls()).toBe('classic');
    expect(loadAutoSplat()).toBe(false);
    data.set('splat-squad:controls', 'garbage');
    expect(loadControls()).toBe(DEFAULT_CONTROLS);
    saveAutoSplat(true);
    expect(loadAutoSplat()).toBe(true);
  });

  it('blocked storage (private browsing) falls back to the defaults without throwing', () => {
    fakeStorage(true);
    expect(loadControls()).toBe(DEFAULT_CONTROLS);
    expect(loadAutoSplat()).toBe(true);
    expect(() => saveControls('thumbs')).not.toThrow();
    expect(() => saveAutoSplat(false)).not.toThrow();
  });
});
