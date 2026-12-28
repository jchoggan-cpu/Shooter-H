/**
 * Whether the `?testhooks` hooks are built in: true on the dev server (and in unit tests), false in a normal build
 * (so the hooks are left out entirely), true only in the smoke test's own build (`npm run host -- --testhooks`,
 * built into dist-testhooks/, never dist/). Set by `define` in vite.config.ts.
 */
declare const __SPLAT_TESTHOOKS__: boolean;
/** Set at build time in vite.config.ts: different for every build. */
declare const __SPLAT_BUILD__: string;
