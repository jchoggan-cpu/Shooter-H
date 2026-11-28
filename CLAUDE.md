# Shooter-H (Splat Squad)

Splat Squad: a family-friendly, non-violent first-person paintball game in the browser, built with React Three
Fiber + Three.js, Rapier physics (`@react-three/rapier`) and Zustand. Architecture and phase plan: `docs/ARCHITECTURE.md`.
Players are aged 9+: nothing may look like a real gun, and no violent words in the game ("splat", "painted out",
never "kill", "damage", "die").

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

- Only CC0 assets go in `public/`; every one is recorded with its authors in `assets/lock/`. Sources: Poly Haven
  (map textures and models) and Quaternius' Universal Animation Library (the character rig and its animations),
  fetched from a GitHub mirror pinned by commit with the source files' SHA-256 and the CC0 licence text checked
  (`assets/manifests/characters.json`; `github` entries). Every character and bot shares that one rig; looks are
  data in `src/game/characters/lookSpecs.ts`, roster numbers in `characters.ts` (balance-tested).
  Mark kits and multi-variant foliage `"split": true` in their manifest entry so maps can place single pieces
  (`'model#node'`); scatter then uses a split model's pieces as variants.
- Map looks are data too: `theme.cover` / `particles` / `skyBody` / `fog.density`, `map.scatter`, `map.grass`,
  `map.effects` (fire, hologram, lightShaft, screen); all documented in `mapTypes.ts` and checked by
  `validateMap`, including budgets (fire lights count toward the 8 point lights). Check performance with `?stats`.

- The browser console shows two harmless upstream deprecation warnings (`THREE.Clock` from R3F 9.8.2 on
  three 0.186, and Rapier's WASM init parameters from @react-three/rapier 2.2.0). They go away when those
  libraries catch up; don't "fix" them by unpinning versions.

## Known test gaps

- **What unit tests cover:** pure logic only.
  - Maps: structure and validation, kit pieces, surface heights, scatter and grass placement and budgets, target placement.
  - Player: look math, movement math, key bindings (including ignoring Ctrl/Cmd/Alt shortcuts).
  - Paint: paintball flight, fire rate / paint tank / refill, the splat ring buffer, the target hit / painted-out /
    respawn state machine with balloon timing, paint collision groups, the segment-near-sphere pre-test, the
    painted-out wobble, and the HUD store's map reset.
  - Team Splat: teams, roster, names and spawn picking, the splat / painted-out / shield rules, scores, clock,
    win and tie, awards, the store's match options and phases, and team spawn validation on every map.
  - Characters (Step 2.5): roster ranges and balance (size against sturdiness and speed, the balance band,
    handicap clamping, friendly wording), skills (cooldowns, each skill's maths, timers stopping at dt 0),
    locomotion blend weights, play rate and stride phase, hip twist and turn in place, springs and hit sway, two-bone
    IK, the ragdoll tumble lifecycle, cap and fall-through flop, bot body variants and faces, the looks built on
    the real rig (drawn height and eye height match the roster, bot muzzle and eye match `BOTS`, mesh budgets), stomp
    height, crouched play rate, bot aim at the target's own height, ragdoll / capsule collision groups, E / V
    keys and the store's character, camera and skill state.
  - Bots: nav grid building (walls, rotated solids, stairs, ramps, floors, reachability), A* and smoothing,
    path following, strafing, stuck detection, and the brain (goals, sight cone, aim lead, never aiming at
    painted-out or shielded players, refills, level differences).
- **Paint glue not covered:** nothing automatically proves the glue code in `PaintSystem.tsx`, `Targets.tsx`,
  `Blaster.tsx` and `paintSurfaces.ts` (Rapier ray casts, drawn-mesh ray casts, splat placement, target bodies).
  - Nor that shooting feels right, splats sit on the surface they hit without floating or flickering, the
    blaster never clips into walls, targets bob, pop and spin as intended, or sounds play.
- **Player glue not covered:** nothing automatically proves the camera blend between physics steps, stair
  smoothing, the stand-up check, landing and ceiling detection, or the keyboard and mouse wiring (pointer-lock
  gating, key release on blur or Esc).
  - Nor that the character controller climbs every map's stairs and ramps or feels right.
- **Bot and match glue not covered:** nothing automatically proves `Bots.tsx` (character controllers, sight
  rays, path queue, firing, hit reactions, ragdolls), `BotBody.tsx`, `matchRuntime.ts`, `MatchDirector.tsx` or the Team Splat UI
  (`TeamHud`, `EndScreen`, the get-ready and pause screens).
  - Nor that bots get round every map without sticking (the smoke script reports it for one map per run), are fun
    to play against, or that Rookie is beatable.
  - `botGoals.ts` has no test file of its own; one brain test builds goals on a real map and uses them.
- **Character glue not covered:** nothing automatically proves `CharacterRig.ts` (clip blending on the real rig,
  procedural layers, foot planting, springs, faces, blobs), `ragdoll.ts` (Rapier bodies and joints), how the looks
  render (face decals, merged accessories), the skills as applied in `Player.tsx`, the third-person camera, or the picker preview.
  - Nor that the characters look good, animations blend without popping, feet don't slide, ragdolls never explode
    or sink, or the skills are fun and fair. The smoke script checks the journey (flinch, ragdoll above the floor
    and cleaned up, skill cooldown, stomp knocks) and takes screenshots; looks are judged by eye.
  - Big Bonk's 2.0 m capsule is taller than the nav grid's headroom: he can't fit everywhere bots can (no low
    ceilings on the current maps).
- **Rendering not covered:** nothing proves the game renders, that maps look right or are fun to play, that the
  physics world runs, or that pointer lock works in a real browser.
  - Nor that any shader compiles and looks right: cover, sway, flames, holograms, grass, light shafts, screens,
    sky body, weather, painterly, splats, blaster.
- **How these are checked:** by hand in a browser each phase.
  - `?testhooks` exposes `window.__player`, `window.__paint` and `window.__match` on the dev server, so a
    headless browser can fire shots, read counts and the last hit, start / pause a Team Splat round, read the
    bots, land splats and fast-forward the clock.
  - `?nopaint` compares with and without the painterly effect.
- **No end-to-end test:** nothing automatically proves the main journey (spawn, move, shoot paint, see the splat).
  - Step 1 was smoke-tested by hand in headless Chromium with `window.__paint`: wall, ground, tree, model and
    boundary shots, a balloon popped, a buddy painted out. That script is not in the repo or CI.
  - Team Splat has a smoke script, run by hand and not in CI: `scripts/smoke/team-splat.mjs`. With `npm run dev`
    running, `NODE_PATH=$(npm root -g) node scripts/smoke/team-splat.mjs --map village --seconds 60` (Playwright
    and its Chromium installed globally; not a project dependency). It checks that the round starts, bots walk and
    fire, Esc-pause freezes the clock, bots, player and paint tank, the player is painted out and comes back, and
    the results screen shows, with a clean console; it prints stuck counts, plan failures, rescues and bot timings.
    It checks the journey runs, not that it looks right or is fun. Step 2.5 added `--character <id>` (picked on the
    start screen) and `--scale 2` (sharper screenshots), and checks bot looks and animation, pause freezing
    animation, third person, a hit reaction, a ragdoll tumble / get-up / cleanup and the skill (screenshots of each
    with `--shots`). Last run: village 4v4 Buddy as Big Bonk at --scale 2, all checks passed.
  - Decision: accepted for now; a browser smoke test that runs automatically in CI is still to come.

## Manual steps ledger

| Step | Where | How to verify |
| --- | --- | --- |
| Allow the cloud environment to reach CC0 asset hosts: `api.polyhaven.com`, `dl.polyhaven.org` and `raw.githubusercontent.com` (the character rig's pinned GitHub mirror) (only needed when fetching new assets; committed assets need nothing). `polyhaven.com`, `ambientcg.com` and `kenney.nl` were also allowed for browsing but no script uses them | claude.ai project settings → Cloud environment → Network access → Allowed domains | `curl -sI https://api.polyhaven.com/assets` returns 200 from a cloud session |
