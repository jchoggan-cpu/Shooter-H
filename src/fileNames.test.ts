import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Windows ignores letter case in file names and Vite tries `.ts` before `.tsx`, so `import './Grass'` once
 * loaded `grass.ts` instead of `Grass.tsx` and the game showed a white screen on Windows only. Guard: no two
 * source files in one folder may share a name that differs only in case or extension.
 */
function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

describe('source file names', () => {
  it('never clash on a case-insensitive file system once the extension is dropped', () => {
    const root = join(import.meta.dirname, '.');
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const file of walk(root)) {
      const rel = relative(root, file);
      if (!/\.(ts|tsx|js|jsx|mjs)$/.test(rel) || /\.test\.[jt]sx?$/.test(rel)) continue;
      const key = rel.replace(/\.[^./\\]+$/, '').toLowerCase();
      const other = seen.get(key);
      if (other) clashes.push(`${other} <-> ${rel}`);
      else seen.set(key, rel);
    }
    expect(clashes).toEqual([]);
  });
});
