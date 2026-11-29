import { describe, expect, it } from 'vitest';
import { detectTouchMode, isIPad, NO_HINTS, readDeviceHints, switchedMode, urlTouchPref } from './touchMode';

const PHONE = { coarse: true, maxTouchPoints: 5, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' };
const IPAD_TRACKPAD = { coarse: false, maxTouchPoints: 5, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15' };
const MAC = { coarse: false, maxTouchPoints: 0, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' };
const WINDOWS_TOUCH_LAPTOP = { coarse: false, maxTouchPoints: 10, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' };

describe('touch mode', () => {
  it('reads ?touch from the URL', () => {
    expect(urlTouchPref('')).toBeNull();
    expect(urlTouchPref('?touch')).toBe('on');
    expect(urlTouchPref('?touch=1')).toBe('on');
    expect(urlTouchPref('?touch=0')).toBe('off');
    expect(urlTouchPref('?testhooks&touch=false')).toBe('off');
  });

  it('auto starts with touch on phones and iPads (even with a trackpad), not on computers', () => {
    expect(detectTouchMode('auto', PHONE)).toBe(true);
    expect(detectTouchMode('auto', IPAD_TRACKPAD)).toBe(true);
    expect(detectTouchMode('auto', MAC)).toBe(false);
    expect(detectTouchMode('auto', WINDOWS_TOUCH_LAPTOP)).toBe(false); // it switches on at the first touch
    expect(detectTouchMode('auto', NO_HINTS)).toBe(false);
  });

  it('on and off are what they say', () => {
    expect(detectTouchMode('on', MAC)).toBe(true);
    expect(detectTouchMode('off', PHONE)).toBe(false);
  });

  it('recognises iPads by user agent or as a Mac with a touch screen', () => {
    expect(isIPad(IPAD_TRACKPAD)).toBe(true);
    expect(isIPad({ ...MAC, userAgent: 'Mozilla/5.0 (iPad; CPU OS 12_0 like Mac OS X)' })).toBe(true);
    expect(isIPad(MAC)).toBe(false);
    expect(isIPad(WINDOWS_TOUCH_LAPTOP)).toBe(false);
  });

  it('auto follows the last input used; on and off never switch', () => {
    expect(switchedMode('auto', false, 'touch')).toBe(true);
    expect(switchedMode('auto', true, 'mouse')).toBe(false);
    expect(switchedMode('on', true, 'mouse')).toBe(true);
    expect(switchedMode('off', false, 'touch')).toBe(false);
  });

  it('finds no touch screen outside a browser (Node has a navigator, but no touch points or matchMedia)', () => {
    const h = readDeviceHints();
    expect(h.coarse).toBe(false);
    expect(h.maxTouchPoints).toBe(0);
    expect(detectTouchMode('auto', h)).toBe(false);
  });
});
