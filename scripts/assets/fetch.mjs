// Downloads the CC0 assets listed in assets/manifests/*.json into public/: textures and models from Poly Haven,
// and `github` entries (CC0 characters and animations) from a GitHub repository pinned to a commit, checked against
// the SHA-256 the manifest records. Models become single optimised .glb files; each asset is recorded in
// assets/lock/<kind>/<id>.json. Run with `npm run assets:fetch` (needs network access to api.polyhaven.com and
// dl.polyhaven.org, and to raw.githubusercontent.com for `github` entries).
// The npm script passes --use-env-proxy so Node's fetch honours HTTPS_PROXY (needed in proxied cloud
// sandboxes; a no-op elsewhere). That flag needs Node 22.21+ or 24.
// Already-downloaded assets are skipped, so re-running only fetches what's new, and assets no manifest
// lists any more are deleted.
// Afterwards run `npm run assets:registry` to regenerate the TypeScript registry and credits.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { KHRONOS_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, quantize, resample, simplify, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { DEFAULT_MAX_TRIANGLES, LOCK_DIR, MODEL_DIR, ROOT, TEXTURE_DIR, loadManifests, md5, md5File, readLock, sha256, writeLockEntry } from './common.mjs';

const API = 'https://api.polyhaven.com';
/** Refuse sources so heavy that downloading and simplifying them is impractical. */
const MAX_SOURCE_POLYCOUNT = 3_000_000;

const getJson = async (url) => JSON.parse((await download({ url })).toString('utf8'));

/** `--refetch id1,id2` re-downloads those models even if they are already up to date. */
const refetchArg = process.argv.indexOf('--refetch');
const refetchValue = refetchArg > 0 ? process.argv[refetchArg + 1] : undefined;
if (refetchArg > 0 && (!refetchValue || refetchValue.startsWith('--'))) {
  console.error('--refetch needs a comma-separated list of model ids, e.g. --refetch fern_02,Barrel_01');
  process.exit(1);
}
const REFETCH = new Set(refetchValue ? refetchValue.split(',') : []);

/**
 * Poly Haven's glTFs give foliage a JPEG base colour with no alpha and ship the leaf cut-out as a
 * separate "alpha" map, so without this merge grass and leaves render as opaque cards.
 * For each blended/masked material, its `<set>_diff` texture is matched with the `<set>_alpha` map
 * and replaced by a lossless RGBA PNG. A material with no alpha map is left as it is, with a warning.
 * (recompressTextures then shrinks it again.) Output is byte-identical across runs with the same sharp/libvips build (checked when this was added).
 */
async function mergeAlphaMaps(doc, id, files) {
  const keys = Object.fromEntries(Object.keys(files).map((k) => [k.toLowerCase(), k]));
  for (const material of doc.getRoot().listMaterials()) {
    const tex = material.getBaseColorTexture();
    if (material.getAlphaMode() === 'OPAQUE' || !tex || tex.getMimeType() !== 'image/jpeg') continue;
    const set = (tex.getURI() || tex.getName()).split('/').pop().replace(`${id}_`, '').replace(/_1k\.jpg$/, '');
    const alphaKey = keys[set.replace(/diff$/, 'alpha')];
    const file = alphaKey && files[alphaKey]?.['1k']?.png;
    if (!file) {
      console.warn(`model ${id}: ${material.getAlphaMode()} material "${material.getName()}" has no 1k alpha map; left as is`);
      continue;
    }
    const { width, height } = await sharp(tex.getImage()).metadata();
    const alpha = await sharp(await download(file)).greyscale().resize(width, height).extractChannel(0).raw().toBuffer();
    // Interleave by hand: sharp's joinChannel + png() wrote a 3-band PNG here, silently dropping the alpha.
    const rgb = await sharp(tex.getImage()).removeAlpha().raw().toBuffer();
    const rgba = Buffer.alloc(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      rgba[i * 4] = rgb[i * 3];
      rgba[i * 4 + 1] = rgb[i * 3 + 1];
      rgba[i * 4 + 2] = rgb[i * 3 + 2];
      rgba[i * 4 + 3] = alpha[i];
    }
    const png = await sharp(rgba, { raw: { width, height, channels: 4 } }).png().toBuffer();
    tex.setImage(png).setMimeType('image/png').setURI(tex.getURI().replace(/\.jpg$/, '.png'));
  }
}

/**
 * Shrinks and re-encodes every texture embedded in the model so downloads stay small:
 * longest edge capped at `textureSize` (never upscaled), opaque maps as JPEG (an existing JPEG that already fits and is smaller than the re-encode is kept) (quality 85, normal maps 90 with
 * full-resolution chroma), textures that really carry transparency (foliage) kept as lossless PNG.
 * Deterministic for a given sharp/libvips build.
 */
async function recompressTextures(doc, textureSize) {
  const normals = new Set(doc.getRoot().listMaterials().map((m) => m.getNormalTexture()).filter(Boolean));
  for (const tex of doc.getRoot().listTextures()) {
    const input = tex.getImage();
    const { width, height, channels } = await sharp(input).metadata();
    const hasAlpha = channels === 4;
    const resize = Math.max(width, height) > textureSize;
    let img = sharp(input);
    if (resize) img = img.resize({ width: textureSize, height: textureSize, fit: 'inside', kernel: 'lanczos3' });
    const translucent = hasAlpha && (await sharp(input).stats()).channels[3].min < 255;
    const base = (tex.getURI() || tex.getName() || 'texture').replace(/\.(png|jpe?g)$/i, '');
    if (translucent) {
      tex.setImage(await img.png({ compressionLevel: 9, effort: 10 }).toBuffer()).setMimeType('image/png').setURI(`${base}.png`);
    } else {
      const jpeg = normals.has(tex) ? { quality: 90, chromaSubsampling: '4:4:4' } : { quality: 85 };
      const out = await img.removeAlpha().jpeg({ ...jpeg, mozjpeg: true }).toBuffer();
      // A JPEG that already fits and is smaller than our re-encode stays as it is (no generation loss, no growth).
      if (!resize && tex.getMimeType() === 'image/jpeg' && out.length >= input.length) continue;
      tex.setImage(out).setMimeType('image/jpeg').setURI(`${base}.jpg`);
    }
  }
}

/**
 * Some Poly Haven models carry every level of detail as sibling nodes (`rock_LOD0` ... `rock_LOD3`),
 * which would all draw on top of each other. Keep only the most detailed level of each such group;
 * the triangle budget then simplifies that one. Nodes without a `_LOD<n>` suffix are untouched.
 */
function keepBestLods(doc) {
  const groups = new Map();
  for (const node of doc.getRoot().listNodes()) {
    const m = node.getName().match(/^(.*)_LOD(\d+)$/i);
    if (!m) continue;
    if (!groups.has(m[1])) groups.set(m[1], []);
    groups.get(m[1]).push({ node, level: Number(m[2]) });
  }
  let removed = 0;
  for (const list of groups.values()) {
    const best = Math.min(...list.map((l) => l.level));
    for (const { node, level } of list) if (level !== best) (node.dispose(), removed++);
  }
  return removed;
}

/** Fetch with up to 4 attempts and exponential backoff; verifies the md5 when one is given. */
async function download({ url, md5: expected }) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status} for ${url}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (expected && md5(buf) !== expected) throw new Error(`checksum mismatch for ${url}`);
      return buf;
    } catch (e) {
      if (attempt >= 4) throw e;
      await new Promise((r) => setTimeout(r, 2000 * 2 ** (attempt - 1)));
    }
  }
}

const creditOf = (id, info) => ({
  id,
  name: info.name,
  authors: Object.keys(info.authors ?? {}),
  source: `https://polyhaven.com/a/${id}`,
  license: 'CC0-1.0',
});

async function fetchTexture(id, lock) {
  const dir = join(TEXTURE_DIR, id);
  if (lock.textures[id] && existsSync(join(dir, 'color.jpg'))) return;
  const [info, files] = await Promise.all([getJson(`${API}/info/${id}`), getJson(`${API}/files/${id}`)]);
  mkdirSync(dir, { recursive: true });
  const channels = { color: files.Diffuse, normal: files.nor_gl, roughness: files.Rough };
  const hashes = {};
  for (const [channel, entry] of Object.entries(channels)) {
    const file = entry?.['1k']?.jpg;
    if (!file) throw new Error(`texture ${id} has no 1k ${channel} jpg`);
    writeFileSync(join(dir, `${channel}.jpg`), await download(file));
    hashes[`textures/${id}/${channel}.jpg`] = md5File(join(dir, `${channel}.jpg`));
  }
  // Poly Haven gives the photographed area in millimetres; it sets how big one tile is in the world.
  lock.textures[id] = { ...creditOf(id, info), sizeMetres: (info.dimensions?.[0] ?? 2000) / 1000, files: hashes };
  writeLockEntry('textures', id, lock.textures[id]);
  console.log(`texture ${id}`);
}

async function fetchModel(id, maxTriangles, textureSize, lock) {
  const out = join(MODEL_DIR, `${id}.glb`);
  if (lock.models[id]?.maxTriangles === maxTriangles && lock.models[id]?.textureSize === textureSize && existsSync(out) && !REFETCH.has(id)) return;
  const [info, files] = await Promise.all([getJson(`${API}/info/${id}`), getJson(`${API}/files/${id}`)]);
  if ((info.polycount ?? 0) > MAX_SOURCE_POLYCOUNT)
    throw new Error(`model ${id} has ${info.polycount} polygons; pick one under ${MAX_SOURCE_POLYCOUNT}`);
  const gltf = files.gltf?.['1k']?.gltf;
  if (!gltf) throw new Error(`model ${id} has no 1k glTF`);

  const tmp = mkdtempSync(join(tmpdir(), `ph-${id}-`));
  try {
    writeFileSync(join(tmp, `${id}.gltf`), await download(gltf));
    for (const [rel, file] of Object.entries(gltf.include ?? {})) {
      mkdirSync(dirname(join(tmp, rel)), { recursive: true });
      writeFileSync(join(tmp, rel), await download(file));
    }
    await MeshoptSimplifier.ready;
    const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS);
    const doc = await io.read(join(tmp, `${id}.gltf`));
    const lods = keepBestLods(doc);
    if (lods) await doc.transform(prune());
    // A transmissive material makes three.js redraw every opaque mesh into an extra pass each frame
    // (it doubled the station's draw calls), so drop it; the glass falls back to its base colour.
    doc.getRoot().listExtensionsUsed().find((e) => e.extensionName === 'KHR_materials_transmission')?.dispose();
    await mergeAlphaMaps(doc, id, files);
    await recompressTextures(doc, textureSize);
    const triangles = () =>
      doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())
        .reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
    const before = triangles();
    await doc.transform(dedup(), weld());
    if (before > maxTriangles) {
      await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: maxTriangles / before, error: 0.02, lockBorder: false }));
    }
    await doc.transform(prune());
    mkdirSync(MODEL_DIR, { recursive: true });
    await io.write(out, doc);
    lock.models[id] = {
      ...creditOf(id, info),
      maxTriangles,
      textureSize,
      sourceTriangles: Math.round(before),
      files: { [`models/${id}.glb`]: md5File(out) },
    };
    writeLockEntry('models', id, lock.models[id]);
    console.log(`model ${id}: ${Math.round(before)} -> ${Math.round(triangles())} triangles`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * A CC0 rigged model with animations from a GitHub repository, pinned to a commit: every listed file is fetched from
 * raw.githubusercontent.com at that commit and must match the SHA-256 in the manifest (so a changed upstream file
 * can never slip in). Then only the listed animations are kept, renamed; their scale tracks and the translation
 * tracks of every bone but `keepTranslation` are dropped (constant in the source, and the game sets body proportions
 * through bone scale); keys are resampled (redundant keys removed); the mesh is simplified to `maxTriangles`; and
 * vertex data is quantized (KHR_mesh_quantization, which three.js reads natively). The repository's licence file
 * is one of the checked files, and the lock records repo, commit, licence and every source hash.
 */
async function fetchGithubModel(entry, lock) {
  const { id } = entry;
  const out = join(MODEL_DIR, `${id}.glb`);
  const sourceHashes = Object.fromEntries(Object.entries(entry.files).map(([path, hash]) => [path, hash]));
  const prev = lock.models[id];
  const same = prev && prev.commit === entry.commit && prev.maxTriangles === entry.maxTriangles && JSON.stringify(prev.sourceSha256) === JSON.stringify(sourceHashes)
    && JSON.stringify(prev.animations) === JSON.stringify(entry.animations)
    && JSON.stringify(prev.keepTranslation ?? []) === JSON.stringify(entry.keepTranslation ?? []);
  if (same && existsSync(out) && !REFETCH.has(id)) return;
  if (!entry.files[entry.entry]) throw new Error(`github model ${id}: entry file ${entry.entry} is not in files`);
  if (!entry.files[entry.licenseFile]) throw new Error(`github model ${id}: licence file ${entry.licenseFile} is not in files`);
  const tmp = mkdtempSync(join(tmpdir(), `gh-${id}-`));
  try {
    for (const [rel, hash] of Object.entries(entry.files)) {
      const url = `https://raw.githubusercontent.com/${entry.repo}/${entry.commit}/${rel.split('/').map(encodeURIComponent).join('/')}`;
      const buf = await download({ url });
      const got = sha256(buf);
      if (got !== hash) throw new Error(`github model ${id}: ${rel} has SHA-256 ${got}, manifest says ${hash}`);
      if (rel === entry.licenseFile && !/CC0 1\.0 Universal/.test(buf.toString('utf8'))) throw new Error(`github model ${id}: ${rel} is not the CC0 1.0 licence`);
      const path = resolve(tmp, rel);
      if (!path.startsWith(resolve(tmp) + sep)) throw new Error(`github model ${id}: refusing path ${rel}`);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, buf);
    }
    await MeshoptSimplifier.ready;
    const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS);
    const doc = await io.read(join(tmp, entry.entry));
    const keep = entry.animations ?? {};
    const keepTranslation = new Set(entry.keepTranslation ?? []);
    for (const anim of doc.getRoot().listAnimations()) {
      const name = keep[anim.getName()];
      if (!name) {
        anim.dispose();
        continue;
      }
      anim.setName(name);
      for (const ch of anim.listChannels()) {
        const path = ch.getTargetPath();
        if (path === 'scale' || (path === 'translation' && !keepTranslation.has(ch.getTargetNode()?.getName()))) {
          ch.getSampler()?.dispose();
          ch.dispose();
        }
      }
    }
    const missing = Object.values(keep).filter((n) => !doc.getRoot().listAnimations().some((a) => a.getName() === n));
    if (missing.length) throw new Error(`github model ${id}: animations not found: ${missing.join(', ')}`);
    await doc.transform(prune(), resample({ tolerance: 1e-4 }), prune());
    const triangles = () =>
      doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())
        .reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
    const before = triangles();
    await doc.transform(dedup(), weld());
    if (before > entry.maxTriangles) {
      await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: entry.maxTriangles / before, error: 0.01, lockBorder: true }));
    }
    await doc.transform(prune(), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeWeight: 8 }), dedup());
    // Resampling and quantizing leave the replaced accessors attached only to the document root, which prune keeps;
    // they are dead weight (about 60% of the file), so drop them.
    const used = new Set();
    for (const mesh of doc.getRoot().listMeshes())
      for (const prim of mesh.listPrimitives()) [prim.getIndices(), ...prim.listAttributes()].forEach((a) => used.add(a));
    for (const skin of doc.getRoot().listSkins()) used.add(skin.getInverseBindMatrices());
    for (const anim of doc.getRoot().listAnimations()) for (const smp of anim.listSamplers()) used.add(smp.getInput()).add(smp.getOutput());
    for (const a of doc.getRoot().listAccessors()) if (!used.has(a)) a.dispose();
    mkdirSync(MODEL_DIR, { recursive: true });
    await io.write(out, doc);
    lock.models[id] = {
      id,
      name: entry.name,
      authors: entry.authors,
      source: entry.source,
      license: entry.license,
      origin: 'github',
      repo: `https://github.com/${entry.repo}`,
      commit: entry.commit,
      licenseEvidence: `https://github.com/${entry.repo}/blob/${entry.commit}/${entry.licenseFile}`,
      sourceSha256: sourceHashes,
      animations: entry.animations,
      keepTranslation: entry.keepTranslation ?? [],
      maxTriangles: entry.maxTriangles,
      sourceTriangles: Math.round(before),
      files: { [`models/${id}.glb`]: md5File(out) },
    };
    writeLockEntry('models', id, lock.models[id]);
    console.log(`model ${id} (github ${entry.repo}@${entry.commit.slice(0, 7)}): ${Math.round(before)} -> ${Math.round(triangles())} triangles`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const lock = readLock();
const { textures, models, github } = loadManifests();

// Delete assets no manifest asks for any more, so unused files never linger in the repo.
const wanted = { textures: new Set(textures), models: new Set([...models.map(([id]) => id), ...github.map((g) => g.id)]) };
for (const kind of ['textures', 'models']) {
  for (const [id, entry] of Object.entries(lock[kind])) {
    if (wanted[kind].has(id)) continue;
    for (const rel of Object.keys(entry.files)) {
      const path = resolve(ROOT, 'public', rel);
      if (!path.startsWith(resolve(ROOT, 'public') + sep)) throw new Error(`refusing to delete ${rel}: outside public/`);
      rmSync(path, { force: true });
    }
    if (kind === 'textures') rmSync(join(TEXTURE_DIR, id), { recursive: true, force: true });
    rmSync(join(LOCK_DIR, kind, `${id}.json`), { force: true });
    delete lock[kind][id];
    console.log(`removed unused ${kind.slice(0, -1)} ${id}`);
  }
}

const failures = [];
for (const id of textures) await fetchTexture(id, lock).catch((e) => failures.push(e.message));
for (const [id, max, size] of models) await fetchModel(id, max, size, lock).catch((e) => failures.push(e.message));
for (const entry of github) await fetchGithubModel(entry, lock).catch((e) => failures.push(e.message));
if (failures.length) {
  console.error(`\n${failures.length} asset(s) failed:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
