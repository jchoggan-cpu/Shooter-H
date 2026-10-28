# Shooter-H technical architecture

A browser first-person shooter: Fortnite-style fluid movement, Counter-Strike-style tactical gunplay.
Everything is built from primitive shapes and flat colours so the game runs with zero external assets.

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
  config/constants.ts     tuning numbers (gravity, eye height, mouse sensitivity, later speeds/damage)
  state/gameStore.ts      Zustand store: pointer lock, selected map (health, ammo, score in P3; inventory, match state later)
  hooks/                  input + camera hooks: usePointerLock, useMouseLook, lookMath (pure, tested);
                          later keyboard and bobbing
  game/
    Game.tsx              <Canvas> + <Physics> root; composes everything below
    SpawnCamera.tsx       Phase 1 stand-in for the player: camera at the spawn point with mouse look
    world/
      mapTypes.ts         the map data format (solids, materials, theme, spawn points)
      mapBuilders.ts      helpers maps compose: boundary, ground slab, boxes, ramps, seeded scatter
      mapValidation.ts    structural checks every map must pass (run by the unit tests)
      MapRenderer.tsx     instanced meshes + one fixed physics body for all static colliders
      MapEnvironment.tsx  per-map sky, fog, sun, accent lights, star field
      maps/               one file per map + index.ts registry
    player/      (P2)     Player controller, movement math
    weapons/     (P3)     Weapon view-model, hitscan + grenade projectile
    enemies/     (P4)     NPC spawner, simple chase AI
    props/       (P4)     destructible props
  ui/                     DOM overlay drawn over the canvas (start screen + map picker, HUD in P3)
  net/         (later)    useSocket, useNetworkSync, message types
```

## 3. How a frame runs

1. Browser input events (mouse, keyboard) write into refs or the store; they never touch Three.js objects directly.
2. Rapier steps the physics world at a fixed 60 Hz (`timeStep` in constants), independent of monitor refresh rate.
3. R3F `useFrame` callbacks read input + physics results and move the camera, weapon and enemies.
4. Three.js renders. The DOM HUD re-renders only when a store value it subscribes to changes.

Rule of thumb: **anything that changes every frame lives in refs; anything the HUD shows lives in the store.**
That keeps React re-renders out of the hot loop.

## 4. Systems by phase

### Phase 1: Foundation (this PR)
- Canvas, renderer (PCF shadows, antialiasing), lighting and fog.
- Rapier physics world with game-tuned gravity, fixed 60 Hz step, `?debug` URL flag to draw colliders.
- `usePointerLock` hook (Pointer Lock API, state mirrored into the store) and `useMouseLook` (yaw/pitch with pitch clamp).
- Multi-map environment system (see section 5): Downtown Ruins, Mountain Pass, Orbital Station and a plain
  Training Ground, chosen on the start screen.


### Phase 2: Player controller
- Player = Rapier capsule driven by the kinematic character controller, so walls and cover block movement.
- Momentum movement: input sets a *target* velocity; actual velocity accelerates toward it (higher accel on the
  ground, lower in the air for air-strafing). Walk, sprint (Shift), crouch (Ctrl/C: shorter capsule, slower,
  lower camera), jump (Space, ground check via the controller's `computedGrounded`).
- Camera bobbing driven by horizontal speed, damped when crouched or airborne.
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

A map is **data**, not code: a `GameMap` lists primitive solids (box, cylinder, cone, sphere), each with a
role (`ground`, `structure`, `cover`, `prop`, `decor`, `boundary`), a material key and optional rotation, plus a
theme (sky, fog, sun, up to 8 accent lights, optional stars) and spawn points.

- **Rendering:** solids sharing a shape and material become one `InstancedMesh`, so a map with hundreds of
  pieces costs a few dozen draw calls.
- **Physics:** every static collider sits on a single fixed Rapier body. `dynamic` solids (crates, barrels,
  debris) get their own bodies. `decor` has no collider.
- **Validation:** `validateMap` checks every registered map in the unit tests: unique ids, known materials,
  positive sizes, four boundary walls, a floor under the whole play area, no colliding geometry outside it,
  at least two spawn points that stand on a flat surface and are not inside anything, and performance budgets.
  A new map is covered the moment it is added to `maps/index.ts`.
- **URL helpers:** `?map=<id>` picks the map and `?spawn=<n>` the spawn point (useful for screenshots).

## 6. Running locally

```
npm ci
npm run dev      # http://localhost:5173
```
Click the screen to capture the mouse; Esc releases it. Add `?debug` to the URL to see physics colliders.
