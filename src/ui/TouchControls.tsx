import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { GEAR_DEFS, type GearId } from '../game/gear/gearDefs';
import { gearIconUrl } from '../game/gear/gearIcons';
import { getCharacter, SKILLS } from '../game/characters/characters';
import { releaseCapture } from '../hooks/usePointerLock';
import { localControls, queueGear } from '../input/inputState';
import { controlsFeatures } from '../input/controlsMode';
import { askTiltPermission, recentreTilt, startTilt, tiltCalibrated, useTiltUi } from '../input/tiltInput';
import { isTap, TapWatch } from '../input/tiltMath';
import { tiltReadiness } from '../input/tiltStatus';
import { miniMapShown } from './MiniMap';
import { withMiniMap, touchLayout, MODE_BUTTONS, NO_INSETS, type Insets, type TouchButtonId } from '../input/touchLayout';
import { TouchTracker, TRACKER_TUNING } from '../input/touchTracker';
import { useGameStore } from '../state/gameStore';

interface Screen {
  /** The touch layer's box in the viewport (CSS px): its left / top turn touch client coordinates into layer ones. */
  x: number;
  y: number;
  w: number;
  h: number;
  insets: Insets;
}

/**
 * A hidden probe padded by the safe-area insets (the notch, the home bar): its padding reads them in px. It reads the
 * `--sat` / `--sar` / `--sab` / `--sal` variables (styles.css, from env(safe-area-inset-*)), which the dev-only
 * `?insets=t,r,b,l` hook overrides to fake a notched phone.
 */
let probe: HTMLDivElement | null = null;
function readInsets(): Insets {
  if (typeof document === 'undefined') return NO_INSETS;
  if (!probe) {
    probe = document.createElement('div');
    probe.style.cssText =
      'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
      'padding:var(--sat,0px) var(--sar,0px) var(--sab,0px) var(--sal,0px)';
    document.body.appendChild(probe);
  }
  const cs = getComputedStyle(probe);
  const px = (v: string) => Number.parseFloat(v) || 0;
  return { top: px(cs.paddingTop), right: px(cs.paddingRight), bottom: px(cs.paddingBottom), left: px(cs.paddingLeft) };
}

/** The layer's own box (it fills the visual viewport; window.inner* can lag behind it on iOS while rotating). */
function measure(layer: HTMLElement | null): Screen {
  const insets = readInsets();
  if (!layer) return { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight, insets };
  const r = layer.getBoundingClientRect();
  return { x: r.left, y: r.top, w: Math.round(r.width) || window.innerWidth, h: Math.round(r.height) || window.innerHeight, insets };
}

const sameScreen = (a: Screen, b: Screen) =>
  a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && JSON.stringify(a.insets) === JSON.stringify(b.insets);

/** What a button press does (Fire also has a release, handled where touches end). */
function press(id: TouchButtonId): void {
  const c = localControls;
  switch (id) {
    case 'fire':
      if (!c.fire.triggerHeld) c.fire.triggerPresses++;
      c.fire.triggerHeld = true;
      break;
    case 'jump':
      c.move.jumpPresses++;
      break;
    case 'skill':
      c.move.skillPresses++;
      break;
    case 'extra':
      queueGear(c.fire, 'extra');
      break;
    case 'switch':
      queueGear(c.fire, 'toggle');
      break;
    case 'swap':
      queueGear(c.fire, 'swap');
      break;
    case 'refill':
      c.fire.reloadPresses++;
      break;
    case 'crouch':
      c.move.crouchToggle = !c.move.crouchToggle;
      break;
    case 'camera':
      useGameStore.getState().toggleThirdPerson();
      break;
    case 'pause':
      releaseCapture();
      break;
    case 'recentre':
      // Step 3c: this holding angle becomes "still". (Turning tilt on needs the touch to end: see onEnd.)
      if (useTiltUi.getState().status !== 'needs-permission') recentreTilt();
      break;
  }
}

/** Simple, friendly glyphs (no gun shapes): drawn as inline SVG in white on the round buttons. */
const GLYPHS: Partial<Record<TouchButtonId, ReactNode>> = {
  // A paint splat.
  fire: (
    <path d="M12 2.5c1.3 0 1.6 2.2 2.6 2.6 1 .4 2.6-1.3 3.6-.5.9.8-.6 2.6-.2 3.6.4 1 2.9 1.2 2.9 2.6s-2.3 1.5-2.7 2.5c-.4 1 1.3 2.6.5 3.5-.9.9-2.6-.5-3.6-.1-1 .4-1.2 3-2.6 3s-1.5-2.5-2.5-2.9c-1-.4-2.7 1.1-3.6.2-.8-.9.6-2.5.2-3.5S2.5 13 2.5 11.7s2.4-1.4 2.8-2.4c.4-1-1-2.8-.1-3.6.9-.8 2.6.8 3.6.4 1-.4 1.9-3.6 3.2-3.6z" />
  ),
  jump: <path d="M12 4l7 8h-4.5v8h-5v-8H5z" />,
  crouch: <path d="M12 20l-7-8h4.5V4h5v8H19z" />,
  skill: <path d="M12 2.8l2.7 5.8 6.3.7-4.7 4.3 1.3 6.2L12 16.6l-5.6 3.2 1.3-6.2L3 9.3l6.3-.7z" />,
  refill: <path d="M12 3c3.5 4.6 6 8 6 11a6 6 0 01-12 0c0-3 2.5-6.4 6-11z" />,
  switch: <path d="M7 7h9V4l5 4.5-5 4.5V10H7zM17 17H8v3l-5-4.5L8 11v3h9z" />,
  camera: (
    <path d="M12 6c4.6 0 8 4 9 6-1 2-4.4 6-9 6s-8-4-9-6c1-2 4.4-6 9-6zm0 2.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7zm0 2a1.5 1.5 0 110 3 1.5 1.5 0 010-3z" fillRule="evenodd" />
  ),
  pause: <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />,
  // Two arrows chasing round a dot: "back to the middle".
  recentre: (
    <path d="M12 4a8 8 0 017.7 5.9l1.8-.6-1.3 4.4-3.9-2.5 1.6-.5A6 6 0 006.1 9.6L4.3 8.9A8 8 0 0112 4zm-7.7 9.5l3.9 2.5-1.6.5a6 6 0 0011.3 1.9l1.8.7A8 8 0 014.3 14l-1.8.6zM12 10a2 2 0 110 4 2 2 0 010-4z" />
  ),
};

/**
 * Step 3a touch controls (phones and tablets), drawn over the HUD while playing: a floating joystick on the left
 * (it appears where the thumb lands; pushed to the rim it runs), drag anywhere else to look, and round buttons on
 * the right (TouchLayout): Fire (hold; drag it to aim too), Jump, Skill, Extra item, Crouch (toggle), blaster
 * Switch, Refill, View (first / third person), Swap (only while standing on an item) and Pause in the top-left.
 *
 * Touches are tracked by identifier in a pure TouchTracker, so moving, looking and firing work at once. Everything
 * is written into the shared control state (src/input/inputState.ts) the keyboard and mouse write too, and the
 * stick is drawn by writing styles directly (no React render per touch move). touchcancel, the page losing focus
 * or being hidden, and unmounting let go of everything; hiding the page also pauses.
 *
 * The layout is measured from the layer's own box (ResizeObserver and visualViewport), and touches are taken
 * relative to it. Pressed buttons live in a ref that the className includes, so a React render never wipes the
 * highlight; the Crouch label follows the shared crouch toggle (which the blur / unlock release also clears).
 * The pause button's bottom edge is published as `--touch-hud-top`, so the HUD rows start below it.
 */
export function TouchControls() {
  // Step 3c: the Controls choice (Tilt falls back to Thumbs by itself when tilt can't work, and has the thumb stick
  // too until its readings come).
  const controls = useGameStore((s) => s.controls);
  const autoSplat = useGameStore((s) => s.autoSplat);
  const out = useGameStore((s) => s.me.out !== null);
  const tiltStatus = useTiltUi((s) => s.status);
  const tiltNoteText = useTiltUi((s) => s.note);
  const features = controlsFeatures(controls, autoSplat, tiltReadiness(tiltStatus));
  const mode = features.layout;
  const [screen, setScreen] = useState<Screen>(() => measure(null));
  const mapOn = useGameStore(miniMapShown);
  const { layout, spot } = useMemo(() => {
    const plain = touchLayout(screen.w, screen.h, screen.insets, mode);
    const withMap = withMiniMap(plain, screen.w, screen.h, screen.insets);
    return mapOn ? withMap : { layout: plain, spot: withMap.spot };
  }, [screen, mode, mapOn]);
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const downRef = useRef(new Set<TouchButtonId>());
  // Tilt has no stick once readings come (every touch that isn't on a button looks); while it starts it has one.
  const withStick = features.stick;
  // One tracker for the round: the stick zone changes in place (no touch dropped when tilt's first reading comes).
  const tracker = useMemo(() => new TouchTracker(screen.w, screen.h, TRACKER_TUNING), []); // eslint-disable-line react-hooks/exhaustive-deps
  tracker.setMoveZone(withStick ? TRACKER_TUNING.moveZone : 0);
  const tiltRef = useRef(features.tilt);
  tiltRef.current = features.tilt;
  const layerRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const homeRef = useRef<HTMLDivElement>(null);
  const [crouched, setCrouched] = useState(localControls.move.crouchToggle);
  const gear = useGameStore((s) => s.gear);
  const skill = useGameStore((s) => s.skill);
  const skillDef = useGameStore((s) => SKILLS[getCharacter(s.characterId).skill]);
  const third = useGameStore((s) => s.thirdPerson);

  useEffect(() => tracker.resize(screen.w, screen.h, layout.stickRadius), [tracker, screen, layout]);

  // Step 3c: tilt to move while Tilt is the choice (it stops when another choice is picked or the round pauses).
  useEffect(() => (controls === 'tilt' ? startTilt() : undefined), [controls]);

  // Rotation, window and visual-viewport resizes: lay the buttons out again (iOS reports the new size a moment after
  // rotating, so measure once more shortly after).
  useLayoutEffect(() => {
    const layer = layerRef.current;
    let timer = 0;
    const apply = () => setScreen((prev) => {
      const next = measure(layer);
      return sameScreen(prev, next) ? prev : next;
    });
    const update = () => {
      apply();
      window.clearTimeout(timer);
      timer = window.setTimeout(apply, 350);
    };
    apply();
    const observer = typeof ResizeObserver === 'undefined' || !layer ? null : new ResizeObserver(apply);
    if (layer) observer?.observe(layer);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    window.visualViewport?.addEventListener('resize', update);
    return () => {
      window.clearTimeout(timer);
      observer?.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      window.visualViewport?.removeEventListener('resize', update);
    };
  }, []);

  // The HUD's top rows start just below the pause button (styles.css reads --touch-hud-top).
  useLayoutEffect(() => {
    const pause = layout.buttons.find((b) => b.id === 'pause');
    if (!pause) return;
    const root = document.documentElement.style;
    root.setProperty('--touch-hud-top', `${Math.round(screen.y + pause.y + pause.size / 2 + 8)}px`);
    root.setProperty('--mini-size', `${spot.size}px`);
    root.setProperty('--mini-top', `${Math.round(screen.y + spot.top)}px`);
    root.setProperty('--mini-right', `${Math.round(spot.right)}px`);
    root.setProperty('--mini-tank-right', `${Math.round(spot.tankRight)}px`);
    root.setProperty('--mini-tank-width', `${spot.tankWidth}px`);
    return () => {
      for (const v of ['--mini-tank-right', '--mini-tank-width', '--touch-hud-top', '--mini-size', '--mini-top', '--mini-right']) root.removeProperty(v);
    };
  }, [layout, spot, screen]);

  // The Crouch label mirrors the shared toggle, whoever changed it (a press here, or the release on blur or pause).
  useEffect(() => {
    let raf = 0;
    const poll = () => {
      setCrouched(localControls.move.crouchToggle);
      raf = requestAnimationFrame(poll);
    };
    raf = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const c = localControls;
    const draw = () => {
      const v = tracker.stickView;
      const base = baseRef.current;
      const knob = knobRef.current;
      if (tiltRef.current) return; // the tilt indicator is drawn by its own frame loop
      if (base && knob) {
        base.style.opacity = v.active ? '1' : '0';
        base.style.transform = `translate(${v.baseX}px, ${v.baseY}px)`;
        knob.style.transform = `translate(${v.knobX - v.baseX}px, ${v.knobY - v.baseY}px)`;
      }
      if (homeRef.current) homeRef.current.style.opacity = v.active ? '0' : '';
    };
    const sync = () => {
      // Tilt writes the stick itself (tiltInput.ts).
      if (!tiltRef.current) c.move.stick = tracker.stick;
      const turn = tracker.takeLook();
      c.look.yaw += turn.yaw;
      c.look.pitch += turn.pitch;
      if (!tracker.held('fire')) c.fire.triggerHeld = false;
      draw();
    };
    const buttonOf = (t: Touch): TouchButtonId | null => {
      const el = (t.target instanceof Element ? t.target : null)?.closest<HTMLElement>('[data-touch]');
      return (el?.dataset.touch as TouchButtonId | undefined) ?? null;
    };
    const lit = (id: TouchButtonId, on: boolean) => {
      if (on) downRef.current.add(id);
      else downRef.current.delete(id);
      layer.querySelector(`[data-touch="${id}"]`)?.classList.toggle('down', on);
    };
    const at = (t: Touch) => ({ x: t.clientX - screenRef.current.x, y: t.clientY - screenRef.current.y });
    // Step 3c: where and when each touch off the buttons began, for the double tap that re-centres the tilt.
    const began = new Map<number, { x: number; y: number; at: number; moved: number }>();
    const taps = new TapWatch();
    const onStart = (e: TouchEvent) => {
      e.preventDefault(); // no scrolling, zooming, mouse emulation or text selection
      for (const t of Array.from(e.changedTouches)) {
        const id = buttonOf(t);
        const p = at(t);
        if (!id) began.set(t.identifier, { ...p, at: e.timeStamp / 1000, moved: 0 });
        tracker.begin(t.identifier, p.x, p.y, id);
        if (id) {
          lit(id, true);
          press(id);
        }
      }
      sync();
    };
    const onMove = (e: TouchEvent) => {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        const p = at(t);
        const b = began.get(t.identifier);
        if (b) b.moved = Math.max(b.moved, Math.hypot(p.x - b.x, p.y - b.y));
        tracker.move(t.identifier, p.x, p.y);
      }
      sync();
    };
    const onEnd = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        const id = tracker.end(t.identifier);
        if (id && !tracker.held(id)) lit(id as TouchButtonId, false);
        // iOS asks for the motion permission only from a touch that ends (a user gesture), not from touchstart.
        if (id === 'recentre' && e.type === 'touchend' && useTiltUi.getState().status === 'needs-permission') askTiltPermission();
        const b = began.get(t.identifier);
        began.delete(t.identifier);
        if (b && tiltRef.current && e.type === 'touchend' && isTap(e.timeStamp / 1000 - b.at, b.moved)) {
          const p = at(t);
          if (taps.tap(p.x, p.y, e.timeStamp / 1000)) recentreTilt();
        }
      }
      // A cancel with nothing left down (the system took the touches: a call, a gesture): let go of everything.
      if (e.type === 'touchcancel' && e.touches.length === 0) releaseAll();
      sync();
    };
    const releaseAll = () => {
      began.clear();
      for (const id of tracker.cancelAll()) lit(id as TouchButtonId, false);
      for (const id of [...downRef.current]) lit(id, false);
      if (!tiltRef.current) c.move.stick = tracker.stick;
      c.fire.triggerHeld = false;
      c.look.yaw = c.look.pitch = 0;
      draw();
    };
    const onHidden = () => {
      releaseAll();
      if (document.visibilityState === 'hidden') releaseCapture({ quiet: true });
    };
    layer.addEventListener('touchstart', onStart, { passive: false });
    layer.addEventListener('touchmove', onMove, { passive: false });
    layer.addEventListener('touchend', onEnd);
    layer.addEventListener('touchcancel', onEnd);
    window.addEventListener('blur', releaseAll);
    document.addEventListener('visibilitychange', onHidden);
    draw();
    return () => {
      layer.removeEventListener('touchstart', onStart);
      layer.removeEventListener('touchmove', onMove);
      layer.removeEventListener('touchend', onEnd);
      layer.removeEventListener('touchcancel', onEnd);
      window.removeEventListener('blur', releaseAll);
      document.removeEventListener('visibilitychange', onHidden);
      releaseAll();
    };
  }, [tracker]);

  // Step 3c: the tilt indicator (the stick's base and knob at its home spot, the knob following the tilt).
  useEffect(() => {
    if (!features.tilt) return;
    let raf = 0;
    const loop = () => {
      const base = baseRef.current;
      const knob = knobRef.current;
      if (base && knob) {
        const st = localControls.move.stick;
        const r = layout.stickRadius * 0.6;
        base.style.opacity = tiltCalibrated() ? '0.55' : '0.25';
        base.style.transform = `translate(${layout.stickHome.x}px, ${layout.stickHome.y}px) scale(0.6)`;
        knob.style.transform = `translate(${(st.x * r) / 0.6}px, ${(-st.y * r) / 0.6}px)`;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [features.tilt, layout]);

  const stickSize = layout.stickRadius * 2;
  const ready = skill.cooldown <= 0;
  const other = gear.active === 'main' ? 'splatShot' : gear.main;
  const label: Record<TouchButtonId, ReactNode> = {
    fire: 'Splat!',
    jump: 'Jump',
    crouch: crouched ? 'Stand' : 'Crouch',
    skill: ready ? skillDef.name : `${skill.cooldown}s`,
    extra: gear.extra ? `×${gear.extraCount}` : 'Extra',
    switch: 'Switch',
    refill: 'Refill',
    camera: third ? 'Eyes' : 'Behind',
    swap: 'Swap',
    pause: null,
    recentre: tiltStatus === 'needs-permission' ? 'Tilt on' : 'Centre',
  };
  const iconFor = (id: TouchButtonId): ReactNode => {
    if (id === 'extra' && gear.extra) return <img src={gearIconUrl(gear.extra as GearId)} alt="" />;
    if (id === 'swap' && gear.swap) return <img src={gearIconUrl(gear.swap as GearId)} alt="" />;
    if (id === 'switch' && other) return <img src={gearIconUrl(other as GearId)} alt="" />;
    return (
      <svg viewBox="0 0 24 24" aria-hidden>
        {GLYPHS[id]}
      </svg>
    );
  };
  const names: Record<TouchButtonId, string> = {
    fire: 'Splat (hold to keep firing)',
    jump: 'Jump',
    crouch: crouched ? 'Stand up' : 'Crouch',
    skill: `Skill: ${skillDef.name}`,
    extra: gear.extra ? `Use ${GEAR_DEFS[gear.extra as GearId].name}` : 'Extra item (none yet)',
    switch: 'Switch blaster',
    refill: 'Refill paint',
    camera: third ? 'Look through your eyes' : 'Camera behind you',
    swap: gear.swap ? `Swap for the ${GEAR_DEFS[gear.swap as GearId].name}` : 'Swap',
    pause: 'Pause',
    recentre: tiltStatus === 'needs-permission' ? 'Turn on tilt' : 'Re-centre tilt: the way you hold the phone now is standing still',
  };
  // Hide-and-Seek: no gear in the arena; hiders have no paint, and seekers with their eyes covered only Pause.
  const part = useGameStore((s) => (!s.hide ? null : s.hide.role === 'hider' ? 'hider' : s.hide.phase === 'hide' ? 'covered' : 'seeker'));
  const shownIds = MODE_BUTTONS[mode].filter((id) => !part || (part === 'covered' ? id === 'pause' : !['extra', 'switch', 'swap'].includes(id) && (part === 'seeker' || (id !== 'fire' && id !== 'refill'))));

  return (
    <div ref={layerRef} className={`touch-layer mode-${mode}${part === 'covered' ? ' covered' : ''}${out ? ' out' : ''}`} data-testid="touch-layer" data-controls={mode} data-tilt={tiltStatus} data-stick={withStick ? 'on' : 'off'} data-auto={features.autoSplat ? 'on' : 'off'}>
      {withStick && (
        <div ref={homeRef} className="touch-stick-home" style={{ left: layout.stickHome.x - layout.stickRadius, top: layout.stickHome.y - layout.stickRadius, width: stickSize, height: stickSize }} aria-hidden>
          <span>Move</span>
        </div>
      )}
      <div ref={baseRef} className="touch-stick" style={{ width: stickSize, height: stickSize, margin: `${-layout.stickRadius}px 0 0 ${-layout.stickRadius}px` }} aria-hidden>
        <div ref={knobRef} className="touch-knob" />
      </div>
      <div className="touch-look-hint" aria-hidden>
        {features.tilt ? 'Tilt to move · drag to look' : 'Drag here to look'}
      </div>
      {tiltNoteText && (
        <p key={tiltNoteText} className="touch-note" role="status">
          {tiltNoteText}
        </p>
      )}
      {layout.buttons.filter((b) => shownIds.includes(b.id)).map((b) => {
        const off = (b.id === 'extra' && !gear.extra) || (b.id === 'switch' && !gear.main) || (b.id === 'skill' && !ready);
        const hidden = b.id === 'swap' && !gear.swap;
        const on = (b.id === 'crouch' && crouched) || (b.id === 'camera' && third) || (b.id === 'skill' && skill.active);
        return (
          <div
            key={b.id}
            data-touch={b.id}
            role="button"
            aria-label={names[b.id]}
            className={`touch-btn ${b.id}${off ? ' off' : ''}${on ? ' on' : ''}${downRef.current.has(b.id) ? ' down' : ''}`}
            hidden={hidden}
            style={{ left: b.x - b.size / 2, top: b.y - b.size / 2, width: b.size, height: b.size, fontSize: Math.max(10, b.size * 0.19) }}
          >
            {iconFor(b.id)}
            {label[b.id] !== null && <span>{label[b.id]}</span>}
          </div>
        );
      })}
    </div>
  );
}
