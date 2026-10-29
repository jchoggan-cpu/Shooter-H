# Shooter-H technical architecture

A browser first-person shooter: Fortnite-style fluid movement, Counter-Strike-style tactical gunplay.
The maps are primitive shapes plus CC0 Poly Haven textures and models stored in the repo (nothing is downloaded at runtime).

## 1. Stack and why

| Concern | Choice | Why |
| --- | --- | --- |
| Rendering | Three.js via React Three Fiber (R3F) | Declarative scene graph; each game object is a component. |
| Physics | Rapier (`@react-three/rapier`) | Chosen over Cannon: actively maintained, WebAssembly-fast, and ships a **kinematic character controller** (slopes, steps, sliding along walls) which is exactly what momentum-based FPS movement needs. Its ray casts power hitscan weapons. |
| State | Zustand | Tiny store readable both from React (HUD) and from the 60 fps game loop via `getState()` without re-renders. |
| Build | Vite + TypeScript | Fast dev server, typed game code. |
| Tests | Vitest | Same config as Vite; runs pure game logic in Node. |
| Networking (later) | Socket.io client | Client hooks first; server comes after single-player is solid. |

All versions are pinned exactly; see `package.json` and `.nvmrc`.

## 2. Folder layout

```
src/
  config/constants.ts     tuning numbers (gravity, mouse sensitivity, player size, speeds, jump, bob; later damage)
  state/gameStore.ts      Zustand store: pointer lock, selected map (health, ammo, score in P3; inventory, match state later)
  hooks/                  input + camera hooks: usePointerLock, useMouseLook, lookMath (pure, tested),
                          useMoveInput (keyboard into a ref), keyBindings (pure, tested)
  game/
    Game.tsx              <Canvas> + <Physics> root; composes everything below
    PerfStats.tsx         `?stats` overlay: FPS, draw calls, triangles, GPU resource counts
    world/
      mapTypes.ts         the map data format (solids, models, materials, theme, spawn points)
      mapBuilders.ts      helpers maps compose: boundary, ground slab, boxes, ramps, seeded scatter
      mapGeometry.ts      bounding boxes, model collision boxes, model/kit-piece lookups (pure, used by validation)
      surface.ts          surfaceHeightAt: top of the walkable surface at (x, z) (pure)
      scatter.ts          seeded scatter placement, spatial cells, budget estimates (pure)
      mapValidation.ts    structural and budget checks every map must pass (run by the unit tests)
      MapRenderer.tsx     instanced meshes and models + one fixed physics body for all static colliders
      models.tsx          glTF loading/disposal, kit pieces, model error boundary
      materials.ts        material factory; world-space texture projection and the cover layer
      textures.ts         texture/model URLs and lookups
      assetRegistry.generated.ts  typed ids, model bounds, triangles, kit pieces (generated, never hand-edited)
      hdri.ts             lazy imports of the bundled HDR environments
      MapEnvironment.tsx  per-map sky, fog, sun, accent lights, star field, image-based light, sky body, weather
      SkyBody.tsx, Weather.tsx  planet/moon in the sky; GPU snow/dust/ash/embers around the camera
      skyBody.ts          sky body maths (pure, tested)
      grass.ts, Grass.tsx procedural grass: placement and budget maths (pure, tested); instanced renderer
      lifetime.ts         ref-counted load/free of shared GPU resources such as glTF files (pure, tested)
      MapDecorations.tsx  scatter (Scatter.tsx) and effects (effects/: fire, hologram, light shaft, screens)
      MapEffects.tsx      post-processing chain
      maps/               one file per map + index.ts registry
    player/
      Player.tsx          kinematic capsule + Rapier character controller; owns the camera (eye height, bob, dip)
      movementMath.ts     wish direction, momentum, jump/coyote/buffer, crouch eye ease, bob (pure, tested)
      testHooks.ts        `?testhooks` (dev server only): window.__player to drive the player from a headless browser
    weapons/     (P3)     Weapon view-model, hitscan + grenade projectile
    enemies/     (P4)     NPC spawner, simple chase AI
    props/       (P4)     destructible props
  ui/                     DOM overlay drawn over the canvas (start screen + map picker, HUD in P3)
  net/         (later)    useSocket, useNetworkSync, message types
public/textures, public/models   downloaded CC0 assets (see section 6)
assets/manifests, assets/lock     which assets each map uses; checksums and credits per asset
scripts/assets/                   fetch and registry scripts
```

## 3. How a frame runs

1. Browser input events (mouse, keyboard) write into refs or the store; they never touch Three.js objects directly.
2. Rapier steps the physics world at a fixed 60 Hz (`timeStep` in constants), independent of monitor refresh rate.
3. R3F `useFrame` callbacks read input + physics results and move the camera, weapon and enemies.
4. Three.js renders. The DOM HUD re-renders only when a store value it subscribes to changes.

Rule of thumb: **anything that changes every frame lives in refs; anything the HUD shows lives in the store.**
That keeps React re-renders out of the hot loop.

## 4. Systems by phase

### Phase 1: Foundation
- Canvas, renderer (PCF shadows; SMAA anti-aliasing in the effect chain, MSAA when effects are off), lighting and fog.
- Rapier physics world with game-tuned gravity, fixed 60 Hz step, `?debug` URL flag to draw colliders.
- `usePointerLock` hook (Pointer Lock API, state mirrored into the store) and `useMouseLook` (yaw/pitch with pitch clamp).
- Multi-map environment system (see section 5): Downtown Ruins, Mountain Pass, Lunar Station and a plain
  Training Ground, chosen on the start screen.


### Phase 2: Player controller
- Player = Rapier capsule driven by the kinematic character controller, so walls, props and cover block movement.
  The controller climbs steps up to 0.4 m (Downtown's stairs use 0.3 m risers, the Mountain Pass gatehouse 0.35 m),
  walks slopes up to 50° (map ramps stay under 35°), stays grounded walking down steps up to 0.4 m, and pushes loose
  props. Falling below `PLAYER.killY` respawns.
- Momentum movement: input sets a *target* velocity; actual velocity accelerates toward it (high accel and
  friction on the ground, low accel in the air for limited air-strafing; in the air you can speed up to the normal target speed and
  steer, but never go faster than max(target, current speed), so there is no bunny-hop speed gain). Walk, sprint (Shift while moving forward: W held), crouch (C:
  shorter capsule, slower, lower camera; stays crouched while something is above the head), jump (Space, ground
  check via the controller's `computedGrounded`, with coyote time and a jump buffer).
- Keys use `KeyboardEvent.code` (physical positions, so AZERTY works) and only count while the mouse is captured.
  Crouch is C only: Ctrl+W closes the tab (pages cannot stop it) and Ctrl+click is a right-click on macOS.
  Held keys are tracked as a set, so keys sharing an action (both Shifts) behave.
- Timing: movement runs in the fixed 60 Hz physics step; the camera blends between the last two step positions
  every frame, so it is smooth at any refresh rate. Physics gets `updatePriority={-1}` so it steps first; the
  camera runs at -0.5 so everything else that frame (sky, grass, scatter) sees the new camera position.
- Camera bobbing driven by horizontal speed, damped when crouched, faded out in the air; a small dip on landing;
  stair steps are smoothed (the camera lags a climbed riser and glides up) while physics climbs them instantly.
- Movement math written as pure functions so it is unit-tested like Phase 1's look math.

### Phase 3: Weapons and HUD
- Weapon view-model (boxes) parented to the camera; recoil kick and simple muzzle flash.
- **Hitscan rifle:** on fire, Rapier `castRay` from the screen centre along the camera direction; first collider
  hit takes damage via its `userData`. CS-style first-shot accuracy with spread growing while moving.
- **Grenade projectile:** a dynamic sphere body thrown with the camera's forward velocity, fuse timer, then a
  radial damage/impulse query.
- HUD: crosshair (spread-reactive), health bar, ammo count, reload.

### Phase 4: Enemies, destructibles, optimisation
- Enemy NPCs rendered with `InstancedMesh` (one draw call for many enemies); simple AI steers toward the
  player and stops at walls (kinematic bodies).
- Destructible props: health per prop; when destroyed, swap to a few small dynamic debris boxes that despawn.
- Optimisation: instancing, shared geometries/materials, capped shadow casters, object pooling for projectiles.

### Later: Multiplayer (Socket.io)
- Client-side hooks first: `useSocket()` (connect, reconnect, latency), `useNetworkSync()` (send local
  input/state at ~20 Hz, interpolate remote players ~100 ms behind).
- Message types defined once in `src/net/protocol.ts` so client and a future server share them.
- Target model: server-authoritative with client-side prediction; hits validated by the server.

## 5. Maps

A map is **data**, not code: a `GameMap` lists solids, each with a role (`ground`, `structure`, `cover`, `prop`,
`decor`, `boundary`) and optional rotation. A solid is either a primitive (box, cylinder, cone, sphere) with a
material key, or a `model` with a model id and scale. The map also has a theme (sky, fog, sun, image-based
light, up to 8 accent lights, optional stars and physical sky, effect settings) and spawn points.

- **Rendering:** primitives sharing a shape and material become one `InstancedMesh`, and every copy of a model
  shares one `InstancedMesh` per mesh part, so a map with over a thousand pieces stays at roughly 200 to 250 draw calls on the full maps (about 57 on Training) and under 1.5M triangles; check with `?stats`.
- **Physics:** every static collider sits on a single fixed Rapier body. `dynamic` solids (crates, barrels,
  debris) get their own bodies. `decor` has no collider.
- **Validation:** `validateMap` checks every registered map in the unit tests: unique ids, known materials,
  positive sizes, four boundary walls, a floor under the whole play area, no colliding geometry outside it,
  at least two spawn points that stand on a flat surface and are not inside anything, and performance budgets.
  A new map is covered the moment it is added to `maps/index.ts`.
- **URL helpers:** `?map=<id>` picks the map and `?spawn=<n>` the spawn point (useful for screenshots).

## 6. Graphics and assets

- **Lighting:** each map's theme picks an HDR environment photo (CC0, bundled via `@pmndrs/assets`) for
  image-based light and reflections, a shadow-casting sun with 4K soft shadows sized to the map, optional
  physical sky dome and up to 8 accent lights.
- **Screen effects** (`MapEffects.tsx`): ambient occlusion (N8AO), bloom, AgX tone mapping, saturation,
  vignette and SMAA anti-aliasing, tunable per map. `?lowfx` turns them off for slow machines.
- **Textures:** a material can name a photo texture set (colour, normal, roughness). Textures are
  box-mapped in world space, so a brick is the same size on a kerb and a tower however the solid is scaled.
- **Models:** `shape: 'model'` places a detailed glTF model; static copies are instanced per mesh part.
  Models collide as their bounding box unless the map supplies `invisible` primitive colliders instead.
- **Cover layer** (`theme.cover`): a second texture set (snow, moss, dust) blended in the same shader patch
  onto upward-facing surfaces in world space, its edge broken up by noise. Applies to every map material
  (`MaterialDef.cover` opts out or overrides the amount) and, with `models`, to glTF models. The amount
  rises fast: flat ground is patchy below about 0.1 and fully covered above 0.15, 45° slopes fill by 0.4
  and walls only from 0.7 (measured table on `CoverDef.amount`).
- **Kits:** a model whose manifest entry is `"split": true` (modular kits, and foliage files holding several
  variants) is recorded per piece in the registry; a solid places one piece as `'<model>#<node>'`, drawn
  instanced from its own origin and colliding as its own box.
- **Scatter** (`map.scatter`): grass, ferns, shrubs and pebbles without colliders. Seeded placement on
  `surfaceHeightAt` skips solids, `avoid` rects and high surfaces; instances are drawn per 16 m cell, variant
  and mesh part, so off-screen cells are frustum-culled; `maxDistance` shrinks far instances away in the
  vertex shader and stops drawing their cells; leaves sway with height. Foliage materials become alpha-tested,
  double-sided cut-outs (blended ones too, so nothing needs sorting), with a matching shadow material.
- **Grass** (`map.grass`): procedural carpets for when model grass (~1.5k triangles a tuft) is too dear.
  Each tuft is 4 tapered, curved blades (12 triangles, no textures) with a dark-root-to-light-tip vertex
  colour and upward-bent normals that back faces do not flip, so it lights like a soft mound. Seeded placement
  by density over rects on `surfaceHeightAt`, with scatter's exclusions plus `edgeBias` (denser within a few
  decimetres of solids' footprint edges: kerbs, wall feet). One instanced mesh per 20 m cell; same sway and
  distance shrink as scatter; receives shadows, casts none. Measured: 50k tufts = 320k triangles and 9 draw
  calls on screen. Its worst-case triangles count toward the scatter triangle budget.
- **Effects** (`map.effects`): fire (noise-shader flame billboards in one draw, rising embers, optional
  flickering point light, each seeded by position), hologram (fresnel wire globe, orbiting rings, projector
  cone), light shaft (soft additive cone fading at its ends and above the floor under it; no depth read) and
  screens (procedural sci-fi UI drawn to one shared canvas texture per variant and colour, 8 redraws/s).
- **Sky and weather:** `theme.skyBody` ray-traces a procedural Earth, moon or gas giant on a camera-facing
  quad at infinity, lit from the sun with a terminator (Earth: fbm continents, ice, clouds, ocean glint,
  atmosphere rim). Stars also sit at infinity (they follow the camera). `theme.particles` is one GPU points
  draw whose positions are a function of time, wrapped into a box around the camera. `theme.fog.density`
  switches to exponential fog.
- **Budgets** (checked by `validateMap`): point lights including fire lights ≤ 8, scatter ≤ 20k instances
  and ≤ 5M estimated triangles (instances × the registry's triangle counts, before culling; grass triangles
  count inside this same 5M), grass tufts ≤ 150k (`MAP_LIMITS.maxGrassTufts`), stars ≤ 3000, particles ≤ 12k,
  effects ≤ 64. `?lowfx` halves scatter, grass and particles, lowers the shadow map size (4096 to 2048) and
  turns off the post effects; `?stats` shows FPS, draw calls, triangles and GPU
  resource counts.
- **Asset pipeline:** all textures and models are CC0 from Poly Haven.
  - `assets/manifests/<map>.json` lists the ids each map needs.
  - `npm run assets:fetch` downloads new ones (1K textures; models simplified to a triangle budget and
    packed as `.glb`, foliage alpha maps merged into their colour textures) and writes a checksum + credit
    record per asset to `assets/lock/`. `-- --refetch <id,...>` redoes chosen models.
  - `npm run assets:registry` regenerates `src/game/world/assetRegistry.generated.ts` (typed ids,
    model bounds, triangle counts and, for `"split": true` models, per-piece data) and `public/CREDITS.md` offline.
  - `npm run check` (and so CI) fails if the registry or credits are stale or any asset file's
    checksum differs from its lock record.

## 7. Running locally

```
npm ci
npm run dev      # http://localhost:5173
```
Pick a map and press Play to capture the mouse; Esc releases it. Add `?debug` to the URL to see physics colliders.
