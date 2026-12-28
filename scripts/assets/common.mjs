// Shared paths and helpers for the asset scripts.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const MANIFEST_DIR = join(ROOT, 'assets', 'manifests');
/** One small JSON file per asset (assets/lock/<kind>/<id>.json), so parallel fetches never clash. */
export const LOCK_DIR = join(ROOT, 'assets', 'lock');
export const TEXTURE_DIR = join(ROOT, 'public', 'textures');
export const MODEL_DIR = join(ROOT, 'public', 'models');
export const REGISTRY_PATH = join(ROOT, 'src', 'game', 'world', 'assetRegistry.generated.ts');
export const CREDITS_PATH = join(ROOT, 'public', 'CREDITS.md');

export const md5 = (buf) => createHash('md5').update(buf).digest('hex');
export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
export const md5File = (path) => md5(readFileSync(path));
export const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
export const TEXTURE_CHANNELS = ['color', 'normal', 'roughness'];

/** Reads every lock entry: { textures: { id: entry }, models: { id: entry } }, sorted by id. */
export function readLock() {
  const lock = { textures: {}, models: {} };
  for (const kind of Object.keys(lock)) {
    const dir = join(LOCK_DIR, kind);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) lock[kind][f.slice(0, -5)] = readJson(join(dir, f));
  }
  return lock;
}

export function writeLockEntry(kind, id, entry) {
  mkdirSync(join(LOCK_DIR, kind), { recursive: true });
  writeFileSync(join(LOCK_DIR, kind, `${id}.json`), JSON.stringify(entry, null, 2) + '\n');
}

export const DEFAULT_MAX_TRIANGLES = 15_000;
/** Longest edge, in pixels, of the textures embedded in a model unless its manifest entry sets `"textureSize"`. */
export const DEFAULT_TEXTURE_SIZE = 1024;

/**
 * Union of every assets/manifests/*.json: texture ids, model ids as [id, largest triangle budget asked for, largest texture size asked for],
 * and the ids of models any manifest marks `"split": true` (kits whose pieces maps can place one by one).
 */
export function loadManifests(defaultMaxTriangles = DEFAULT_MAX_TRIANGLES) {
  const textures = new Set();
  const models = new Map();
  const textureSizes = new Map();
  const split = new Set();
  /** CC0 models fetched from a GitHub repository pinned to a commit (characters), keyed by id. */
  const github = new Map();
  for (const file of readdirSync(MANIFEST_DIR).filter((f) => f.endsWith('.json'))) {
    const m = readJson(join(MANIFEST_DIR, file));
    for (const id of m.textures ?? []) textures.add(id);
    for (const entry of m.models ?? []) {
      const { id, maxTriangles = defaultMaxTriangles, textureSize = DEFAULT_TEXTURE_SIZE, split: isSplit = false } = typeof entry === 'string' ? { id: entry } : entry;
      models.set(id, Math.max(models.get(id) ?? 0, maxTriangles));
      textureSizes.set(id, Math.max(textureSizes.get(id) ?? 0, textureSize));
      if (isSplit) split.add(id);
    }
    for (const entry of m.github ?? []) {
      if (github.has(entry.id) || models.has(entry.id)) throw new Error(`model id "${entry.id}" is listed twice`);
      if (!/^[0-9a-f]{40}$/.test(entry.commit ?? '')) throw new Error(`github model "${entry.id}" must pin a full commit SHA`);
      if (!Number.isInteger(entry.maxTriangles)) throw new Error(`github model "${entry.id}" needs a maxTriangles budget`);
      github.set(entry.id, entry);
    }
  }
  return {
    textures: [...textures].sort(),
    models: [...models].sort(([a], [b]) => a.localeCompare(b)).map(([id, max]) => [id, max, textureSizes.get(id)]),
    split,
    github: [...github.values()].sort((a, b) => a.id.localeCompare(b.id)),
  };
}
