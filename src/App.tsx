import { lazy, Suspense, useEffect, useRef } from 'react';
import { sounds } from './game/audio/engine';
import { unlockPaintAudio } from './game/audio/gameSounds';
import { releaseCapture, releaseWasQuiet, usePointerLock } from './hooks/usePointerLock';
import { session, useNetUi } from './net/session';
import { switchedMode } from './input/touchMode';
import { isTouchMode, useGameStore } from './state/gameStore';
import { useMenu } from './ui/menu';
import { Overlay } from './ui/Overlay';

/** The maps, physics and rounds: fetched while the title shows, so the first page is up sooner. */
const loadGame = () => import('./game/Game');
const Game = lazy(() => loadGame().then((m) => ({ default: m.Game })));

/** Events that count as a user gesture for starting sound: iOS Safari only lets audio start from touchend / click
 *  (not touchstart), so all of them are listened to until the sound is really running. */
const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;

export function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const { lock } = usePointerLock(containerRef);
  const touchMode = useGameStore((s) => s.touchMode);
  // The map starts loading once someone goes past the title: the intro has the graphics card to itself, and the map
  // gets ready behind the character page, as it used to behind the start screen.
  const together = useNetUi((s) => s.mode !== 'none');
  const wantsMap = useMenu((s) => s.wantsMap) || together;
  const introDone = useMenu((s) => s.introDone);
  useEffect(() => {
    // (A failed early fetch is tried again when the map is wanted.)
    if (introDone) loadGame().catch(() => undefined);
  }, [introDone]);
  useEffect(() => {
    if (together) useMenu.setState({ wantsMap: true });
  }, [together]);

  // Browsers only allow sound after the player interacts with the page: start the audio on a click, tap or key
  // (each one tries again until it runs; iOS can also suspend it when the app goes to the background).
  useEffect(() => {
    const unlock = () => unlockPaintAudio(isTouchMode());
    for (const g of GESTURES) window.addEventListener(g, unlock, { capture: true, passive: true });
    return () => {
      for (const g of GESTURES) window.removeEventListener(g, unlock, { capture: true });
    };
  }, []);

  // The Sound choice (start and pause screens).
  const sound = useGameStore((s) => s.sound);
  useEffect(() => sounds.setLevel(sound), [sound]);

  // Step 3a: a class for the touch layout (it follows the mode as it switches).
  useEffect(() => {
    document.documentElement.classList.toggle('touch-mode', touchMode);
  }, [touchMode]);

  useEffect(() => {
    const store = useGameStore.getState;
    // Auto touch mode follows the input used: the first real touch turns touch controls on (a captured mouse is let
    // go: the round pauses until "Tap to resume"); a mouse click turns them off, before that click reaches Play or
    // Resume, so it captures the mouse as usual. Mid-round, a mouse click pauses first.
    const onTouch = () => {
      const s = store();
      if (s.touchMode || !switchedMode(s.touchPref, false, 'touch')) return;
      if (document.pointerLockElement) document.exitPointerLock();
      s.setTouchMode(true);
    };
    const onPointer = (e: PointerEvent) => {
      const s = store();
      if (e.pointerType !== 'mouse' || !s.touchMode || switchedMode(s.touchPref, true, 'mouse')) return;
      releaseCapture({ quiet: true });
      s.setTouchMode(false);
    };
    // Esc pauses in touch mode too (a tablet keyboard); with the mouse captured the browser's own Esc does it.
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && isTouchMode() && store().pointerLocked) releaseCapture();
    };
    // No pinch-zoom (iOS ignores user-scalable=no) or double-tap zoom while touch controls are on.
    const stop = (e: Event) => {
      if (isTouchMode()) e.preventDefault();
    };
    window.addEventListener('touchstart', onTouch, { capture: true, passive: true });
    window.addEventListener('pointerdown', onPointer, { capture: true });
    window.addEventListener('keydown', onKey);
    document.addEventListener('gesturestart', stop, { passive: false });
    document.addEventListener('gesturechange', stop, { passive: false });
    document.addEventListener('dblclick', stop, { passive: false });
    return () => {
      window.removeEventListener('touchstart', onTouch, { capture: true });
      window.removeEventListener('pointerdown', onPointer, { capture: true });
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('gesturestart', stop);
      document.removeEventListener('gesturechange', stop);
      document.removeEventListener('dblclick', stop);
    };
  }, []);

  // Step 3b, home Wi-Fi games: letting go of the controls (Esc, the touch Pause button) pauses the round for
  // everyone; a guest whose page is hidden (an iPhone switching apps) is "away" (still and shielded) until it is back,
  // and reconnects by itself if it has to; the host's page hidden pauses everyone and holds any countdown (its browser
  // stops running the game) until it is shown again. `?join` opens the join form, an online
  // invite's `?room=CODE` the join form for that room.
  useEffect(() => {
    void session.detectOnline();
    if (new URLSearchParams(window.location.search).has('join')) useNetUi.setState({ mode: 'joining', status: 'idle', error: null });
    const unsub = useGameStore.subscribe((s, prev) => {
      if (s.net.role === 'solo' || !prev.pointerLocked || s.pointerLocked) return;
      if (s.mode !== 'team' || s.phase !== 'playing' || !s.net.started || s.net.pausedBy) return;
      if (!releaseWasQuiet()) session.pause();
    });
    const onVisibility = () => {
      const s = useGameStore.getState();
      if (s.net.role === 'guest') {
        if (document.hidden) releaseCapture({ quiet: true });
        session.setAway(document.hidden);
      } else if (s.net.role === 'host') session.hostScreen(document.hidden);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      unsub();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <div ref={containerRef} className="game-root">
      <Suspense fallback={null}>{wantsMap && <Game />}</Suspense>
      <Overlay onStart={lock} />
    </div>
  );
}
