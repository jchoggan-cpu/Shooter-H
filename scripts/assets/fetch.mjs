// Downloads the CC0 assets listed in assets/manifests/*.json from Poly Haven into public/,
// processes models into single optimised .glb files, and records each one in assets/lock/<kind>/<id>.json.
// Run with `npm run assets:fetch` (needs network access to api.polyhaven.com and dl.polyhaven.org).
// The npm script passes --use-env-proxy so Node's fetch honours HTTPS_PROXY (needed in proxied cloud
// sandboxes; a no-op elsewhere). That flag needs Node 22.21+ or 24.
// Already-downloaded assets are skipped, so re-running only fetches what's new.
// Afterwards run `npm run assets:registry` to regenerate the TypeScript registry and credits.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { dedup, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { MANIFEST_DIR, MODEL_DIR, TEXTURE_DIR, md5, md5File, readJson, readLock, writeLockEntry } from './common.mjs';

const API = 'https://api.polyhaven.com';
/** Refuse sources so heavy that downloading and simplifying them is impractical. */
const MAX_SOURCE_POLYCOUNT = 3_000_000;
const DEFAULT_MAX_TRIANGLES = 15_000;

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  return res.json();
}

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

function loadManifests() {
  const textures = new Set();
  const models = new Map();
  for (const file of readdirSync(MANIFEST_DIR).filter((f) => f.endsWith('.json'))) {
    const m = readJson(join(MANIFEST_DIR, file));
    for (const id of m.textures ?? []) textures.add(id);
    for (const entry of m.models ?? []) {
      const { id, maxTriangles = DEFAULT_MAX_TRIANGLES } = typeof entry === 'string' ? { id: entry } : entry;
      models.set(id, Math.max(models.get(id) ?? 0, maxTriangles));
    }
  }
  return { textures: [...textures].sort(), models: [...models].sort(([a], [b]) => a.localeCompare(b)) };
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

async function fetchModel(id, maxTriangles, lock) {
  const out = join(MODEL_DIR, `${id}.glb`);
  if (lock.models[id]?.maxTriangles === maxTriangles && existsSync(out)) return;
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
    const io = new NodeIO();
    const doc = await io.read(join(tmp, `${id}.gltf`));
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
      sourceTriangles: Math.round(before),
      files: { [`models/${id}.glb`]: md5File(out) },
    };
    writeLockEntry('models', id, lock.models[id]);
    console.log(`model ${id}: ${Math.round(before)} -> ${Math.round(triangles())} triangles`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const lock = readLock();
const { textures, models } = loadManifests();
const failures = [];
for (const id of textures) await fetchTexture(id, lock).catch((e) => failures.push(e.message));
for (const [id, max] of models) await fetchModel(id, max, lock).catch((e) => failures.push(e.message));
if (failures.length) {
  console.error(`\n${failures.length} asset(s) failed:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
