import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ACESFilmicToneMapping, Color, MeshBasicMaterial, MeshStandardMaterial, Vector3, type Group, type Mesh, type PerspectiveCamera } from 'three';
import { TEAM_COLORS } from '../../config/constants';
import { restInput, type RigInput } from '../../game/characters/CharacterRig';
import { makeCharacterRig } from '../../game/characters/characterRigs';
import { getCharacter, type CharacterId } from '../../game/characters/characters';
import { THEMES } from '../../game/characters/personalities';
import { ACTION, STANCES } from '../../game/characters/stances';
import { useCharacterKit } from '../../game/characters/useCharacterKit';
import { useDeferredDispose } from '../../game/characters/useRigDisposal';
import { makeBouncePad, makeStompRing } from '../../game/player/SkillEffects';
import { useGameStore } from '../../state/gameStore';
import { StudioLight } from '../CharacterPreview';
import { ACT_TIME, actFrame, SHOW, type Act } from './acts';
import { PaintFx } from './paintFx';

/**
 * The character page's stage: a changing booth with a lit arch and a turntable, and the picked character on it:
 * dropping in, standing its own way, shooting paint at the screen and doing its special move (acts.ts), by itself or
 * when asked.
 */
export interface StageCue {
  act: Act;
  /** Changes with every press, so pressing twice plays it twice. */
  n: number;
}

const GLASS = 1.45;
const PODIUM = 0.16;
const v = { muzzle: new Vector3(), dir: new Vector3(), at: new Vector3(), feet: new Vector3() };
const viewer = new Vector3(0, 1.3, 5);

/** Plays acts one after another; `onAct` says which is on (the page lights its button). */
function Show({ id, cue, onAct, calm }: { id: CharacterId; cue: StageCue; onAct: (a: Act) => void; calm: boolean }) {
  const kit = useCharacterKit();
  const c = getCharacter(id);
  const theme = THEMES[id];
  const rig = useMemo(() => makeCharacterRig(kit, id, TEAM_COLORS.pink, { shadows: false }), [kit, id]);
  useDeferredDispose(rig);
  const fx = useMemo(() => new PaintFx(), []);
  const ring = useMemo(makeStompRing, []);
  const pad = useMemo(makeBouncePad, []);
  useDeferredDispose(fx);
  useDeferredDispose(ring);
  useDeferredDispose(pad);
  const inp = useRef<RigInput>(restInput());
  const s = useRef({ act: 'enter' as Act, t: 0, clock: 0, next: 0, shots: 0, fired: 0, incoming: 0, wasDown: false });
  const camera = useThree((st) => st.camera);

  const play = (act: Act) => {
    Object.assign(s.current, { act, t: 0, shots: 0, incoming: 0 });
    onAct(act);
  };
  const playRef = useRef(play);
  playRef.current = play;
  // A new character drops in; a pressed button plays its act at once.
  useEffect(() => {
    s.current.next = 0;
    fx.clear();
    playRef.current(calm ? 'pose' : 'enter');
  }, [id, fx, calm]);
  const firstCue = useRef(cue.n);
  useEffect(() => {
    if (cue.n === firstCue.current) return;
    firstCue.current = cue.n;
    // The show carries on from here with standing about.
    s.current.next = 0;
    playRef.current(cue.act);
  }, [cue]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const st = s.current;
    st.t += dt;
    st.clock += dt;
    if (st.t >= ACT_TIME[st.act]) {
      playRef.current(calm ? 'pose' : SHOW[st.next % SHOW.length]);
      st.next++;
    }
    const f = actFrame(c, st.act, st.t);
    const i = inp.current;
    const stance = STANCES[id](st.clock);
    i.dt = dt;
    i.feet.set(f.x, f.y + PODIUM + (f.stance ? (stance.hop ?? 0) * rig.scale : 0), f.z);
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
    i.stance = f.stance ? stance : f.aiming ? ACTION[id] : null;
    i.lookAt = f.stance || f.aiming ? viewer : null;
    const shooting = f.shots - st.shots;
    if (shooting > 0) {
      st.fired += shooting;
      st.shots = f.shots;
    }
    i.shots = st.fired;
    rig.update(i);

    // Paint leaves the drawn blaster and splats on the glass in front of you.
    fx.glass = GLASS;
    if (shooting > 0) {
      rig.root.updateMatrixWorld(true);
      rig.muzzleWorld(v.muzzle);
      // (The barrel points a little to its right.)
      const aim = f.yaw - 0.28;
      v.dir.set(-Math.sin(aim), f.pitch + 0.06 + Math.random() * 0.12, -Math.cos(aim));
      // To one side or the other, so no splat hides the face.
      if (Math.abs(v.dir.x) < 0.34) v.dir.x = v.dir.x < 0 ? -0.34 : 0.34;
      fx.shoot(v.muzzle, v.dir, 9, theme.paint, 0.06);
      fx.burst(v.muzzle, theme.paint, 4, 1.2, v.dir);
    }
    // Glub's bubble: paint comes at it from all around and bounces off.
    for (; st.incoming < f.incoming; st.incoming++) {
      const a = (st.incoming * 2.4) % 2.6;
      v.at.set(Math.sin(a - 1.3) * 2, 1.1 + (st.incoming % 3) * 0.35, 1.1 + Math.cos(a - 1.3) * 0.2);
      v.dir.set(f.x - v.at.x, c.height * 0.55 + PODIUM - v.at.y, f.z - v.at.z);
      fx.shoot(v.at, v.dir, 7, st.incoming % 2 ? '#ff2d95' : '#ffe14d', 0.06);
    }
    if (f.shielded) fx.bounceOff(v.at.set(f.x, PODIUM + c.height * 0.5, f.z), c.height * 0.58);
    // Zappy's sparks.
    if (f.aura > 0 && Math.random() < f.aura * 0.7) {
      const a = Math.random() * Math.PI * 2;
      fx.burst(v.at.set(Math.cos(a) * 0.45, PODIUM + Math.random() * c.height, Math.sin(a) * 0.45), Math.random() < 0.5 ? '#fff36b' : '#7df9ff', 3, 2.4);
    }
    fx.step(dt);

    const spread = st.act === 'enter' ? 0.35 : 0.75;
    const k = f.ring >= 0 ? f.ring / spread : 1;
    ring.ring.visible = k < 1;
    if (k < 1) {
      ring.ring.position.set(0, PODIUM + 0.03, f.z);
      ring.ring.scale.setScalar(0.35 + (st.act === 'enter' ? 0.8 : 1.5) * (1 - (1 - k) ** 2));
      ring.ringMat.opacity = 0.85 * (1 - k);
      if (f.ring < dt * 1.5) for (let n = 0; n < 8; n++) fx.burst(v.at.set(Math.cos(n * 0.785) * 0.4, PODIUM + 0.05, Math.sin(n * 0.785) * 0.4 + f.z), st.act === 'enter' ? theme.paint : '#f2fbff', st.act === 'enter' ? 3 : 7, 2);
    }
    pad.pad.visible = f.pad > 0.01;
    pad.pad.position.set(0, PODIUM, 0);
    pad.pad.scale.setScalar(Math.max(0.01, f.pad) * 0.62);
    const sq = Math.sin(f.squash * Math.PI) * 0.5;
    pad.top.position.y = 0.22 - sq * 0.12;
    pad.coil.scale.set(1, 1, 1 - sq);
    // The camera leans back a little for the high jumps, and shakes when the giant lands.
    const shake = !calm && st.act === 'special' && f.ring >= 0 && f.ring < 0.3 ? Math.sin(f.ring * 90) * 0.03 * (1 - f.ring / 0.3) : 0;
    const lift = Math.min(1.1, Math.max(0, f.y)) * 0.34;
    camera.userData.lift = (camera.userData.lift ?? 0) + (lift - (camera.userData.lift ?? 0)) * Math.min(1, dt * 7);
    camera.userData.shake = shake;
  });
  return (
    <>
      <primitive object={rig.root} />
      <primitive object={fx.root} />
      <primitive object={ring.ring} />
      <primitive object={pad.pad} />
    </>
  );
}

/** Frames the character (small ones closer), following the pointer a little. */
function Eye({ id }: { id: CharacterId }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const size = useThree((s) => s.size);
  const pointer = useThree((s) => s.pointer);
  const at = useRef({ h: getCharacter(id).height, x: 0 });
  useFrame((_, dt) => {
    const a = at.current;
    const k = Math.min(1, dt * 6);
    a.h += (getCharacter(id).height - a.h) * k;
    a.x += (pointer.x * 0.35 - a.x) * Math.min(1, dt * 3);
    const lift = (camera.userData.lift as number) ?? 0;
    const shake = (camera.userData.shake as number) ?? 0;
    // Room for the widest of the figure and its blaster, and for its height with a jump above.
    const tall = Math.max(1.9, a.h + 0.62);
    const fit = Math.tan((camera.fov / 2) * (Math.PI / 180));
    const d = Math.max(tall / 2 / fit, (1.0 + a.h * 0.12) / fit / Math.max(0.2, size.width / size.height) * 0.72) * (1.08 + lift * 0.45);
    camera.position.set(a.x, PODIUM + a.h * 0.62 + lift * 0.5 + shake, d);
    camera.lookAt(a.x * 0.15, PODIUM + a.h * 0.46 + lift + shake, 0);
  });
  return null;
}

/** The booth: a turntable, its glowing rim, and an arch of bulbs that chase round. */
function Booth({ id }: { id: CharacterId }) {
  const rim = useRef<MeshStandardMaterial>(null);
  const top = useRef<MeshStandardMaterial>(null);
  const bulbs = useRef<(Mesh | null)[]>([]);
  const arch = useRef<Group>(null);
  const t = useRef(0);
  const want = useMemo(() => new Color(), []);
  const mats = useMemo(() => [new MeshBasicMaterial({ color: '#fff6c9' }), new MeshBasicMaterial({ color: '#ffb52e' })], []);
  useEffect(() => () => mats.forEach((m) => m.dispose()), [mats]);
  const spots = useMemo(() => {
    const out: [number, number][] = [];
    for (let i = 0; i <= 26; i++) {
      const a = Math.PI * (i / 26) * 1.24 - Math.PI * 0.12;
      out.push([Math.cos(a) * 1.34, 1.22 + Math.sin(a) * 1.34]);
    }
    return out;
  }, []);
  useFrame((_, dt) => {
    t.current += dt;
    rim.current?.emissive.lerp(want.set(THEMES[id].paint), Math.min(1, dt * 6));
    top.current?.color.lerp(want.set(THEMES[id].deep), Math.min(1, dt * 6));
    // The arch grows and shrinks to fit who stands in it.
    const size = Math.max(0.74, (getCharacter(id).height + 0.1) / 2.1);
    arch.current?.scale.setScalar(arch.current.scale.x + (size - arch.current.scale.x) * Math.min(1, dt * 6));
    const step = Math.floor(t.current * 5);
    bulbs.current.forEach((b, i) => b && (b.material = mats[(i + step) % 3 ? 1 : 0]));
  });
  return (
    <group>
      <mesh position={[0, PODIUM / 2, 0]}>
        <cylinderGeometry args={[0.98, 1.08, PODIUM, 48]} />
        <meshStandardMaterial ref={top} color={THEMES[id].deep} roughness={0.35} />
      </mesh>
      <mesh position={[0, PODIUM - 0.01, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.98, 0.028, 10, 64]} />
        <meshStandardMaterial ref={rim} color="#000000" emissive={THEMES[id].paint} emissiveIntensity={1.3} />
      </mesh>
      <group ref={arch}>
      <mesh position={[0, 1.22, -0.95]} rotation={[0, 0, -Math.PI * 0.12]}>
        <torusGeometry args={[1.34, 0.085, 12, 60, Math.PI * 1.24]} />
        <meshStandardMaterial color="#2a1f52" roughness={0.3} metalness={0.2} />
      </mesh>
      {spots.map(([x, y], i) => (
        <mesh key={i} ref={(m) => void (bulbs.current[i] = m)} position={[x, y, -0.86]} material={mats[1]}>
          <sphereGeometry args={[0.036, 10, 8]} />
        </mesh>
      ))}
      </group>
    </group>
  );
}

/** `calm`: nobody moves about unless asked (less motion). */
export function CharacterStage({ id, cue, onAct, calm }: { id: CharacterId; cue: StageCue; onAct: (a: Act) => void; calm: boolean }) {
  const low = useGameStore((s) => s.quality === 'low');
  return (
    <Canvas className="stage-canvas" camera={{ fov: 28, position: [0, 1.2, 5] }} gl={{ toneMapping: ACESFilmicToneMapping, alpha: true }} dpr={[1, low ? 1.25 : 2]}>
      <StudioLight soft />
      <Booth id={id} />
      <Eye id={id} />
      <Suspense fallback={null}>
        <Show id={id} cue={cue} onAct={onAct} calm={calm} />
      </Suspense>
    </Canvas>
  );
}
