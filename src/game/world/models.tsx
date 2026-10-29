import { Component, type ReactNode } from 'react';
import { useLoader } from '@react-three/fiber';
import { Matrix4, Mesh, Vector3, type MeshStandardMaterial, type Object3D, type Texture } from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { modelInfo, parseModelRef } from './mapGeometry';
import { modelUrl } from './textures';

/** glTFs loaded for the current map, so they can be freed from the GPU when the map unloads. */
const loadedModels = new Map<string, GLTF>();

/** Loads (suspending) the file behind a model or kit-piece reference. */
export function useModel(ref: string): GLTF {
  const url = modelUrl(parseModelRef(ref).model);
  const gltf = useLoader(GLTFLoader, url);
  loadedModels.set(url, gltf);
  return gltf;
}

/** Loads several files at once (one suspension instead of a waterfall). */
export function useModels(refs: string[]): GLTF[] {
  const urls = [...new Set(refs.map((r) => modelUrl(parseModelRef(r).model)))];
  const gltfs = useLoader(GLTFLoader, urls);
  urls.forEach((u, i) => loadedModels.set(u, gltfs[i]));
  return refs.map((r) => gltfs[urls.indexOf(modelUrl(parseModelRef(r).model))]);
}

export function disposeModels() {
  for (const [url, gltf] of loadedModels) {
    gltf.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.geometry.dispose();
      for (const m of [o.material].flat() as MeshStandardMaterial[]) {
        for (const value of Object.values(m)) if ((value as Texture)?.isTexture) (value as Texture).dispose();
        m.dispose();
      }
    });
    useLoader.clear(GLTFLoader, url);
  }
  loadedModels.clear();
}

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
