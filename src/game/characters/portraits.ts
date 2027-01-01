import { DirectionalLight, HemisphereLight, PerspectiveCamera, PMREMGenerator, Scene, Vector3, WebGLRenderer, ACESFilmicToneMapping } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { create } from 'zustand';
import { TEAM_COLORS } from '../../config/constants';
import type { BotFace } from './botVariants';
import type { CharacterKit } from './characterKit';
import { makeCharacterRig } from './characterRigs';
import type { CharacterId } from './characters';
import { restInput } from './CharacterRig';

/**
 * Face pictures of the whole roster for the character pages and lobby cards: taken once per page, as they are
 * needed, from the real 3D characters (so they can never look different from the game), each at rest and beaming. One
 * head per turn of the event loop, in a small WebGL canvas of their own that is thrown away afterwards.
 */
export type Portrait = { rest: string; cheer: string };
export const usePortraits = create<Partial<Record<CharacterId, Portrait>>>(() => ({}));

const SIZE = 224;
const queue: CharacterId[] = [];
let busy = false;

/** The studio: where the pictures are taken. `shoot` gives one head's picture as a data address. */
export function portraitStudio(kit: CharacterKit, size = SIZE) {
  const gl = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  gl.setPixelRatio(1);
  gl.setSize(size, size, false);
  gl.toneMapping = ACESFilmicToneMapping;
  const scene = new Scene();
  const pmrem = new PMREMGenerator(gl);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.5;
  const light = (color: string, power: number, x: number, y: number, z: number) => {
    const l = new DirectionalLight(color, power);
    l.position.set(x, y, z);
    scene.add(l);
  };
  scene.add(new HemisphereLight('#fff4e0', '#8a5a3a', 0.8));
  light('#fff1dc', 1.7, -2.5, 3.5, 4);
  light('#ffd1f0', 1.6, -3, 2.5, -3);
  light('#a8f0ff', 1.6, 3, 2.5, -3);
  const camera = new PerspectiveCamera(22, 1, 0.1, 20);
  const head = new Vector3();

  /** One character posing: `take` draws it with `face`. */
  const sitter = (id: CharacterId) => {
    const rig = makeCharacterRig(kit, id, TEAM_COLORS.pink, { shadows: false });
    scene.add(rig.root);
    const inp = { ...restInput(), aiming: false, yaw: Math.PI - 0.32 };
    for (let i = 0; i < 12; i++) rig.update({ ...inp, dt: 1 / 30 });
    rig.root.updateMatrixWorld(true);
    rig.bones.head.getWorldPosition(head);
    // (Captain Glub's face is the goldfish inside the dome: closer in.)
    const r = rig.look.headRadius * rig.scale * (id === 'glub' ? 0.82 : 1);
    const y = rig.look.headY * rig.scale;
    camera.position.set(head.x, y + r * 0.25, head.z + r * 7.6);
    camera.lookAt(head.x, y + r * 0.1, head.z);
    return {
      take(face: BotFace): string {
        rig.showFace(face);
        gl.render(scene, camera);
        return gl.domElement.toDataURL('image/png');
      },
      done() {
        rig.dispose();
      },
    };
  };
  const close = () => {
    env.dispose();
    pmrem.dispose();
    gl.dispose();
    gl.forceContextLoss();
  };
  return { sitter, close };
}

/** Takes the pictures asked for that aren't there yet, one after another (the lobbies need one face, not seven). */
export function takePortraits(kit: CharacterKit, ids: readonly CharacterId[]): void {
  for (const id of ids) if (!usePortraits.getState()[id] && !queue.includes(id)) queue.push(id);
  if (!busy && queue.length) void work(kit);
}

async function work(kit: CharacterKit): Promise<void> {
  busy = true;
  let studio: ReturnType<typeof portraitStudio> | null = null;
  try {
    studio = portraitStudio(kit);
    for (let id = queue[0]; id; id = queue[0]) {
      // A breath between heads, so taps and animations carry on.
      await new Promise((done) => setTimeout(done, 40));
      const s = studio.sitter(id);
      usePortraits.setState({ [id]: { rest: s.take('happy'), cheer: s.take('cheer') } });
      s.done();
      queue.shift();
    }
  } catch {
    // No picture (a browser out of WebGL canvases): the cards show names and colours without one.
    queue.length = 0;
  } finally {
    studio?.close();
  }
  busy = false;
}
