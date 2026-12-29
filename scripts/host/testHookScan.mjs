/**
 * Step 3b: proves a build has no test hooks. The hooks (`window.__player`, `__paint`, `__match`, `__gear`,
 * `__quality`, `__net`
 * and the `?testhooks` switch) exist only where the build-time define `__SPLAT_TESTHOOKS__` is true (the dev server
 * and `npm run host -- --testhooks`'s dist-testhooks/), never in dist/. Unit-tested in src/net/testHookScan.test.ts;
 * `npm run check` runs it on dist/ after the build, and `npm run host` before serving dist/.
 *
 * Run: node scripts/host/testHookScan.mjs [folder] (default dist): exits 1, naming the files, if any has a hook.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Words only the test hooks put in the built code. */
export const HOOK_MARKS = ['__player', '__paint', '__match', '__gear', '__quality', '__net', '__park', '__sound', 'testhooks'];

/** The hook words in one built file's text (none: an empty list). */
export function testHookMarks(text) {
  return HOOK_MARKS.filter((m) => text.includes(m));
}

/** Every .js / .html file under `folder` with hook words in it, as { file, marks } (file relative to `folder`). */
export function scanBuild(folder) {
  const found = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (['.js', '.mjs', '.html'].includes(extname(name))) {
        const marks = testHookMarks(readFileSync(full, 'utf8'));
        if (marks.length) found.push({ file: relative(folder, full), marks });
      }
    }
  };
  walk(folder);
  return found;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = resolve(process.argv[2] ?? 'dist');
  let found;
  try {
    if (!statSync(folder).isDirectory()) throw new Error('not a folder');
    found = scanBuild(folder);
  } catch {
    console.error(`No build in ${folder} to check.`);
    process.exit(1);
  }
  if (found.length) {
    console.error(`Test hooks found in the build in ${folder}:`);
    for (const f of found) console.error(`  ${f.file}: ${f.marks.join(', ')}`);
    process.exit(1);
  }
  console.log(`No test hooks in ${folder}.`);
}
