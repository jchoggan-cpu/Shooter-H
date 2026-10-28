# Shooter-H

Browser FPS built with React Three Fiber + Three.js, Rapier physics (`@react-three/rapier`),
and Zustand. Architecture and phase plan: `docs/ARCHITECTURE.md`.

## Commands

- `npm ci` – install exact pinned versions from `package-lock.json`.
- `npm run dev` – dev server on http://localhost:5173 (fixed port, below 49152).
- `npm run check` – typecheck + unit tests + production build. CI runs exactly this.

## Conventions

- Every dependency is pinned to an exact version (`.npmrc` has `save-exact=true`). Node is pinned in `.nvmrc`.
- GitHub Actions are pinned by commit SHA with the version in a trailing comment.
- Tuning numbers live in `src/config/constants.ts`; level geometry is data in `src/game/world/arenaLayout.ts`.
- Game logic that can be expressed as pure functions (look math, layouts, later movement) lives
  in plain `.ts` files with `*.test.ts` next to them, so it is testable without WebGL.

- The browser console shows two harmless upstream deprecation warnings (`THREE.Clock` from R3F 9.8.2 on
  three 0.186, and Rapier's WASM init parameters from @react-three/rapier 2.2.0). They go away when those
  libraries catch up; don't "fix" them by unpinning versions.

## Known test gaps

- Unit tests cover pure logic only (arena layout, look math). Nothing automatically proves the
  game renders, the physics world runs, or pointer lock works in a real browser; that is checked by
  hand each phase. No end-to-end test yet: nothing automatically proves a player can complete the main
  journey (spawn, move, shoot, see the result). Decision: accepted for now; a browser smoke test is
  scheduled once Phase 3 gives the game a real journey.

## Manual steps ledger

None yet.
