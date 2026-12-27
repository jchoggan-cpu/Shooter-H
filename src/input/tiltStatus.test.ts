import { describe, expect, it } from 'vitest';
import { tiltFailed, tiltNext, tiltNote, tiltReadiness, tiltStart, type TiltEnv, type TiltStatus } from './tiltStatus';

const ANDROID: TiltEnv = { secure: true, hasEvent: true, needsPermission: false };
const IPHONE: TiltEnv = { secure: true, hasEvent: true, needsPermission: true };
const HTTP_PAGE: TiltEnv = { secure: false, hasEvent: true, needsPermission: true };
const OLD: TiltEnv = { secure: true, hasEvent: false, needsPermission: false };

describe('tilt status', () => {
  it('starts: plain http pages never get readings; no event: unsupported; iOS needs a tap first', () => {
    expect(tiltStart(HTTP_PAGE, 'granted')).toBe('insecure');
    expect(tiltStart(OLD, 'unknown')).toBe('unsupported');
    expect(tiltStart(ANDROID, 'unknown')).toBe('waiting');
    expect(tiltStart(IPHONE, 'unknown')).toBe('needs-permission');
    expect(tiltStart(IPHONE, 'granted')).toBe('waiting');
    expect(tiltStart(IPHONE, 'denied')).toBe('denied');
  });

  it('the iPhone journey: needs a tap, asks, allowed, waits, readings come', () => {
    let s: TiltStatus = tiltStart(IPHONE, 'unknown');
    s = tiltNext(s, { t: 'ask' });
    expect(s).toBe('asking');
    s = tiltNext(s, { t: 'granted' });
    expect(s).toBe('waiting');
    s = tiltNext(s, { t: 'sample' });
    expect(s).toBe('on');
    expect(tiltNext(s, { t: 'timeout' })).toBe('on');
    expect(tiltNext(s, { t: 'stop' })).toBe('idle');
  });

  it('a "no" falls back; asking again after picking Tilt again can still be allowed', () => {
    let s = tiltNext(tiltNext(tiltStart(IPHONE, 'unknown'), { t: 'ask' }), { t: 'denied' });
    expect(s).toBe('denied');
    expect(tiltFailed(s)).toBe(true);
    s = tiltNext(s, { t: 'ask' });
    expect(s).toBe('asking');
    expect(tiltNext(s, { t: 'granted' })).toBe('waiting');
  });

  it('no readings in time: no-data (falls back); a late reading still turns it on', () => {
    const s = tiltNext(tiltStart(ANDROID, 'unknown'), { t: 'timeout' });
    expect(s).toBe('no-data');
    expect(tiltFailed(s)).toBe(true);
    expect(tiltNext(s, { t: 'sample' })).toBe('on');
  });

  it('events that make no sense in a state leave it alone', () => {
    expect(tiltNext('insecure', { t: 'sample' })).toBe('insecure');
    expect(tiltNext('insecure', { t: 'granted' })).toBe('insecure');
    expect(tiltNext('on', { t: 'denied' })).toBe('on');
    expect(tiltNext('waiting', { t: 'ask' })).toBe('waiting');
    expect(tiltNext('idle', { t: 'timeout' })).toBe('idle');
  });

  it('falls back to Thumbs only when tilt cannot work', () => {
    for (const s of ['insecure', 'unsupported', 'denied', 'no-data'] as TiltStatus[]) expect(tiltFailed(s)).toBe(true);
    for (const s of ['idle', 'needs-permission', 'asking', 'waiting', 'on'] as TiltStatus[]) expect(tiltFailed(s)).toBe(false);
  });

  it('moves by tilting only once readings come; until then it is starting (the thumb stick works)', () => {
    expect(tiltReadiness('on')).toBe('on');
    for (const s of ['idle', 'needs-permission', 'asking', 'waiting'] as TiltStatus[]) expect(tiltReadiness(s)).toBe('starting');
    for (const s of ['insecure', 'unsupported', 'denied', 'no-data'] as TiltStatus[]) expect(tiltReadiness(s)).toBe('off');
  });

  it('the waiting notes fit mid-round: they name the Tilt on button and the thumb stick, not Play', () => {
    expect(tiltNote('needs-permission')).toContain('Tilt on');
    expect(tiltNote('needs-permission')).toContain('thumb');
    expect(tiltNote('needs-permission')).not.toContain('Play');
    expect(tiltNote('asking')).toContain('thumb');
  });

  it('friendly notes, with the secure address when known, never for working states', () => {
    expect(tiltNote('insecure', 'https://192.168.1.23:4443/')).toContain('https://192.168.1.23:4443/');
    expect(tiltNote('insecure')).toContain('secure address');
    expect(tiltNote('denied')).toContain('thumbs');
    expect(tiltNote('no-data')).toContain('thumbs');
    expect(tiltNote('on')).toBeNull();
    expect(tiltNote('waiting')).toBeNull();
    expect(tiltNote('idle')).toBeNull();
    for (const s of ['insecure', 'unsupported', 'needs-permission', 'asking', 'denied', 'no-data'] as TiltStatus[])
      expect(tiltNote(s)).not.toMatch(/\b(kill|damage|die|dead|shoot)\b/i);
  });
});
