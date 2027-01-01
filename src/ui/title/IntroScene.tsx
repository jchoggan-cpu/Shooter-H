import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ACESFilmicToneMapping, Color, Fog, Vector3, type Group, type PerspectiveCamera } from 'three';
import { TEAM_COLORS } from '../../config/constants';
import { restInput, type CharacterRig, type RigInput } from '../../game/characters/CharacterRig';
import { makeCharacterRig } from '../../game/characters/characterRigs';
import { CHARACTERS, getCharacter, type CharacterId } from '../../game/characters/characters';
import { ACTION } from '../../game/characters/stances';
import { useCharacterKit } from '../../game/characters/useCharacterKit';
import { useDeferredDispose } from '../../game/characters/useRigDisposal';
import { makeBouncePad, makeStompRing } from '../../game/player/SkillEffects';
import { useGameStore } from '../../state/gameStore';
import { StudioLight } from '../CharacterPreview';
import { calmDown } from '../menu';
import { PaintFx } from '../show/paintFx';
import { BUTTONS, CUTS, cutAt, FREEZE, moment, shot, TALL_BELOW } from './introScript';

/**
 * The title's 3D scene: plays introScript.ts live with the game's own characters (so it fits any screen, costs no
 * download and never goes out of date), then holds the last moment while the camera drifts round it. At the freeze the
 * paintball field gives way to the page's comic-book backdrop behind the canvas.
 */
const PINK = TEAM_COLORS.pink;
const TEAL = TEAM_COLORS.teal;
/** Pink's side and Teal's, so the squad reads as two teams. */
const PAINT: Record<CharacterId, string> = { whiskers: PINK, glub: PINK, waddles: PINK, pip: PINK, bigBonk: TEAL, zappy: TEAL, bloop: TEAL };
const v = { a: new Vector3(), b: new Vector3() };

/** Lets a test step through the film frame by frame (only in the hooks build). */
const stepper = { on: false, t: 0 };
if (__SPLAT_TESTHOOKS__) (globalThis as unknown as { __intro?: unknown }).__intro = { stepper, FREEZE, BUTTONS };

interface Actor {
  id: CharacterId;
  rig: CharacterRig;
  inp: RigInput;
  shots: number;
  base: number;
}

function Film({ skip, onReady, onFreeze }: { skip: boolean; onReady: () => void; onFreeze: () => void }) {
  const kit = useCharacterKit();
  const cast = useMemo<Actor[]>(() => CHARACTERS.map((c) => ({ id: c.id, rig: makeCharacterRig(kit, c.id, PAINT[c.id], { shadows: false }), inp: restInput(), shots: 0, base: 0 })), [kit]);
  const fx = useMemo(() => new PaintFx(), []);
  const ring = useMemo(makeStompRing, []);
  const pad = useMemo(makeBouncePad, []);
  const owner = useMemo(() => ({ dispose: () => (cast.forEach((a) => a.rig.dispose()), fx.dispose(), ring.dispose(), pad.dispose()) }), [cast, fx, ring, pad]);
  useDeferredDispose(owner);
  const field = useRef<Group>(null);
  const { gl, scene, camera, size } = useThree();
  const tall = size.width / size.height < TALL_BELOW;
  const s = useRef({ going: false, t: 0, cut: -1, frozen: false, since: 0, px: 0, py: 0 });
  const calls = useRef({ onReady, onFreeze });
  calls.current = { onReady, onFreeze };

  /** Everyone (and their paint) moves on to time `t`, `dt` later. */
  const advance = (t: number, dt: number) => {
    const st = s.current;
    const cut = cutAt(t);
    const fresh = cut !== st.cut;
    st.cut = cut;
    if (fresh) fx.clear();
    for (const a of cast) {
      const f = moment(a.id, t, tall);
      a.rig.root.visible = !!f;
      if (!f) continue;
      if (fresh) {
        a.base += a.shots;
        a.shots = 0;
      }
      const i = a.inp;
      i.feet.set(f.x, f.y, f.z);
      i.yaw = f.yaw;
      i.pitch = f.pitch;
      i.vx = f.vx;
      i.vy = f.vy;
      i.vz = f.vz;
      i.grounded = f.grounded;
      i.crouched = f.crouched;
      i.aiming = f.aiming;
      i.special = f.special;
      i.shielded = f.shielded;
      i.face = f.face;
      i.stance = f.stance ? ACTION[a.id] : null;
      const fired = f.shots - a.shots;
      a.shots = f.shots;
      i.shots = a.base + f.shots;
      if (fresh) {
        // A new shot opens in full swing, not easing in from standing still.
        i.dt = 1 / 20;
        for (let n = 0; n < 6; n++) a.rig.update(i);
      }
      i.dt = dt;
      a.rig.update(i);
      if (fired > 0) {
        a.rig.root.updateMatrixWorld(true);
        a.rig.muzzleWorld(v.a);
        v.b.set(-Math.sin(f.yaw), f.pitch * 0.5 + 0.04 + (Math.random() - 0.5) * 0.08, -Math.cos(f.yaw));
        // The last volley fans out past the camera, clear of everyone's faces.
        if (cut === 3) v.b.set(f.x * 0.55 - 0.45, f.y * 0.25 - 0.05, 1);
        if (cut === 0) v.b.set(0.3, 0.05, 1);
        if (cut === 1) v.b.set((tall ? 0.82 : 1.65) - v.a.x, 1.0 - v.a.y + (Math.random() - 0.5) * 0.3, 0.1 - v.a.z);
        fx.shoot(v.a, v.b, cut === 3 ? 7 : 13, PAINT[a.id], cut === 3 ? 0.075 : 0.06);
        fx.burst(v.a, PAINT[a.id], cut === 3 ? 16 : 5, cut === 3 ? 2.6 : 1.4, v.b);
      }
      if (f.shielded) fx.bounceOff(v.a.set(f.x, getCharacter(a.id).height * 0.5, f.z), getCharacter(a.id).height * 0.6);
      if (f.aura > 0 && Math.random() < 0.6) fx.burst(v.a.set(f.x + (Math.random() - 0.5) * 0.9, Math.random() * 1.8, f.z + 0.2), Math.random() < 0.5 ? '#fff36b' : '#7df9ff', 3, 2.2);
      if (f.ring >= 0) {
        const k = f.ring / 0.5;
        ring.ring.visible = k < 1;
        ring.ring.position.set(f.x, 0.05, f.z);
        ring.ring.scale.setScalar(0.6 + 3.2 * (1 - (1 - Math.min(1, k)) ** 2));
        ring.ringMat.opacity = 0.9 * (1 - Math.min(1, k));
        if (f.ring <= dt) for (let n = 0; n < 12; n++) fx.burst(v.a.set(Math.cos(n * 0.52) * 0.6, 0.1, Math.sin(n * 0.52) * 0.6), n % 2 ? TEAL : '#f2fbff', 9, 3.4);
      }
    }
    if (cut !== 2) ring.ring.visible = false;
    pad.pad.visible = cut === 1;
    pad.pad.position.set(tall ? -0.5 : -1.0, 0, -0.9);
    pad.pad.scale.setScalar(0.8);
    // Shot 1: paint whistling past from behind the camera.
    if (cut === 0 && Math.random() < dt * 16) fx.shoot(v.a.set(Math.random() * 3 - 1.5, 0.8 + Math.random() * 0.8, 2.4), v.b.set((Math.random() - 0.5) * 0.3, 0.02, -1), 16, Math.random() < 0.5 ? TEAL : '#ffe14d', 0.06);
    fx.step(dt);
  };

  const frame = (t: number) => {
    const st = s.current;
    const c = shot(Math.min(t, FREEZE), tall, st.since, st.px, st.py);
    const cam = camera as PerspectiveCamera;
    cam.position.set(...c.eye);
    cam.up.set(Math.sin(c.roll), Math.cos(c.roll), 0);
    cam.lookAt(...c.look);
    cam.fov = c.fov;
    if (c.side) cam.setViewOffset(size.width, size.height, -c.side * size.width, 0, size.width, size.height);
    else if (cam.view) cam.clearViewOffset();
    cam.updateProjectionMatrix();
  };

  const freeze = () => {
    const st = s.current;
    if (st.frozen) return;
    st.frozen = true;
    if (field.current) field.current.visible = false;
    scene.background = null;
    scene.fog = null;
    calls.current.onFreeze();
  };

  /** Straight to the last moment (skipped, or coming back to the title). */
  const jumpToEnd = () => {
    if (s.current.cut !== 3) s.current.cut = -1;
    for (let t = Math.max(s.current.t, CUTS[3]); t < FREEZE; t += 1 / 30) advance(t, 1 / 30);
    s.current.t = FREEZE;
    freeze();
  };
  const jump = useRef(jumpToEnd);
  jump.current = jumpToEnd;

  // Everything is made ready for the graphics card first, so the film never stutters on its first frames.
  useEffect(() => {
    let live = true;
    if (s.current.frozen) return;
    scene.background = new Color('#8fe3ff');
    scene.fog = new Fog('#8fe3ff', 12, 34);
    cast.forEach((a) => (a.rig.root.visible = true));
    const go = () => {
      if (!live) return;
      s.current.going = true;
      calls.current.onReady();
    };
    gl.compileAsync(scene, camera).then(go, go);
    return () => {
      live = false;
    };
  }, [cast, gl, scene, camera]);
  useEffect(() => {
    if (skip && s.current.going && !s.current.frozen) jump.current();
  }, [skip]);

  const pointer = useThree((st) => st.pointer);
  useFrame((_, rawDt) => {
    const st = s.current;
    if (!st.going) return;
    if (skip && !st.frozen) jumpToEnd();
    // (Long steps allowed: a slow device drops frames rather than playing the film in slow motion.)
    let dt = Math.min(rawDt, 0.3);
    if (stepper.on) dt = Math.max(0, stepper.t - st.t - st.since);
    if (!st.frozen) {
      st.t += dt;
      if (st.t >= FREEZE) {
        st.t = FREEZE;
        advance(FREEZE - 1e-3, dt);
        freeze();
      } else advance(st.t, dt);
    } else if (!calmDown) {
      st.since += dt;
      st.px += (pointer.x - st.px) * Math.min(1, dt * 2.5);
      st.py += (pointer.y - st.py) * Math.min(1, dt * 2.5);
    }
    frame(st.t);
  });

  return (
    <>
      {cast.map((a) => (
        <primitive key={a.id} object={a.rig.root} />
      ))}
      <primitive object={fx.root} />
      <primitive object={ring.ring} />
      <primitive object={pad.pad} />
      <group ref={field}>
        <Field />
      </group>
    </>
  );
}

/** A sunny paintball field: painted grass, and inflatable bunkers in every colour. */
function Field() {
  const splats = useMemo(() => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    return Array.from({ length: 34 }, () => ({ x: rnd() * 16 - 8, z: rnd() * 16 - 12, r: 0.15 + rnd() * 0.5, c: [PINK, TEAL, '#ffe14d', '#ffffff'][Math.floor(rnd() * 4)] }));
  }, []);
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, -10]}>
        <planeGeometry args={[90, 70]} />
        <meshStandardMaterial color="#59c749" roughness={0.9} />
      </mesh>
      {splats.map((p, i) => (
        <mesh key={i} rotation={[-Math.PI / 2, 0, i]} position={[p.x, 0.002 + i * 0.0006, p.z]} scale={[p.r, p.r * 0.8, 1]}>
          <circleGeometry args={[1, 14]} />
          <meshStandardMaterial color={p.c} roughness={0.25} />
        </mesh>
      ))}
      {(
        [
          [-4.2, -5, PINK, 0],
          [3.9, -6.5, TEAL, 1],
          [-2.4, -10, '#ffd23f', 2],
          [5.8, -11, '#7b5cff', 0],
          [-7.5, -9, TEAL, 1],
          [1.4, -13, PINK, 2],
          [8.5, -7, '#ffd23f', 0],
          [-9.5, -14, '#ff8a1f', 2],
        ] as const
      ).map(([x, z, c, kind], i) => (
        <mesh key={i} position={[x, kind === 0 ? 1.1 : kind === 1 ? 1 : 1.3, z]} rotation={kind === 1 ? [0, 0.4, Math.PI / 2] : [0, 0, 0]}>
          {kind === 0 ? <capsuleGeometry args={[0.75, 1.1, 8, 20]} /> : kind === 1 ? <capsuleGeometry args={[0.9, 1.8, 8, 20]} /> : <coneGeometry args={[1.3, 2.6, 24]} />}
          <meshStandardMaterial color={c} roughness={0.3} />
        </mesh>
      ))}
    </>
  );
}

export function IntroScene({ skip, onReady, onFreeze }: { skip: boolean; onReady: () => void; onFreeze: () => void }) {
  const low = useGameStore((s) => s.quality === 'low');
  return (
    <Canvas className="title-canvas" camera={{ fov: 48, near: 0.05, far: 80, position: [0, 0.6, 2.6] }} gl={{ toneMapping: ACESFilmicToneMapping, alpha: true }} dpr={[1, low ? 1.25 : 1.75]}>
      <StudioLight soft />
      <Suspense fallback={null}>
        <Film skip={skip} onReady={onReady} onFreeze={onFreeze} />
      </Suspense>
    </Canvas>
  );
}
