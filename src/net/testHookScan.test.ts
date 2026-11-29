import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { HOOK_MARKS, scanBuild, testHookMarks } from '../../scripts/host/testHookScan.mjs';

describe('the test-hook scan of a build', () => {
  it('finds each hook word, and none in ordinary code', () => {
    for (const m of HOOK_MARKS) expect(testHookMarks(`window.${m}={a:1}`)).toEqual([m]);
    expect(testHookMarks('new URLSearchParams(location.search).has("testhooks")')).toEqual(['testhooks']);
    expect(testHookMarks('const net={hostScreen(){}};window.__splat=1;')).toEqual([]);
  });
  it('every hook the source puts on window is one the scan looks for (a new hook must be added to it)', () => {
    const src = fileURLToPath(new URL('..', import.meta.url));
    const exposed = new Set<string>();
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.tsx?$/.test(name) && !name.endsWith('.test.ts'))
          for (const m of readFileSync(full, 'utf8').matchAll(/window as unknown as \{ (__[A-Za-z]+)\?/g)) exposed.add(m[1]);
      }
    };
    walk(src);
    expect(exposed.size).toBeGreaterThanOrEqual(6);
    for (const name of exposed) expect(HOOK_MARKS).toContain(name);
  });
  it('names the built files that have hooks, in sub-folders too, and skips other files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'splat-scan-'));
    try {
      mkdirSync(join(dir, 'assets'));
      writeFileSync(join(dir, 'index.html'), '<script src="assets/index.js"></script>');
      writeFileSync(join(dir, 'assets', 'index.js'), 'let a=1;');
      expect(scanBuild(dir)).toEqual([]);
      writeFileSync(join(dir, 'assets', 'hooks.js'), 'window.__net={};window.__gear={}');
      writeFileSync(join(dir, 'assets', 'notes.txt'), '__net');
      expect(scanBuild(dir)).toEqual([{ file: join('assets', 'hooks.js'), marks: ['__gear', '__net'] }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
