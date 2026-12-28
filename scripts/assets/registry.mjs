// Builds src/game/world/assetRegistry.generated.ts and public/CREDITS.md from assets/lock/ and
// the files in public/. Works offline. `--check` regenerates in memory and fails if the committed
// files differ or any asset file's checksum doesn't match the lock (CI runs this).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { KHRONOS_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';
import { Box3, Matrix4, Vector3 } from 'three';
import { CREDITS_PATH, MODEL_DIR, REGISTRY_PATH, ROOT, loadManifests, md5File, readLock } from './common.mjs';

const check = process.argv.includes('--check');
const lock = readLock();
const problems = [];

// Every manifest entry must be downloaded, and nothing may be downloaded that no manifest lists.
const manifests = loadManifests(0);
const wanted = { textures: new Set(manifests.textures), models: new Set([...manifests.models.map(([id]) => id), ...manifests.github.map((g) => g.id)]) };
for (const kind of ['textures', 'models']) {
  for (const id of wanted[kind]) if (!lock[kind][id]) problems.push(`${kind} "${id}" is in a manifest but not downloaded (run npm run assets:fetch)`);
  for (const id of Object.keys(lock[kind])) if (!wanted[kind].has(id)) problems.push(`${kind} "${id}" is downloaded but no manifest lists it (run npm run assets:fetch to remove it)`);
}

// What decides a model's bytes (triangle budget, texture size) must match its manifest, or the file is stale.
for (const [id, maxTriangles, textureSize] of manifests.models) {
  const e = lock.models[id];
  if (!e) continue;
  if (e.maxTriangles !== maxTriangles) problems.push(`model "${id}" was built with maxTriangles ${e.maxTriangles} but its manifest asks for ${maxTriangles} (run npm run assets:fetch)`);
  if (e.textureSize !== textureSize) problems.push(`model "${id}" was built with textureSize ${e.textureSize} but its manifest asks for ${textureSize} (run npm run assets:fetch)`);
}

// GitHub-sourced models: the lock must record the same pinned commit, source hashes, animations and budget as the manifest.
for (const g of manifests.github) {
  const e = lock.models[g.id];
  if (!e) continue;
  const same = e.origin === 'github' && e.commit === g.commit && e.maxTriangles === g.maxTriangles && e.license === g.license
    && JSON.stringify(e.sourceSha256) === JSON.stringify(g.files) && JSON.stringify(e.animations) === JSON.stringify(g.animations)
    && JSON.stringify(e.keepTranslation ?? []) === JSON.stringify(g.keepTranslation ?? []);
  if (!same) problems.push(`model "${g.id}" was built from a different commit, files, animations, kept translations or budget than its manifest asks for (run npm run assets:fetch)`);
  if (e.license !== 'CC0-1.0') problems.push(`model "${g.id}" is not CC0-1.0`);
}

for (const entry of [...Object.values(lock.textures), ...Object.values(lock.models)]) {
  for (const [rel, hash] of Object.entries(entry.files)) {
    const path = join(ROOT, 'public', rel);
    if (!existsSync(path)) problems.push(`missing ${rel}`);
    else if (md5File(path) !== hash) problems.push(`checksum changed for ${rel} (re-run npm run assets:fetch)`);
  }
}

const round = (v) => Math.round(v * 1000) / 1000;
/** Pretty JSON with number arrays (bounds) kept on one line, so the registry stays compact and readable. */
const toJson = (value) =>
  JSON.stringify(value, null, 2).replace(/\[\s+(-?[\d.e+-]+(?:,\s+-?[\d.e+-]+)*)\s+\]/g, (_, inner) => `[${inner.split(/,\s+/).join(', ')}]`);
const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS);
const primitiveTriangles = (p) => (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;

/**
 * The pieces of a kit: the scene's top-level nodes (looking through a lone mesh-less wrapper node).
 * Each is recorded by its glTF node index (the runtime finds it through GLTFLoader's associations, which
 * avoids the loader's name sanitising), with its bounds measured from the node's own origin: a placed
 * piece keeps its authored rotation and scale and only its position within the file is dropped.
 */
function kitNodes(doc, scene) {
  let roots = scene.listChildren();
  while (roots.length === 1 && !roots[0].getMesh() && roots[0].listChildren().length) roots = roots[0].listChildren();
  const allNodes = doc.getRoot().listNodes();
  const nodes = {};
  for (const node of roots) {
    const name = node.getName();
    if (!name) continue;
    if (name.includes('#')) problems.push(`model node "${name}" contains "#", which map references use as a separator`);
    if (nodes[name]) problems.push(`split model has two nodes named "${name}"; rename one in the source or don't split it`);
    const origin = new Vector3().setFromMatrixPosition(new Matrix4().fromArray(node.getWorldMatrix()));
    const box = new Box3();
    let triangles = 0;
    node.traverse((n) => {
      const mesh = n.getMesh();
      if (!mesh) return;
      const m = new Matrix4().fromArray(n.getWorldMatrix());
      const v = new Vector3();
      for (const p of mesh.listPrimitives()) {
        triangles += primitiveTriangles(p);
        const pos = p.getAttribute('POSITION');
        for (let i = 0; i < pos.getCount(); i++) box.expandByPoint(v.fromArray(pos.getElement(i, [])).applyMatrix4(m).sub(origin));
      }
    });
    if (box.isEmpty()) continue;
    nodes[name] = {
      index: allNodes.indexOf(node),
      min: box.min.toArray().map(round),
      max: box.max.toArray().map(round),
      triangles: Math.round(triangles),
    };
  }
  return nodes;
}

const models = {};
for (const [id, entry] of Object.entries(lock.models)) {
  const path = join(MODEL_DIR, `${id}.glb`);
  if (!existsSync(path)) continue;
  const doc = await io.read(path);
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  const { min, max } = getBounds(scene);
  const triangles = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + primitiveTriangles(p), 0);
  models[id] = { name: entry.name, min: min.map(round), max: max.map(round), triangles: Math.round(triangles) };
  if (manifests.split.has(id)) {
    const nodes = kitNodes(doc, scene);
    if (Object.keys(nodes).length < 2) problems.push(`model "${id}" is marked split but has fewer than two named pieces`);
    models[id].nodes = nodes;
  }
}
const textures = Object.fromEntries(
  Object.entries(lock.textures).map(([id, e]) => [id, { name: e.name, sizeMetres: e.sizeMetres }]),
);

const registry = `// Generated by scripts/assets/registry.mjs from assets/lock/. Do not edit by hand:
// run \`npm run assets:registry\`. CI fails if this file is out of date.

/** Photo texture sets in public/textures/<id>/ (color, normal, roughness). sizeMetres = real-world tile size. */
export const TEXTURE_SETS = ${toJson(textures)} as const;

/**
 * Models in public/models/<id>.glb. min/max = bounding box in metres at scale 1; triangles = whole file.
 * Models a manifest marks \`"split": true\` (kits) also list their pieces under \`nodes\`, placeable as
 * \`'<model>#<node>'\`: index = glTF node index, min/max measured from the piece's own origin.
 */
export const MODELS = ${toJson(models)} as const;
`;

const credit = (e) => `| [${e.name}](${e.source}) | ${e.authors.join(', ')} | ${e.license} |`;
const githubModels = Object.values(lock.models).filter((e) => e.origin === 'github');
const polyHavenModels = Object.values(lock.models).filter((e) => e.origin !== 'github');
const githubCredit = (e) =>
  `| [${e.name}](${e.source}) | ${e.authors.join(', ')} | ${e.license} ([licence file](${e.licenseEvidence})) | [${e.repo.replace('https://github.com/', '')}](${e.repo}) at \`${e.commit.slice(0, 12)}\` |`;
const credits = `# Asset credits

Every asset here is licensed CC0 (public domain): free to use for any purpose, no attribution required. We
credit the authors anyway. Textures and map models come from [Poly Haven](https://polyhaven.com); the character
rig and animations come from [Quaternius](https://quaternius.com) through a GitHub mirror pinned to a commit.
Generated by scripts/assets/registry.mjs.

## Textures

| Asset | Authors | License |
| --- | --- | --- |
${Object.values(lock.textures).map(credit).join('\n')}

## Models

| Asset | Authors | License |
| --- | --- | --- |
${polyHavenModels.map(credit).join('\n')}

## Characters and animations

| Asset | Authors | License | Fetched from |
| --- | --- | --- | --- |
${githubModels.map(githubCredit).join('\n')}
`;

for (const [path, text] of [[REGISTRY_PATH, registry], [CREDITS_PATH, credits]]) {
  if (!check) writeFileSync(path, text);
  else if (!existsSync(path) || readFileSync(path, 'utf8') !== text) problems.push(`${path.slice(ROOT.length + 1)} is out of date (run npm run assets:registry)`);
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(check ? 'assets OK' : `wrote registry: ${Object.keys(textures).length} textures, ${Object.keys(models).length} models`);
