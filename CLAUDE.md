# Shooter-H

Browser FPS built with React Three Fiber + Three.js, Rapier physics (`@react-three/rapier`),
and Zustand. Architecture and phase plan: `docs/ARCHITECTURE.md`.

## Commands

- `npm ci` – install exact pinned versions from `package-lock.json`.
- `npm run dev` – dev server on http://localhost:5173 (fixed port, below 49152).
- `npm run check` – asset checksums/registry + typecheck + unit tests + production build. CI runs exactly this.
- `npm run assets:fetch` then `npm run assets:registry` – after adding ids to `assets/manifests/*.json`
  (needs network access to Poly Haven; see the ledger below). Never hand-edit `assetRegistry.generated.ts`,
  `public/CREDITS.md` or `assets/lock/`.

## Conventions

- Every dependency is pinned to an exact version (`.npmrc` has `save-exact=true`). Node 22.22.0 is pinned in `.nvmrc`;
  `engines` also accepts Node 24 because the owner runs 24.19.0, and CI tests both exact versions.
  The floor is 22.21 / 24.5 because `assets:fetch` uses `--use-env-proxy`.
- GitHub Actions are pinned by commit SHA with the version in a trailing comment.
- Tuning numbers live in `src/config/constants.ts`; maps are data in `src/game/world/maps/`
  (format in `mapTypes.ts`, helpers in `mapBuilders.ts`). Every map must pass `validateMap`.
- Game logic that can be expressed as pure functions (look math, map building and validation, movement) lives
  in plain `.ts` files with `*.test.ts` next to them, so it is testable without WebGL.

- Only CC0 assets (Poly Haven) go in `public/`; every one is recorded with its authors in `assets/lock/`.
  Mark kits and multi-variant foliage `"split": true` in their manifest entry so maps can place single pieces
  (`'model#node'`); scatter then uses a split model's pieces as variants.
- Map looks are data too: `theme.cover` / `particles` / `skyBody` / `fog.density`, `map.scatter`, `map.grass`,
  `map.effects` (fire, hologram, lightShaft, screen); all documented in `mapTypes.ts` and checked by
  `validateMap`, including budgets (fire lights count toward the 8 point lights). Check performance with `?stats`.

- The browser console shows two harmless upstream deprecation warnings (`THREE.Clock` from R3F 9.8.2 on
  three 0.186, and Rapier's WASM init parameters from @react-three/rapier 2.2.0). They go away when those
  libraries catch up; don't "fix" them by unpinning versions.

## Known test gaps

- Unit tests cover pure logic only (map structure and validation, look math, kit pieces, surface heights,
  scatter and grass placement and budgets, movement math, key bindings). Nothing automatically proves the game renders, that maps look right or are
  fun to play, that the character controller climbs every map's stairs and ramps or feels right, or that the Player's
  glue code works (camera blend between physics steps, stair smoothing, stand-up check, landing and ceiling detection,
  keyboard wiring with pointer-lock gating and key release on blur or Esc); all checked by hand with `?testhooks`,
  which exposes `window.__player` on the dev server. Nothing proves that shaders (cover, sway, flames, holograms, grass, light shafts, screens, sky body, weather) compile and look right, the
  physics world runs, or pointer lock works in a real browser; that is checked by hand each phase. No end-to-end test yet: nothing automatically proves a player can complete the main
  journey (spawn, move, shoot, see the result). Decision: accepted for now; a browser smoke test is
  scheduled once Phase 3 gives the game a real journey.

## Manual steps ledger

| Step | Where | How to verify |
| --- | --- | --- |
| Allow the cloud environment to reach CC0 asset hosts: `api.polyhaven.com`, `dl.polyhaven.org` (only needed when fetching new assets; committed assets need nothing). `polyhaven.com`, `ambientcg.com` and `kenney.nl` were also allowed for browsing but no script uses them | claude.ai project settings → Cloud environment → Network access → Allowed domains | `curl -sI https://api.polyhaven.com/assets` returns 200 from a cloud session |
