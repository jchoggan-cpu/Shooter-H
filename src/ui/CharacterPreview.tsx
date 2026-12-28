import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ACESFilmicToneMapping, CanvasTexture, PMREMGenerator, Vector3 } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { restInput, type RigInput } from '../game/characters/CharacterRig';
import { botVariant } from '../game/characters/botVariants';
import type { CharacterRig } from '../game/characters/CharacterRig';
import { makeBotRig, makeCharacterRig } from '../game/characters/characterRigs';
import { CHARACTERS, getCharacter, type CharacterId } from '../game/characters/characters';
import { useCharacterKit } from '../game/characters/useCharacterKit';
import { useDeferredDispose } from '../game/characters/useRigDisposal';
import { TEAM_COLORS } from '../config/constants';

/** Soft studio reflections for the glossy toy plastic (the game's maps bring their own). */
export function StudioLight() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const pmrem = new PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    return () => {
      scene.environment = null;
      env.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);
  // A warm soft key from the front left, a cool fill, and two coloured rim lights from behind that outline the
  // silhouette against the bright backdrop (the stage's CSS gradient).
  return (
    <>
      <hemisphereLight args={['#fff4e0', '#8a5a3a', 1.0]} />
      <directionalLight position={[-2.5, 3.5, 4]} intensity={2.4} color="#fff1dc" />
      <directionalLight position={[3, 1.5, 3]} intensity={0.7} color="#cfe8ff" />
      <directionalLight position={[-3, 2.5, -3]} intensity={1.6} color="#ffd1f0" />
      <directionalLight position={[3, 2.5, -3]} intensity={1.6} color="#a8f0ff" />
    </>
  );
}

let shadowTexture: CanvasTexture | null = null;
/** A soft round contact shadow under a character (drawn once). */
function contactShadow(): CanvasTexture {
  if (shadowTexture) return shadowTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(60, 20, 0, 0.55)');
  grad.addColorStop(0.6, 'rgba(60, 20, 0, 0.22)');
  grad.addColorStop(1, 'rgba(60, 20, 0, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  shadowTexture = new CanvasTexture(c);
  return shadowTexture;
}

function Shadow({ x, size }: { x: number; size: number }) {
  return (
    <mesh position={[x, 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={-1}>
      <planeGeometry args={[size, size]} />
      <meshBasicMaterial map={contactShadow()} transparent depthWrite={false} />
    </mesh>
  );
}

/** One character on a slow turntable; it dances for a moment whenever it is picked. */
function Turntable({ id, x = 0, spin = true, bot }: { id: CharacterId; x?: number; spin?: boolean; bot?: number }) {
  const kit = useCharacterKit();
  const rig = useMemo<CharacterRig>(
    () => (bot !== undefined ? makeBotRig(kit, botVariant(bot), bot % 2 ? TEAM_COLORS.teal : TEAM_COLORS.pink) : makeCharacterRig(kit, id, TEAM_COLORS.pink, { shadows: false })),
    [kit, id, bot],
  );
  const inp = useRef<RigInput>({ ...restInput(), aiming: false });
  const t = useRef(0);
  useDeferredDispose(rig);
  useEffect(() => {
    t.current = 0;
  }, [id]);
  useFrame((_, dt) => {
    const d = Math.min(dt, 0.1);
    t.current += d;
    const i = inp.current;
    i.dt = d;
    i.feet.set(x, 0, 0);
    // Faces the camera (yaw π), swinging gently either way.
    i.yaw = Math.PI + (spin ? Math.sin(t.current * 0.6) * 0.7 : 0);
    i.special = spin && t.current > 0.3 && t.current < 2.6 ? 'dance' : 'none';
    i.lookAt = i.special === 'none' ? lookTarget : null;
    rig.update(i);
  });
  return (
    <>
      <primitive object={rig.root} />
      <Shadow x={x} size={bot !== undefined ? 1.2 : getCharacter(id).radius * 3.4} />
    </>
  );
}
const lookTarget = new Vector3(0, 1.3, 4);

/** Frames the camera on the picked character (small ones get a closer camera). */
function Framing({ id }: { id: CharacterId }) {
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    const h = getCharacter(id).height;
    camera.position.set(0, h * 0.62, 0.35 + h * 2.05);
    camera.lookAt(0, h * 0.5, 0);
  }, [camera, id]);
  return null;
}

/** The start screen's 3D preview of the picked character. */
export function CharacterPreview({ id }: { id: CharacterId }) {
  return (
    <Canvas className="character-preview" camera={{ fov: 30, position: [0, 1.2, 4] }} gl={{ toneMapping: ACESFilmicToneMapping, alpha: true }} dpr={[1, 2]}>
      <StudioLight />
      <Framing id={id} />
      <Suspense fallback={null}>
        <Turntable key={id} id={id} />
      </Suspense>
    </Canvas>
  );
}

/** Everyone side by side (`?lineup` on the start screen, for screenshots and comparing sizes). */
export function CharacterLineup({ bots = false }: { bots?: boolean }) {
  const gap = 1.2;
  const x0 = (-(CHARACTERS.length - 1) * gap) / 2;
  return (
    <Canvas className="character-lineup" camera={{ fov: 30, position: [0, 1.1, 7.6] }} gl={{ toneMapping: ACESFilmicToneMapping, alpha: true }} dpr={[1, 2]} onCreated={({ camera }) => camera.lookAt(0, 0.82, 0)}>
      <StudioLight />
      <Suspense fallback={null}>
        {CHARACTERS.map((c, i) => (
          <Turntable key={c.id} id={c.id} x={x0 + i * gap} spin={false} bot={bots ? i * 3 + 1 : undefined} />
        ))}
      </Suspense>
    </Canvas>
  );
}
