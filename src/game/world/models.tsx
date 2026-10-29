import { Component, useEffect, useMemo, type ReactNode } from 'react';
import { useLoader } from '@react-three/fiber';
import { Matrix4, Mesh, Vector3, type MeshStandardMaterial, type Object3D, type Texture } from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { modelInfo, parseModelRef } from './mapGeometry';
import { createLifetime } from './lifetime';
import { modelUrl } from './textures';

/** Loaded glTF files, freed once no mounted map uses them (see lifetime.ts for why it is counted). */
const models = createLifetime<GLTF>((gltf, url) => {
  disposeGltf(gltf);
  useLoader.clear(GLTFLoader, url);
});

/** URLs of the glTF files currently loaded (for checks in the browser console and tests). */
export const loadedModelUrls = () => models.keys();

function disposeGltf(gltf: GLTF) {
  gltf.scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    o.geometry.dispose();
    for (const m of [o.material].flat() as MeshStandardMaterial[]) {
      for (const value of Object.values(m)) if ((value as Texture)?.isTexture) (value as Texture).dispose();
      m.dispose();
    }
  });
}

const urlOf = (ref: string) => modelUrl(parseModelRef(ref).model);

/**
 * Loads (suspending) the files behind model or kit-piece references and holds them while mounted.
 * `refs` must keep the same length for a component's lifetime: there is one useLoader call per file,
 * so each file has its own cache entry that can be freed on its own. The returned array is stable.
 */
export function useModels(refs: string[]): GLTF[] {
  const urls = refs.map(urlOf);
  // Start every download at once, then wait on each in turn: no waterfall.
  urls.forEach((u) => useLoader.preload(GLTFLoader, u));
  const gltfs = urls.map((u) => useLoader(GLTFLoader, u));
  urls.forEach((u, i) => models.use(u, () => gltfs[i]));
  const key = urls.join('|');
  useEffect(() => {
    const held = key.split('|');
    held.forEach((u, i) => models.hold(u, gltfs[i]));
    return () => held.forEach((u) => models.release(u));
    // gltfs follow from key: the same files give the same objects.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return useMemo(() => gltfs, gltfs); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Loads (suspending) the file behind a model or kit-piece reference and holds it while mounted. */
export const useModel = (ref: string): GLTF => useModels([ref])[0];

/** The object a reference draws: the whole scene, or one kit piece found by its glTF node index. */
export function modelRoot(gltf: GLTF, ref: string): Object3D | undefined {
  const index = parseModelRef(ref).node === undefined ? undefined : modelInfo(ref)?.index;
  if (index === undefined) return gltf.scene;
  let found: Object3D | undefined;
  gltf.scene.traverse((o) => {
    if (!found && gltf.parser.associations.get(o)?.nodes === index) found = o;
  });
  return found;
}

/**
 * The meshes a reference draws, each with its transform relative to the model origin. A kit piece is
 * moved so its own origin is the origin; its authored rotation and scale are kept (see mapTypes).
 */
export function modelParts(gltf: GLTF, ref: string): { mesh: Mesh; matrix: Matrix4 }[] {
  const root = modelRoot(gltf, ref);
  if (!root) throw new Error(`model "${ref}" has no such piece`);
  gltf.scene.updateMatrixWorld(true);
  const origin = root === gltf.scene ? new Vector3() : new Vector3().setFromMatrixPosition(root.matrixWorld);
  const shift = new Matrix4().makeTranslation(-origin.x, -origin.y, -origin.z);
  const parts: { mesh: Mesh; matrix: Matrix4 }[] = [];
  root.traverse((o) => o instanceof Mesh && parts.push({ mesh: o, matrix: shift.clone().multiply(o.matrixWorld) }));
  return parts;
}

/** A model that fails to load (missing or corrupt file) is skipped and logged instead of crashing the scene. */
export class ModelErrorBoundary extends Component<{ model: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error(`Could not load model "${this.props.model}"`, error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
