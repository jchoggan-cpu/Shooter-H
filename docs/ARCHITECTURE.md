# Shooter-H technical architecture

**Splat Squad**: a family-friendly, non-violent first-person paintball game in the browser (the repository keeps
its working name, Shooter-H). Fortnite-style fluid movement; you splat paint on things instead of hurting anyone.
Art style: real 3D with real physics and lighting, but a hand-painted look in the spirit of the Arcane series
(painterly brushwork, warm light against cool shadows, glowing rims, slightly exaggerated). Nothing looks like a
real gun, and the game's words are "splat" and "painted out", never violent ones.
The maps are primitive shapes plus CC0 Poly Haven textures and models stored in the repo (nothing is downloaded at runtime).

## 1. Stack and why

| Concern | Choice | Why |
| --- | --- | --- |
| Rendering | Three.js via React Three Fiber (R3F) | Declarative scene graph; each game object is a component. |
| Physics | Rapier (`@react-three/rapier`) | Chosen over Cannon: actively maintained, WebAssembly-fast, and ships a **kinematic character controller** (slopes, steps, sliding along walls) which is exactly what momentum-based FPS movement needs. Its ray casts move paintballs (one cast per physics step along the path travelled). |
| State | Zustand | Tiny store readable both from React (HUD) and from the 60 fps game loop via `getState()` without re-renders. |
| Build | Vite + TypeScript | Fast dev server, typed game code. |
| Tests | Vitest | Same config as Vite; runs pure game logic in Node. |
| Networking (Step 3b) | `ws` 8.22.2 (Node relay) + the browser's own WebSocket | Home Wi-Fi only: the host's browser tab runs the game; a tiny Node relay passes frames. `ws` is small, has no dependencies and speaks plain WebSocket, so the pages need no client library (Socket.io's protocol, fallbacks and rooms are not needed on one LAN). |
| QR code (Step 3b) | `uqr` 0.1.3 (MIT) | The host's join address as a QR code for the iPhone / iPad Camera app, drawn locally (lobby and terminal), no CDN. |

All versions are pinned exactly; see `package.json` and `.nvmrc`.

## 2. Folder layout

```
src/
  config/constants.ts     tuning numbers (gravity, mouse sensitivity, player size, speeds, jump, bob; paint blaster,
                          splats, droplets, targets, blaster view model)
  state/gameStore.ts      Zustand store: pointer lock, selected map and mode, picked character, third-person camera,
                          Team Splat options (team size, bot level, handicap), match phase, the skill badge, HUD values (paint left, balloons popped, hit marker, scores,
                          clock, splat feed, your splats / paint-outs, edge splotch, end-of-round result)
  hooks/                  input + camera hooks: usePointerLock (and releaseCapture; touch mode needs no lock),
                          useMouseLook (mouse, plus the touch look turns, smoothed), lookMath (pure, tested),
                          useMoveInput (keyboard into the shared control state, E skill presses, V camera toggle),
                          useFireInput (trigger, R and gear keys into it), keyBindings (pure, tested)
  input/                  Step 3a (section 4): inputState.ts (the one control-state shape every input source writes:
                          keyboard / mouse, touch, later the network; pure helpers tested), touchMode.ts (detection),
                          touchMath.ts (stick, look and smoothing maths), touchTracker.ts (multi-touch by identifier),
                          touchLayout.ts (button spots for any screen), quality.ts (tier pick, adaptive step-down), touchMode.ts
                          (Auto / On / Off, iPad detection, live switching);
                          all pure and tested
  game/
    Game.tsx              <Canvas> + <Physics> root; composes everything below
    PerfStats.tsx         `?stats` overlay: FPS, draw calls, triangles, GPU resource counts
    world/
      mapTypes.ts         the map data format (solids, models, materials, theme, spawn points)
      mapBuilders.ts      helpers maps compose: boundary, ground slab, boxes, ramps, seeded scatter
      mapGeometry.ts      bounding boxes, model collision boxes, model/kit-piece lookups (pure, used by validation)
      surface.ts          surfaceHeightAt: top of the walkable surface at (x, z) (pure)
      scatterMath.ts      seeded scatter placement, spatial cells, budget estimates (pure)
      mapValidation.ts    structural and budget checks every map must pass (run by the unit tests)
      pickupPlacement.ts  checks map pickup spots: count, bounds, surface, solids, spawns, spacing, reachable, spread
                          over halves and lanes (pure, tested)
      flagPlacement.ts    Capture the Flag spots: derived from the team spawns when a map gives none, where a dropped
                          flag lands, and the map checks for flag spots (pure, tested)
      ffaSpawns.ts        Free-for-All spots: given (map.ffaSpawns) or derived by farthest-point sampling on the nav
                          grid, their checks, the start spots and the round's start seed (pure, tested)
      targetPlacement.ts  checks map targets: inside the map, clear of solids, spawns and each other, balloons at a
                          reachable height over a walkable surface, buddies standing on one (pure, tested)
      MapRenderer.tsx     instanced meshes and models + one fixed physics body for all static colliders
      models.tsx          glTF loading/disposal, kit pieces, model error boundary
      materials.ts        material factory; world-space texture projection and the cover layer
      textures.ts         texture/model URLs and lookups
      assetRegistry.generated.ts  typed ids, model bounds, triangles, kit pieces (generated, never hand-edited)
      hdri.ts             lazy imports of the bundled HDR environments
      MapEnvironment.tsx  per-map sky, fog, sun, accent lights, star field, image-based light, sky body, weather
      SkyBody.tsx, Weather.tsx  planet/moon in the sky; GPU snow/dust/ash/embers around the camera
      skyBodyMath.ts      sky body maths (pure, tested)
      grassMath.ts, Grass.tsx procedural grass: placement and budget maths (pure, tested); instanced renderer
      lifetime.ts         ref-counted load/free of shared GPU resources such as glTF files (pure, tested)
      MapDecorations.tsx  scatter (Scatter.tsx) and effects (effects/: fire, hologram, light shaft, screens)
      MapEffects.tsx      post-processing chain
      PainterlyEffect.ts  the hand-painted screen effect (postprocessing Effect subclass)
      maps/               one file per map + index.ts registry
    player/
      Player.tsx          kinematic capsule + Rapier character controller sized by the picked character; its skill
                          (E), its animated character and ragdoll; owns the camera (first person: eye height, bob,
                          dip; third person: over the shoulder, pulled in by walls)
      SkillEffects.tsx    the stomp shockwave ring and the bounce pad
      movementMath.ts     wish direction, momentum, jump/coyote/buffer, crouch eye ease, bob (pure, tested)
      testHooks.ts        `?testhooks` (dev server only): window.__player, window.__paint and window.__match to
                          drive the player, the blaster and a Team Splat round from a headless browser
    paint/                Splat Squad paint (Step 1, section 4)
      PaintSystem.tsx     fire → paintballs in flight → ray-cast hits → splats, droplets, sounds; owns the pools
      Blaster.tsx         first-person view model of the blaster in hand, with its moving parts (sway, bob, recoil,
                          refill, paint level, gauge, pinwheel, charm, pump, spinning barrels, charge bulb)
      Targets.tsx         balloons (instanced, kinematic sensor bodies) and practice buddies (fixed bodies)
      ballistics.ts       projectile pool and ballistic stepping with an injected hit test (pure, tested)
      tank.ts             fire rate, paint tank, refill (pure, tested)
      ringBuffer.ts       splat slot ring buffer (pure, tested)
      targetState.ts      hit / painted out / respawn state machine for targets, later bots and players (pure, tested)
      paintGroups.ts      collision-group bits: which colliders stop paint and which keep splats (pure, tested)
      paintSurfaces.ts    drawn model and decor meshes paint lands on where no exact collider exists
      paintRuntime.ts     per-map shared paint state (refs, not store)
      stylize.ts          rim-light and view-model depth shader patches; procedural splat texture atlas
      paintAudio.ts       WebAudio-synthesised pop, splat, balloon and painted-out sounds (no audio files)
      wobble.ts           painted-out spin / wobble / squish pose shared by buddies and bots (pure, tested)
    match/                Team Splat rules (Step 2, section 4)
      teams.ts            teams, colours, silly bot names, roster, team spawns, spawn picking, and the sides helper
                          (sideOf / rivals / paintColorOf: who is against whom in every mode) (pure, tested)
      ffaText.ts          Free-for-All words: places, "2nd · 4 pts", the pills, top 3 plus you, the winner line, the
                          podium split, readable text on each colour (pure, tested)
      splatState.ts       a participant's splats, painted out, respawn and spawn shield (pure, tested)
      matchState.ts       scores, clock, feed, per-player stats, win / time-up, awards (pure, tested)
      matchRuntime.ts     one round: participants (player + bots), splat routing, respawns, HUD sync (glue)
      MatchDirector.tsx   steps the match each physics step while it is running
      flagState.ts        Capture the Flag rules: grab, capture, return, drop, auto-return, win, awards (pure, tested)
      flagModels.ts       procedural flags, base pads, beams and the return ring; FlagWorld.tsx draws them from the
                          flag state (a carried flag hangs on the carrier's drawn body); flagPointer.ts: the HUD pointer
    bots/                 paint-bots (Step 2)
      navGrid.ts          multi-layer walkable grid built from the map data, flood fill from spawns (pure, tested)
      navPath.ts          A* on the grid with a reusable heap, string-pulling path smoothing (pure, tested)
      botGoals.ts         per-team lane, attack and guard points from the bases and the grid; Free-for-All roam
                          points over the whole map (pure)
      sightTurns.ts       which rivals in view get a bot's few sight rays first: the oldest answer (pure, tested)
      botBrain.ts         decisions: goals, sight cone, chase / engage / strafe / flank / refill, aim with lead (pure, tested)
      botMotion.ts        path following, strafing, acceleration, stuck detector (pure, tested)
      botGear.ts          gear choices: blaster by range, items worth walking to, balloons, mines, shields, mine
                          avoidance (pure, tested)
      botFlag.ts          Capture the Flag roles (attack / defend) and goals: grab, carry home, return, stop the
                          carrier, escort, defend (pure, tested)
      nameTag.ts          name-tag textures
      BotBody.tsx         one bot as drawn: its CharacterRig and name tag
      Bots.tsx            per-bot Rapier kinematic body + character controller, sight rays, path queue, firing,
                          hit reactions, knocks, ragdolls and the per-frame rig update with distance detail (glue)
    gear/                 Step 2.6 gear (section 4)
      gearDefs.ts         the gear table (fire modes, paint, spread, speed, range, pros / cons) and the balance model (pure, tested)
      trigger.ts          trigger per fire mode: auto, pump, spin-up, stream, charge (pure, tested)
      patterns.ts         pump pellet ring, spray spread, throw pitch (pure, tested)
      splash.ts, mines.ts, shields.ts  splash victims, pump tally, hose soak; mine arm / trigger / pop; shield wear
                          and blocking (pure, tested)
      inventory.ts, pickups.ts  slots, take / top up / swap / spend / drop; the items' resting / held / dropped /
                          waiting life cycle and respawn spots (pure, tested)
      gearRuntime.ts      everyone's gear, items, mines and shields during a round; hits by shot kind (tested with a fake host)
      gearModels.ts       procedural toy models (parts for the view model, merged for the world)
      gearIcons.ts        canvas-drawn icons (HUD and pickup badges)
      GearWorld.tsx       pedestals, items, drops, mines, shields and their sensor colliders (glue)
    characters/           Step 2.5 characters (section 4)
      characters.ts       the roster: size, speed, jump, splats, tank, fire rate, skill; balance score (pure, tested)
      skills.ts           skill cooldown / duration and each skill's maths (pure, tested)
      characterKit.ts     prepares the shared CC0 rig once: merged body geometry with regions, split clips, bones
      useCharacterKit.ts  loads it (suspends); the start screen's preview starts the download
      looks.ts, lookSpecs.ts, shapes.ts  a look = palette, proportions, inflation and accessories (springy ears,
                          tails, hats, propellers, screens) built from simple shapes; the seven characters and the
                          bot body family
      characterMaterials.ts  toy-plastic materials, flat-shaded body, screen faces atlas, bubble and paint blobs
      CharacterRig.ts     one animated character: two-layer clip blending, procedural layers (hip twist, aim,
                          look-at, recoil, flinch sway, foot planting), springs, faces, blobs, ragdoll pose (glue)
      characterRigs.ts    makeCharacterRig / makeBotRig
      locomotion.ts       speed-matched blend weights, play rate, stride phase, hip twist, turn in place (pure, tested)
      springs.ts          spring-dampers for secondary motion and hit sway (pure, tested)
      ik.ts               two-bone IK for foot planting (pure, tested)
      ragdoll.ts          the Rapier ragdoll: 11 capsule bodies, ball joints and limited hinges (glue)
      ragdollState.ts     tumble → get-up lifecycle and the ragdoll cap (pure, tested)
      botVariants.ts      the bot body family: sizes, hats, antennas, backpacks, visors, faces (pure, tested)
      useRigDisposal.ts   disposes rigs on real unmount (StrictMode-safe)
    weapons/     (P3)     superseded by paint/ (no guns in Splat Squad)
    props/       (P4)     destructible props
  ui/                     DOM overlay drawn over the canvas: Overlay.tsx picks the screen; menu.ts (which page), title/
                          (the 3D intro and title), select/ and show/ (the character page and its stage),
                          MenuPanels.tsx (How to play, Settings); StartScreen.tsx (setting up: mode, map, Team
                          Splat options; also the pause screen), CharacterPreview.tsx (the studio light;
                          `?lineup` shows everyone side by side, `?lineup=bots` the bots), TeamHud.tsx (scores, clock, splat feed,
                          your splats, edge splotch, painted-out splash), EndScreen.tsx (winner, awards), HudParts.tsx
                          (crosshair with hit marker, paint tank meter, skill badge, gear card and pickup toast); GearLineup.tsx
                          (`?lineup=gear`); Practice shows balloons popped; TouchControls.tsx (Step 3a: joystick,
                          look area and buttons on phones and tablets)
  net/                    Step 3b home Wi-Fi play (section 4, "Step 3b"): protocol.ts (message types, quantised binary
                          snapshot / pose / fire / shots layouts, JSON for rare messages), interpolation.ts (buffer,
                          host clock), poseGuard.ts (sanity clamp on guests' poses), lobby.ts (lobby / room state
                          machine, pause rule), hostRules.ts (pose clock, shot gate, reach, pause boundary, position
                          history and rewind), snapshot.ts and gearSync.ts (applying the host's word), link.ts (per-step
                          queues shared with the game loop), session.ts (WebSocket, lobby, rounds, pause, rejoin);
                          NetHost.tsx, NetGuest.tsx, Puppets.tsx and SkillShows.tsx (inside the PaintSystem),
                          Spectator.tsx (the host-only camera); all pure parts tested
scripts/host/                     Step 3b `npm run host`: host.mjs (build if needed, serve dist/ on 0.0.0.0:4173),
                                  relay.mjs + room.mjs (the WebSocket relay at /net), lanAddress.mjs (addresses to type),
                                  terminalQr.mjs (the QR code in the Command Prompt); --testhooks builds dist-testhooks/
public/textures, public/models   downloaded CC0 assets (see section 6); public/models/ual_mannequin.glb is the character rig
assets/manifests, assets/lock     which assets each map uses; checksums and credits per asset
scripts/assets/                   fetch and registry scripts
scripts/smoke/team-splat.mjs      Team Splat smoke test in headless Chromium (by hand, dev server running; not in CI)
scripts/smoke/touch.mjs           Step 3a touch smoke test: iPhone portrait / landscape, iPad Mini, a notched phone, desktop and hybrid checks (by hand; not in CI)
scripts/smoke/multiplayer.mjs     Step 3b smoke test: starts `npm run host -- --testhooks`, then a host and two guests (one an emulated iPhone) in one Chromium (by hand; not in CI)
```

## 3. How a frame runs

1. Browser input events (mouse, keyboard) write into refs or the store; they never touch Three.js objects directly.
2. Rapier steps the physics world at a fixed 60 Hz (`timeStep` in constants), independent of monitor refresh rate.
3. R3F `useFrame` callbacks read input + physics results and move the camera, the blaster and the bots.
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

### Splat Squad Step 1: paint that works
The game turns into a non-violent paintball game. This step adds paint, targets and the painterly look; no bots,
teams or multiplayer yet.

- **Blaster** (`paint/Blaster.tsx`): a chunky toy built from a rounded body (with grip), a see-through round
  hopper on top whose paint ball shrinks as the tank empties, and a short barrel with an orange safety tip.
  Stylized materials (fresnel rim glow from `stylize.ts`). It lives in the main scene so it gets the same light
  and screen effects, follows the camera each frame (lag when turning, walking bob, recoil kick, tip-down while
  refilling), and never clips into walls: its vertex shader squeezes its depth into the nearest 2% of the depth
  range, so it always wins the depth test but still sorts against itself and writes depth for N8AO. (A separate
  scene pass after the EffectComposer would skip tone mapping and the painterly look; clearing depth mid-frame
  would break transparent world objects and AO.)
- **Shooting** (`paint/PaintSystem.tsx`, `tank.ts`, `ballistics.ts`): left mouse (only while the mouse is
  captured) fires 6 shots/s; the tank holds 30; R refills in 1.2 s (Ctrl+R still reloads the page), and an empty
  tank refills itself. Each shot launches a real projectile from the player's eye as of the latest physics step
  (`PlayerEye`, written by the Player) along the crosshair (±0.7° spread) at 45 m/s under 9.81 m/s² gravity.
  Every 60 Hz physics step each ball moves along its exact ballistic arc and Rapier ray-casts the segment it
  travelled (skipping the player's own capsule), so it can never pass through a thin wall. Balls are drawn from a
  fixed instanced pool, blended between their last two step positions, starting at the blaster's muzzle and
  gliding onto the true path over 0.12 s.
- **Splats** (`PaintSystem.tsx`, `ringBuffer.ts`, `stylize.ts`): a hit leaves an instanced quad oriented to the
  surface normal, randomly turned and sized, from a canvas-generated atlas of four splotchy shapes (alpha-tested,
  bump-mapped, glossy), in `PAINT.color`. 600 splats are kept in a ring buffer; the oldest is recycled. No
  z-fighting: lifted 2 cm along the normal, `polygonOffset`, and no depth writes (overlapping splats draw in
  order); only the changed slot is uploaded (`addUpdateRange`). What a paintball does depends on what it meets
  (collision groups in `paintGroups.ts`, no change to physics):
  - visible primitives (walls, floors, crates): the Rapier ray stops there and a splat is left;
  - model bounding boxes and invisible stand-in colliders: the paint ray ignores them, and the drawn meshes are
    tested instead (`paintSurfaces.ts`: the map renderer registers static model instances and decor primitives;
    each segment is checked against every instance's bounding sphere, then only nearby ones are ray-cast triangle
    by triangle, about 0.04 ms a segment in swiftshader on Mountain Pass). Paint lands on the real tree, rock or
    roof as a decal fitted to the mesh (three's `DecalGeometry`, a ring of `SPLATS.maxDecals`, since a flat quad
    would sink into bumps or hang off curves), or flies through the gap. Cut-out and see-through
    materials (foliage cards, window films) are skipped;
  - boundary walls: the ball stops with no splat, droplets or sound;
  - loose (dynamic) props: droplets and sound but no splat, since a splat would not move with them.
  Each splat also bursts paint droplets (a fixed instanced pool) and plays a synthesised splat sound.
- **Targets** (`map.targets`, `paint/Targets.tsx`, `targetState.ts`): Training Ground and Mountain Pass have
  10 to 12 bobbing balloons and 3 practice buddies. A balloon is a kinematic sensor ball (paint hits it, players
  walk through); one splat pops it (burst + sound, balloon counter) and it floats back after 4 s. A practice buddy
  (cartoon dummy with goggles and a smile) takes 3 splats, which stay on it as paint blobs, then is painted out:
  a dizzy spin, wobble and squish, back clean after 3 s. The hit / painted-out / respawn rules are a pure state
  machine meant for step 2's bots and players. `validateMap` checks target placement (`targetPlacement.ts`).
- **Sound** (`paint/paintAudio.ts`): WebAudio oscillators and filtered noise, created on the first click or key
  press (browsers block sound before that).
- **HUD** (`ui/Overlay.tsx`): crosshair with a hit marker on target hits, a paint tank meter (shots left or
  "Refilling…") and a balloons-popped counter. The title says Splat Squad; Mountain Pass is the default map.
- **Painterly look** (`world/PainterlyEffect.ts`): one `postprocessing` Effect, wrapped for R3F with `wrapEffect`:
  a generalized Kuwahara filter (5×5 samples spanning about 2 px at 1080p, strength 0.6, kept light so near objects stay crisp, four overlapping quadrants weighted
  by flatness, the grid stretched along a smooth stroke-direction field), a faint canvas and brush-stroke texture,
  a cool-shadow / warm-highlight split tone and slight ink darkening on strong edges. It runs after tone mapping
  (it compares and grades display-range colours, not HDR) in its own `EffectGroup` pass (it reads neighbouring
  pixels, which inside the tone-mapping pass would be untone-mapped), then vignette, then SMAA. Strengths are
  `paintStrength`, `paintRadius`, `paintTexture`, `paintSplitTone`, `paintInk` in `PostSettings` (defaults in
  `POST_DEFAULTS`, per-map overrides in `theme.post`). `?lowfx` skips it with the other effects; `?nopaint` skips only it.
  A cool back light opposite the sun (`theme.rimLight`, default `RIM_LIGHT_DEFAULT`) edges silhouettes.
- **Test hooks**: with `?testhooks` on the dev server, `window.__paint.fire(n)` queues shots (fire rate and tank
  still apply), `reload()`, `state()` (shots left, refilling, shots fired, splats placed and drawn, balls in
  flight, target hits, balloons popped, buddies painted out) and `targets()`; aim with `window.__player.look(yaw, pitch)`.

### Splat Squad Step 2: paint-bots and Team Splat
Team Splat is the default mode: Pink (you plus bots) against Teal, in 2v2, 3v3 or 4v4, against Rookie, Buddy or
Tricky paint-bots. Practice is Step 1 unchanged (balloons and buddies, no bots).

- **Rules** (`match/`, numbers in `MATCH`): 3 splats paint someone out (your own count is the handicap: 2 "Dad
  mode", 3, or 4 "Kid mode"); back in after 3 s at your team's base inside a 2 s soap-bubble shield, which ends
  early if you fire. No friendly fire: the paint ray passes through team-mates, the shooter and anyone painted out.
  First team to 25 paint-outs wins, otherwise the higher score after 5 minutes ("It's a tie!" when level).
  Esc pauses everything in the round: the clock, the bots, the player, paint in flight and the paint tank (a refill
  in progress waits too). `matchRunning()` = Team Splat, playing, mouse captured. Until the mouse is first
  captured after Play the overlay says "Get ready!" with a Click to start button (not "Paused"), and the browser's
  refusal message shows there too.
- **Spawns**: map spawn points carry `team`; `validateMap` checks every spawn has a team or none does, each team
  has at least 4, and the bases are far enough apart. `pickSpawn` takes the team spawn farthest from everyone else.
- **Navigation** (`bots/navGrid.ts`, `navPath.ts`): a 1 m grid with up to 4 floors per cell, built once per map
  from the map data (no physics): `surfaceHeightAt` for the floor, a headroom column check and a footprint check
  against solids (rotated ones by separating axes) and model collision boxes, then step-height checks between
  neighbours (diagonals need both side routes clear) and a flood fill from the spawns. Build time in Node:
  village ~120 ms, downtown ~135 ms, station ~105 ms, training ~4 ms (85 ms for village in the browser, done
  200 ms after the map loads, cached per map). A* uses a typed-array heap with a generation counter (no per-search
  allocation, ~0.3-3 ms across a map); paths are string-pulled where a walk line stays on the grid.
- **Brain** (`bots/botBrain.ts`, pure; numbers in `BRAIN`, goal layout in `BOT_GOALS`): thinks at 10 Hz,
  staggered. Sight is a view cone and range per level (all-round for 1.5 s after being splatted) plus paint-ray
  line-of-sight checks. Modes: push (lane / attack / guard goals from `botGoals.ts`), chase the last seen spot,
  engage (keep range, strafe, sometimes flank), refill when low. No goal of any kind, push, chase, approach or
  flank, lies within `keepOut` (16 m, less on small maps) of an enemy spawn: `keepOutOfBase` moves it to the edge, so
  no level camps a spawn. Aim leads the target and allows for the
  drop, plus a level-dependent error. Never aims at anyone painted out or shielded. `BOT_LEVELS` sets reaction,
  aim error, fire rate fraction, speed, strafe / flank / guard chance and view range; Rookie never flanks.
- **Bodies** (`bots/Bots.tsx`): each bot is a kinematic capsule moved by its own Rapier character controller
  (same step and slope rules as the player) and fires real paintballs from the shared pool (owner index per ball).
  Its muzzle sticks out past the capsule, so before each shot the stretch from the body to the muzzle is ray-cast
  and the ball is launched just in front of any thin cover in the way (it splats there instead of starting behind it).
- **Never idle for good**: the stuck detector (under 1 m of progress in 3 s while it means to move, including with
  no path yet or a path that ran out short of the goal, where it walks straight at the goal) → a short random walk
  and a new goal. Failed path plans count too: after 2 in a row (or at once when its feet are off the grid) the
  random walk, after 5 it is put on the nearest walkable node (or back at its base). `bots()` reports stuck counts,
  plan failures and rescues.
- **Sight cost**: a line-of-sight check is a Rapier ray plus an any-hit test against the drawn models
  (`paintSurfaces.blocked`, which stops at the first surface found). Rays are capped at 1 per think and 2 per
  physics step across all bots, plus a 0.75 ms time budget per step; pairs take turns by age (the current target
  first) and reuse an answer younger than 0.7 s. A single ray that passes inside the boxes of big detailed models
  (Mountain Pass has ten 6,000-triangle cliffs with 21 m bounds) still tests every triangle, ~2-3 ms in
  SwiftShader; a BVH would fix that and is not done.
- **Look** (Step 2; replaced in Step 2.5 by the bot body family below): team-coloured rounded body, goggles, smile, a yellow toy blaster with a
  team-paint hopper and orange tip, waddle, arm wave, recoil, paint blobs where splatted, the shared painted-out
  wobble, a bubble while shielded, and a name tag (team-mates' tags show through walls).
- **HUD** (`ui/TeamHud.tsx`): scores and clock, splat feed, your splats and paint-outs, a splotch at the screen edge
  the paint came from (worked out from the paintball's travel, not the surface it hit), and when painted out the view tilts and sinks under a team-colour splash with "Painted out
  by X! Back in 3…2…1". `EndScreen.tsx`: winner, score, awards (Most Paint-Outs, Most Paint Spread, Best Teammate),
  your numbers, Play again / Back to menu. An award nobody has earned (only a 0) reads "Nobody yet"; Best Teammate
  counts only players who painted someone out.
- **Cost** (village 4v4, 7 bots, SwiftShader in a container, so frame times say nothing about a real GPU: ~900 ms
  per frame throughout): Step 2 drew 155 calls / 451k triangles in first person. Step 2.5's first version drew
  200 / 578k (618k in third person); merging each character's accessories and blaster into a few skinned meshes,
  a fixed bounding sphere so far characters are frustum culled, and casting shadows only from near characters
  brought it to 134 / 441–459k (third person 141 / 513–550k). Animating all bots takes 0.4 ms per frame on average
  (worst 1.2–1.6 ms) with no per-frame allocations; bot logic per physics step is unchanged (0.1–0.2 ms).
  Bots farther than 28 m skip look-at, foot planting and springs; past 40 m they animate every 2nd frame and past
  70 m every 4th.
- **Test hooks**: `window.__match` with `start({ teamSize, level, handicap })`, `pause()`, `resume()`, `state()`
  (scores, clock, feed, player, shots and stats, nav build time and size, bot step timings: average, worst, worst
  sight, worst plan), `resetPerf()`, `bots()`, `setTimeLeft(s)` and `splat(victim, by)`; `window.__paint.sightProfile()`
  times random line-of-sight checks. `scripts/smoke/team-splat.mjs` drives a whole round with them (by hand, with
  the dev server running; see CLAUDE.md).
- **Firing input, a deliberate change from Step 1**: a click shorter than one physics step (1/60 s) used to be lost,
  because the trigger was only sampled as held or not at each step. `useFireInput` now also counts presses
  (`triggerPresses`), and a press since the last step fires as if held for that step, in both modes.
- **The "2 popped / paint 23 with no input" report**: investigated, not reproduced. Loading the page and pressing
  Play, then reading `__paint.state()` every 2 s for 24 s with no input, always showed 0 shots fired and 0 balloons
  popped, including in headless Chromium, which really grants pointer lock. The only ways to fire are a mouse press
  while the store says the mouse is captured (including after `__player.fakeLock()`, after which any automation
  click fires) and the test hook `__paint.fire()`, and balloons pop only from paintball hits. So the likely cause was
  an automation script: `fakeLock` plus clicks, or a `fire()` call. In Team Splat the balloons are hidden, so bot
  paint cannot pop them.

### Splat Squad Step 2.5: characters and lifelike bots
The owner asked for less boring characters: at least six to pick from, varied in size, strengths and features, one
of them a cat, and bots with more features and realistic movement and reactions, built on existing motion
libraries.

- **One CC0 rig and clip library**: Quaternius' Universal Animation Library (CC0 1.0), fetched from a public GitHub
  mirror pinned by commit (`J-Ponzo/gltf-universal-animation-library`, the Godot "Standard" glTF; quaternius.com
  itself is not reachable from the cloud environment). `assets/manifests/characters.json` lists it with each source
  file's SHA-256; `assets:fetch` checks them and the CC0 licence text, keeps and renames the 20 clips the game uses
  (idle, walk, jog, sprint, crouch idle / walk, jump start / air / land, hit chest / head, a fall, pistol aim neutral /
  up / down / fire, a cast, dance, roll, swim), drops scale tracks and every translation track but the hips',
  resamples, simplifies the mannequin to under 7,000 triangles, quantizes and drops orphaned data: 619 KB, 53 joints.
  Mixamo was ruled out (not CC0, needs an account).
- **Roster** (`characters/characters.ts`, picked on the start screen and remembered in localStorage, `?character=`
  for links): seven original big-headed toy characters on that one rig. Each look (`looks.ts`) rebinds the rig to
  chunky proportions (`CHUNKY`: short thick limbs, a stocky chest, a head 1.5–1.9× life size): bone positions move
  by per-bone link factors, every vertex follows its bones with a per-bone across / along scale, and the skeleton
  gets new inverse binds and rest positions, with the hips' position track scaled in a cached clip copy
  (`lookClips`), so the hit capsule, eye height, IK and ragdoll all use the drawn size (`looks.test.ts` checks the
  drawn top and eye height against `characters.ts`). Big cartoon faces are canvas decals (`faceStyle.ts`,
  `faceDecals.ts`: happy, determined, surprised, dizzy and blink cells switched by texture offset). Layered costumes,
  mitten hands, big boots and the blaster are skinned shapes merged into the body (one draw for all plastic parts,
  one per shiny / glass / glow material); stripes and spots are vertex-colour patterns: Whiskers (ginger cat in a
  hoodie, springy ears and tail; Pounce), Big Bonk (snow giant; Ground Stomp), Pip (tiny, propeller cap; Super
  Jump), Captain Glub (goldfish in a glass diving helmet; Bubble Shield), Zappy (robot with a screen face; Overclock),
  Bloop (giant emoji head and wobbly crown; Bounce Pad), Waddles (penguin; Belly Slide). Size sets the physics
  capsule (so the paint hit area), eye height and camera; speed and jump multiply the movement tuning; splats to
  paint out (2–4) are moved by the start-screen handicap and clamped to 2–5; tank and fire rate feed the paint tank.
  `balanceScore` (sturdiness per square root of hit area, mobility, paint) keeps everyone within 0.93–1.1 of the
  Step 2 player; tests also check that bigger means sturdier and slower.
- **Skills** (E, `characters/skills.ts`, numbers in `SKILL_TUNING`): cooldown 6–14 s, timers only run while the
  match runs. Pounce (leap forward), Ground Stomp (other-team players and bots within 7 m are pushed away, popped
  up and can't fire or steer for up to 1.2 s; a snowy ring shows its reach), Super Jump (13 m/s up, then a
  propeller hover at a quarter of gravity), Bubble Shield (3 s of the spawn shield, which firing pops), Overclock
  (1.8× fire rate for 4 s), Bounce Pad (a pad dropped underfoot that bounces you at once and again each time you land
  on it for 8 s; bots ignore it), Belly Slide (crouched-height slide along the facing, 12 → 6 m/s). The HUD badge shows the
  key, name and seconds left.
- **Animation** (`characters/CharacterRig.ts`, numbers in `ANIM`): every clip is split into a lower-body and an
  upper-body half and driven by hand (times and weights set each frame, `mixer.update(0)`). Locomotion blends idle,
  walk, jog and sprint by speed, with the play rate matched to the clips' measured ground speeds (scaled by the
  character's size) so feet don't slide, all stepping loops sharing one stride phase; strafing and walking backwards
  twist the hips toward the walking direction (and play the loop backwards past ±108°), the chest turns back to the
  aim; standing still, the legs only turn once the aim is 0.9 rad away (turn in place with a shuffle). Crouch, air,
  landing (weight by impact speed) and the skills' full-body moves (roll, swim, dance) blend on top. The upper body
  holds the aim pose blended up / down by pitch, with a fire kick and a recoil bend of the chest. Procedural layers:
  head look-at (limited, shared by neck and head), spring-damper flinch sway of the spine, neck and head away from
  each splat plus a little stumble the way the paint flew, a big stagger when stomped, foot planting (two-bone IK
  per leg onto `surfaceHeightAt`, the hips lowered to let the lower foot reach), springy accessories (ears, tails,
  antennas, hats, propellers spinning faster while running or hovering, `SPRING`), blinking, dizzy stars, and the
  shield bubble.
- **Painted out** (`ragdoll.ts`, `ragdollState.ts`, numbers in `RAGDOLL`): an 11-body Rapier ragdoll (hips, chest,
  head, upper arms, forearms, thighs, shins as capsules sized from the current pose), ball joints at hips, spine,
  neck and shoulders and limited hinges at elbows and knees, thrown the way the paint flew plus the body's own
  velocity; CCD, damping and a speed limit keep it calm. Limbs only collide with the world: not capsules (they would
  spawn inside their own), not each other (overlapping limbs exploded the first version 9 m into the air), and
  character moves, paint and sight rays ignore them. It tumbles 2.1 s, then its bodies are removed and the pose
  blends back to the animation over 0.7 s where it landed (the "get-up"), before the respawn at 3 s. At most 4
  ragdolls exist at once; anyone else plays the fall clip, and so does the player in first person (the ragdoll is
  only built where it can be seen) or anyone whose ragdoll falls through the floor. Pausing disables the bodies; respawn and unmount clean up.
- **Bots** (`characters/botVariants.ts`, `lookSpecs.ts`): one robot body family in the team colour with a visor face
  screen (happy, determined while aiming, surprised just after a splat, dizzy when stunned or out), and per bot
  (seeded by its name, so "Wobbles" always looks the same) a size (small 0.86×, medium, large 1.09×: capsule, hit
  area and eye height follow, and speed goes the other way), hat (propeller, bucket, beanie, party, crown), antenna,
  backpack, goggles, visor colour and shell shade. Same rig, animation, hit reactions, stomp stagger and ragdoll as
  the player. Bots have no skills.
- **Third person** (V, `THIRD_PERSON`): the camera sits over the right shoulder, behind the aim (scaled by the
  character's height), pulled in by colliders and drawn model meshes in the way and easing back out. Paint still
  launches from the eye, aimed at what the crosshair ray hits, drawn leaving the character's blaster. First person
  stays the default; the player's character animates there too (hidden). The camera pivot is cast from the eye
  first, so it never starts inside a wall.
- **Cost** (village 4v4, 7 bots, SwiftShader in a container, so frame times say nothing about a real GPU: ~900 ms
  per frame before and after): draw calls 155 → 200 and triangles 451k → 578k in first person (each character is
  one ~7k-triangle skinned body plus its accessory meshes, drawn again for shadows); 618k in third person. Animating
  all bots takes 0.4 ms per frame on average (worst 0.9–1.7 ms); bot logic per physics step is unchanged (0.1–0.2 ms).
  Bots farther than 28 m skip look-at, foot planting and springs; past 40 m they animate every 2nd frame and past
  70 m every 4th.
- **Test hooks**: `__player.character()` (skill timers, animation weights, tumble, pose), `pick(id)`, `skill()`,
  `thirdPerson(on)`; `__match.bots()` adds size, look, stun, hit reactions, knocks, ragdoll and animation state;
  `__match.ragdolls()`; `__match.freeze(on)` / `advance(s)` / `advancing()` hold the match still and step it by
  exact game time for screenshots; `splat(victim, by, dirX?, dirZ?)`.

### Splat Squad Step 2.6: gear
The owner asked for more paint toys: a richer starter, and gear found in the arena (spread, automatic, sprayer,
throwables, traps, shields), dropped when painted out and coming back when used up, each with upsides and downsides
so none dominates.

- **No downloaded assets**: every toy is an original procedural model built from the characters' shape kit
  (`gear/gearModels.ts`: rounded boxes, spheres, tori, cones; vertex colours), so the payload grows by 0 bytes and
  there is nothing to license. Nothing looks like a real gun: trumpet bells, pinwheels, rainbow barrels, sunflower
  heads, rubber ducks, umbrellas. A model comes in parts (plastic, see-through glass, team paint, glowing bits and
  named moving pieces on pivots) so the first-person view can animate them; in the world (pickups, drops, mines, in a
  character's hand) all parts are merged into one cached geometry per item and paint colour: one draw each.
- **The gear** (`gear/gearDefs.ts`, one typed table): the **Paint Popper** (starter, never dropped: the Step 2 tank
  and fire rate; a see-through hopper of sloshing paint, a gauge needle that follows the tank, a pinwheel that spins
  faster while firing, a dangling star charm, a pump that slides on refill). Its own tricks: every 8th ball is a
  sparkly **Lucky Glob** (drawn bigger and lighter, a twinkle sound, a 1.8× splat, and a 0.6 m splash that counts one
  splat on anyone else of the other team right there, stopped by walls and their own team's shields; the charm grows
  and twirls and the glow parts sparkle when the next ball is one), and holding the trigger while it refills makes it
  sputter (a cough and a dribble every 0.22 s). Bots fire Lucky Globs too. Seven pickups: **Bloop Pump** (8 pellets
  in an even ring, 2.1 blasts/s, 9 m reach; first pellet on someone counts a splat, 4 pellets a second), **Buzz
  Blaster** (10 shots/s after a 0.5 s spin-up, spread 0.035, 20 m reach, slows you to 62% while spinning), **Hose
  Sprayer** (a 24/s stream of slow droplets, 7 m reach; each soaks 50% of a splat, the soak dries off, and pushes a
  little), **Long Drip** (hold to charge 1 s: faster, straighter, the view zooms to 50°; a full charge that travelled
  8 m counts two splats, and past 8 m splashes anyone within 0.6 m of where it lands, not through walls or their own
  team's shield; slow and only 7 drips), **Water Balloons** (2 throws, lobbed, splash 3.7 m), **Sneaky Splat Mine**
  (2, arms in 1 s, blinks, pops 0.15 s after someone of the other team comes within 2 m; other-team paint pops it
  harmlessly), **Pop-up Paint Shield** (one 6 s rainbow umbrella in front of you that stops the other team's paint,
  from either side, while your own team paints straight through, until 10 hits of paint wear it down). Area paint
  counts at most one splat per person per hit, friendly fire stays off, and every splat goes through the same match
  rules as the starter's. The extra items' kinds are typed (`ThrowDef`, `MineDef`, `ShieldDef`), so every number is
  in the table with no fallbacks in code.
- **Balance** (`gearBalance`, tested): a small model turns each blaster's numbers into expected splats per second
  at 4 / 5 / 6 / 8 / 10 / 20 / 35 m (spread vs. a dodging, strafing target with hand wobble, drop guesswork, the pump's
  pattern, the drip's double value and near-miss splash past 8 m, the Lucky Glob's near-miss splash) plus reach, a
  risk penalty (wind-up, slow walking, short range) and the budget (paint × splats per shot at its best range). The
  score is 0.3 × niche (best ratio to the starter, no cap) + 0.4 × relative mean + 0.2 × relative reach + 0.1 ×
  relative budget + 0.15 per extra splat a hit can count − 0.25 × risk, so the Paint Popper scores exactly 1. Splats
  per second:

  | Blaster | 4 m | 5 m | 6 m | 8 m | 10 m | 20 m | 35 m | Score |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | Paint Popper | 1.92 | 1.74 | 1.57 | 1.29 | 1.07 | 0.45 | 0.15 | 1.00 |
  | Bloop Pump | 2.54 | **2.52** | **2.49** | **1.95** | 0 | 0 | 0 | 1.14 |
  | Buzz Blaster | 2.87 | 2.44 | 2.09 | 1.55 | **1.18** | 0.37 | 0 | 1.05 |
  | Hose Sprayer | **3.20** | 2.37 | 1.78 | 0 | 0 | 0 | 0 | 0.90 |
  | Long Drip | 0.33 | 0.32 | 0.30 | 0.80 | 0.75 | **0.54** | **0.32** | 1.04 |

  The tests check that every pickup blaster is the best of all five (starter included) somewhere (bold; the Bloop
  Pump across the whole 5–8 m band, not at one sample), that none
  is at least as good as the starter or another pickup at every range, that the Long Drip stays between 1.6× and
  2.4× the starter at 35 m (2.1×) and under 0.8× at 10 m and closer (0.70× at 10 m), scores stay in 0.85–1.2, peaks
  under 1.9× the starter's, budgets within 0.5–1.5 starter tanks, and that each item's stated pros and cons hold.
  The extras' worth (splats swung per pickup) is worked out from their own numbers (`extraValue`: a lob's hit
  chance at 12 m from its speed, people caught by its splash radius, uses a fight leaves time for by cooldown; a
  mine's chance to be spotted by arm time, and whether its splash still reaches someone who runs from the trigger
  radius during the pop delay; a shield's blocked paint by duration and health): balloons 2.35, mine 1.33, shield
  1.83, all kept within 1–2.5 (a 10 m splash fails the test).
- **Arena pickups** (`map.pickups`, `world/pickupPlacement.ts`, checked by `validateMap`): at least item count + 2
  spots per map, inside the bounds, on a walkable surface, clear of solids, 9 m from every spawn and 6 m from each
  other, reachable on the nav grid, balanced across the two halves and every lane. Each spot is a toy pedestal; a
  resting item bobs and spins over it with a glowing ring in its colour and a floating icon badge (canvas-drawn
  icons, `gear/gearIcons.ts`; pedestals, rings and badges are one instanced draw each). Walk over an item to take it
  (`GEAR.pickupRadius`); a second main blaster is only swapped in with F.
- **Inventory** (`gear/inventory.ts`): the Paint Popper, one main pickup blaster (1 / 2, the wheel, Q for the last one
  used) and one extra item (G or the right mouse button). Pickup blasters have limited paint (no refill); running dry
  switches back to the Paint Popper.
- **Drops and respawns** (`gear/pickups.ts`): a fixed number of each item exists (`GEAR.counts`: 8 items). Painted
  out, your gear falls where you were, with what was left in it, for 20 s (blinking at the end), then goes back to a
  random free spot (away from people) full again; used up (ran dry, last balloon, mine or shield used) it comes
  back after 12 s, never at the spot it was last taken from while another free spot exists. Someone who dropped an
  item can't take it straight back. A top-up takes only what fits; the rest stays in the item where it lies.
- **Runtime glue** (`gear/gearRuntime.ts`, unit-tested with a fake host, including a randomised check that every
  item stays in exactly one place through thousands of pickups, swaps, paint-outs, gives and uses): per participant inventory, trigger,
  cooldowns, soak and pump tally; items, mines and shields; hits by shot kind (the projectile pool now carries a kind,
  power, tag, life and origin per projectile). `PaintSystem.tsx` is its host (spawning projectiles, splats on
  people, wall checks for splashes, ground splats, pushes, sounds) and steps it every physics step;
  `gear/GearWorld.tsx` draws pedestals, items, drops, mines and shields and keeps a Rapier sensor collider for each
  mine and shield (`GEAR_SENSOR_GROUPS`: paint rays stop on them, everything that moves characters or looks for
  them ignores them). Paint of a mine's or shield's own team passes through (`shieldStops`). A splash's sight line
  to each person starts `GEAR.splashLift` off the surface it hit, along that surface's normal, so the wall a balloon,
  Lucky Glob or Long Drip landed on never blocks its own splash. While painted out,
  knocked off balance, paused or getting ready, a pickup blaster's charge or spin-up is cancelled (`cancelTrigger`,
  so a Long Drip never fires on release) and gear keys pressed meanwhile are dropped; people on the same item take
  turns getting first go.
- **Bots** (`bots/botGear.ts`, tested; `BOT_LEVELS` gear fields and the `GEAR.bot*` numbers): hold the blaster
  that suits the range (worked out from the gear table: up to 90% of its reach, the Long Drip from 1.5 × its
  `bigRange` out), walk to
  items worth having within their level's reach when nobody is in sight (`goForItem`, goal kind `pickup`, reached
  only within `GEAR.botPickupArrive`, inside the pickup radius, so they really walk over the item), throw
  balloons now and then (Buddy and Tricky also lob one over cover at someone who just ducked out of sight), drop mines
  while holding a spot, open a shield just after being splatted, steer round enemy mines they notice, and (Buddy,
  Tricky) paint down enemy shields and mines. Rookie rarely bothers with gear. A level's `fireFraction` scales pickup
  blasters' fire rate and charge speed as it does the starter's tank (`stepTrigger`'s rate). The bots and the paint
  system share one `GearRuntime` (`runtime.gear`, built in the same memo as the `PaintRuntime`, so React's dev
  double render cannot split them).
- **Looks and sound**: first-person view models per blaster with moving parts (`paint/Blaster.tsx`); in third person
  and on bots the starter merged into the body is hidden (a per-rig copy of the body geometry with a shorter draw
  range, sharing its buffers) and the held toy is drawn in the right hand with the muzzle moved to its tip
  (`CharacterRig.holdGear`). Pellets, droplets and drips are drawn smaller or stretched from the same instanced
  paintball mesh, and water balloons as big wobbly balls (no extra draws); splashes leave several big splats on the
  ground and a burst of droplets. All sounds are synthesised (`paintAudio.ts`: pump, whirr, hiss, charge whine,
  balloon throw and splash, mine beeps and pop, shield open / hit / pop, pickup chime).
- **HUD**: a gear card at the bottom (1 / 2 slots and the G slot with icons, paint and uses left), the paint meter
  shows the pickup blaster's paint while it is in hand, an "F swap" hint over an item you could swap for, and a toast
  on each pickup ("Got the Bloop Pump!"). How to play lists the gear keys; `?lineup=gear` shows every toy.
- **Test hooks**: `__gear` (`give`, `select`, `use`, `swap`, `useFor` (a bot), `drop`, `spots`, `state`);
  `__paint.fire(n)` fires the blaster in hand (a pulse is a full charge for the Long Drip); `__match.bots()` adds each
  bot's gear.
- **Cost**: 0 bytes of assets; the app bundle grows from 419.6 kB to 443.5 kB gzipped (+24 kB). `?stats` on village
  4v4 Buddy, held still (`__match.freeze`), before → after: spawn view 270 → 303 draw calls and 802k → 938k
  triangles, towards the middle 166 → 190 / 578k → 667k, the other way 226 → 252 / 713k → 828k, third person 242 →
  260 / 778k → 893k. About 25–35 more draws (the pedestals, rings and badges are one instanced draw each; each item,
  mine and shield is its own mesh, and bots and the player draw their held toy) and about 90–135k more triangles
  (the toys' rounded parts), still well under the 1.5M budget. Bots' positions differ between the two runs, so the
  numbers are a guide, not exact.

### Splat Squad Step 3a: phones and tablets (touch)

Goal: the whole game is playable with touch on an iPhone or iPad (and touch laptops), in portrait and landscape,
adapting live to rotation, and light enough for a phone. Step 3b (home Wi-Fi multiplayer) builds on it.

- **One control state** (`src/input/inputState.ts`): `localControls` holds `move` (keyboard keys, the analog
  `stick`, the touch `crouchToggle`, jump / skill press counters), `fire` (trigger held, press counters, refill
  presses, the gear-press queue) and `look` (turns in radians not yet applied). Keyboard / mouse hooks, the touch
  controls and the test hooks all write into it; Player.tsx, PaintSystem.tsx and useMouseLook read it in the physics
  step and frame loop. A network source for a remote player can fill a `createControlState()` of its own. The hooks
  start the counters afresh when the player or paint system mounts. `mergedMoveKeys` adds the stick's run and the
  crouch toggle to the keys; the stick's direction reaches `wishDirection` as an analog axis (its length scales the
  speed, so a gentle push walks slowly).
- **Touch mode** (`touchMode.ts`, the store's `touchMode` / `touchPref`): **Touch controls** in Settings
  choice is Auto / On / Off (remembered in localStorage, read and written in try/catch; `?touch` / `?touch=0` win for
  one visit). Auto starts in touch mode when `(pointer: coarse)` matches or the device is an iPad, including an iPad
  with a trackpad that reports a fine pointer and a Mac user agent (`maxTouchPoints > 1`). Under Auto it also
  switches live (App.tsx): the first real touchstart turns touch mode on (leaving any pointer lock), and a mouse
  pointerdown turns it off again, so hybrids and touch laptops work with whichever they use. There is no pointer
  lock in touch mode: Play / Resume / Tap to start set the store's `pointerLocked` ("the game has the controls")
  directly and `releaseCapture()` clears it (the Pause button, Esc, the page being hidden, the round ending), so
  match pausing, the HUD and input gating work unchanged. Mouse look and mouse fire are ignored only while in touch
  mode (checked per event, so a mouse click flips back to mouse controls); a tablet keyboard still works, and Esc
  pauses (with the mouse captured the browser's own Esc releases the lock as before).
- **Touch controls** (`ui/TouchControls.tsx`, mounted over the HUD while playing): a pure `TouchTracker` follows each
  touch by identifier from start to end. A touch landing on a button belongs to it (it never looks); one landing in
  the left 45 % grabs the floating joystick (its base appears under the thumb, nudged in from the edge only within
  the dead zone, and is dragged along past the rim; pushed past 90 % it runs); any other touch looks (separate yaw
  and pitch sensitivity, light per-frame smoothing in `useMouseLook`, glitch steps ignored). Dragging Fire also aims.
  Buttons: Fire (hold: the same trigger path as the mouse, so the Buzz Blaster spins up and the Long Drip charges
  and releases), Jump, Skill (shows its cooldown), Extra (G), Switch (cycles the blasters), Crouch (toggle), Refill,
  View (first / third person), Swap (only while standing on an item) and Pause. touchcancel with no touches left,
  window blur, the page hiding (which also pauses) and unmounting let go of everything. The stick is drawn by
  writing styles directly, never a React render per move. The layout is measured from the touch layer's own box
  (`getBoundingClientRect`, a ResizeObserver and `visualViewport` resizes; touches are taken relative to it), and
  html / body use `100dvh`. Pressed buttons are kept in a ref that the className includes, so a React render never
  wipes the highlight; the Crouch label is polled from the shared toggle each frame, so the blur / unlock release
  resets both. The pause button's bottom edge is published as `--touch-hud-top` for the HUD rows below it.
  Dragging Fire to aim (at 0.8 of the look speed) is a deliberate extra: thumbs on phones often want to fire and
  fine-tune at once. Glyphs are inline SVG (a splat, arrows, a star, a drop,
  an eye; no gun shapes) or the gear icons.
- **Layout** (`touchLayout.ts`): Fire in the bottom-right corner, two arcs of buttons round it from its left up to
  straight above it (spaced by the chord their size needs), Swap above them, Pause top left; sizes are shares of the
  short screen side, clamped (TOUCH in constants), and safe-area insets are respected. styles.css reads
  `env(safe-area-inset-*)` once into `--sat` / `--sar` / `--sab` / `--sal` and everything else (the overlays, the HUD,
  the layout probe) uses those; the dev-only `?insets=t,r,b,l` overrides them to fake a notched phone. Unit tests lay it out for seven phone and tablet screens in both orientations: on screen, clear of the
  notch, no two buttons touching, the joystick's home clear. In touch mode the HUD moves to the top (score centre,
  tank right, your splats and the feed left under Pause, the gear card under the score; key hints and the skill
  badge hidden; the gear card shows the held blaster's short name and the swap prompt shows without its key).
  Rotation and resizes re-lay the buttons (again after 350 ms: iOS reports the size late); the canvas follows by
  itself.
- **Page behaviour**: `index.html` has `viewport-fit=cover` and no user scaling; html / body are fixed with no
  overscroll; the game root has `touch-action: none`, no text selection or long-press callout; menus scroll with
  `touch-action: pan-y`; `gesturestart` / `gesturechange` / `dblclick` are cancelled in touch mode. Every screen
  (start, picker, get ready, pause, results, painted out, gear card) uses clamp() sizes and small-screen media
  queries. The start screen is a scroll area plus a fixed footer holding Play, so Play is always in reach and never
  covers an option (the smoke script scrolls every control into view and checks it).
- **First-person blaster on tall screens** (`paint/viewModel.ts`): the camera's vertical field of view is fixed at
  75°, so a portrait phone sees little to the sides. The blaster's sideways offset is capped at
  `BLASTER.maxScreenShare` (0.45) of the visible half-width at its depth, so it stays fully on screen in portrait;
  16:9 and wider are unchanged.
- **Paint near the camera** (`paint/nearFade.ts`): paintballs and droplets within `NEAR_FADE` (0.25–0.45 m) of the
  camera shrink to nothing instead of filling the screen, and droplets age by the physics' 0.5 s frame clamp rather
  than 0.1 s. The cause of the big pink blobs in the first landscape screenshot: point-blank splats on a wall fling
  droplets back at the eye, and at 2 frames a second a 0.1 s clamp kept each droplet alive five times too long while
  bursts kept coming at the physics rate.
- **Quality tiers** (`quality.ts`, QUALITY in constants): `high` (desktop: pixel ratio up to 2, all effects, 4096
  shadows), `medium` (the phone default: pixel ratio capped at 1.5, no ambient occlusion or painterly pass, 2048
  shadows, 60 % scatter and grass, 60 % weather, 3 ragdolls) and `low` (ratio 1.25, no bloom either, 1024 shadows,
  40 %, 2 ragdolls). Every tier keeps the colour look (saturation, AgX tone mapping, vignette, SMAA), so a step
  down never shifts the colours mid-round. `?quality=high|medium|low` overrides. `?lowfx` keeps its Step 2 meaning
  (no effect chain, the renderer anti-aliases and tone-maps with ACES itself, 2048 shadows, half scatter, grass and
  weather, the usual pixel ratio) and never adapts. When the tier came from a touch device, `FrameWatch` steps it
  down once a 4 s window after a 6 s warm-up averages over 30 ms a frame; only frames of real play count (it starts
  over on a new map or round and whenever paused or in menus). A step changes only what differs: the pixel ratio,
  the sun's shadow map (its render target is freed and rebuilt at the new size), scatter, grass and weather counts,
  and the effect chain (keyed by level); the environment map, sky and physics stay as they are. The dev-only
  `window.__quality` sets a tier and reads the environment map id, shadow size and pixel ratio. `?stats` shows the
  tier, pixel ratio and drawing size.
- **Sound on iOS**: the AudioContext is resumed (and a silent sample played) on every pointer / touchend / click /
  key gesture until it runs, also after iOS interrupts it; Web Audio on iPhone is silent with the ring switch on silent.
- **Tests**: touch detection, stick maths (dead zone, rescale, clamp, sprint, floating base), look maths and
  smoothing, the tracker's zones and multi-touch life cycle, the layout on every screen, quality picking, the lowfx
  profile, the colour look on every tier and the step-down watch (including its resets), the control state's merge
  and release, analog `wishDirection`, `applyLookTurn`, touch-mode detection and Auto switching, the blaster offset
  for any aspect, the near-camera fade and droplet ageing. `scripts/smoke/touch.mjs` drives the whole journey with
  real (emulated) touch events in Chromium as an iPhone 13 in portrait and landscape, a short journey as an iPad
  Mini both ways and as a notched landscape phone, and desktop checks (a short window, a touch laptop, an iPad with
  a trackpad, the Touch controls option).
- **Cost**: `?stats` on village 4v4 Buddy, 25 s into a round, in headless SwiftShader (CPU rendering, so only the
  ratios mean anything; a real phone GPU is far faster): desktop 1280x720 high about 1.0–1.3 s a frame, 303–325
  draw calls, 930k triangles; iPhone 13 portrait medium (585x1266 drawn) 340–390 ms, 227–237 calls, 750–800k
  triangles; low (487x1055) 230–270 ms, 209–223 calls; the same phone forced to high (780x1688) 1.05–1.14 s. The
  phone tier draws about 3x faster than high on the same screen. Bundle: +about 6 kB gzipped.

### Splat Squad: Capture the Flag (game mode)
A second match mode next to Team Splat (`MatchMode` 'splat' | 'flag' | 'ffa' in the store, the third being Free-for-All below; picked on the start screen and
remembered; numbers in `CTF`). Each team's flag stands on a base pad at its home (`map.flags`, or derived: the centre
of its team spawns moved about 6 m towards the other team, then the nearest nav node where a flag fits at least
`CTF.fromSpawn` from every spawn, so grabs aren't made among defenders just back with spawn shields). Walking within `CTF.grabRadius` of the other team's flag picks it up; carrying it
to your own pad while your own flag is home captures it (+1; 3 wins, else more captures after 5 minutes). A carrier
painted out drops the flag on the nav grid (a carrier put somewhere else in one step, by a fall out of the map or a
stuck bot's rescue, drops it where they were; whoever dropped it can't grab it back until out of reach); touched by its own team a dropped flag goes home, by the other team it is
picked up again, untouched for 20 s it goes home by itself. Paint-outs count in the stats and feed but don't score.
The carrier walks at 0.9 of their speed (Player and Bots). No new buttons: everything is walking into things.
- `MatchRuntime` steps the pure rules (`flagState.ts`) every physics step from everyone's feet; captures count
  straight into the match's scores object (one count), and `flagEventToMatch` (pure) adds feed lines and ends the
  match on the winning capture; it writes the flag chips to the store when a shown value changes and the HUD pointer
  (`flagPointer.ts`: your own dropped flag, home while carrying, else the other flag) every step; awards are Flag
  Hero, Best Defender and Most Paint Spread.
- Bots (`botFlag.ts`): one in three bots on a team defends; the rest attack (through their lane first, then to the
  flag). Carrying, returning their own dropped flag and stopping the enemy carrier are urgent (walked while firing);
  escorting and defending give way to fights. Holding goals and chasing the carrier stay out of the enemy base like
  every other goal; the chase and return ranges have 3 m of slack once on that errand; a bot may walk to an item first
  when its goal isn't urgent or the enemy flag is still far.
- HUD: the mode's name under the clock, a flag in each score pill, flag chips under the score (on touch screens
  only flags that are away, compact, with who has it), the carrier's banner, an arrow on an oval round the crosshair towards the goal. Short synthesised sounds for grab, capture,
  return / home and drop (`playFlag`), on every device.
- Home Wi-Fi: the host picks the mode in its lobby (`LobbyOptionsMsg.mode`, remembered on the host like its other
  options); the round start carries it (`StartMsg.mode`, `net.setup.mode`) and the results carry it back with each
  place's flag numbers (`OverMsg.mode`, `flagStats`). Only the host runs the flag rules: a guest's walking into a flag
  is judged from its checked poses (the drive moves its place on the host), and an away guest or a paint-bot taking
  a place drops a carried flag (`leftPlace`). Both flags ride in every snapshot (status, carrier, position to 1 cm,
  return timer in tenths: 9 bytes a flag, about 360 B/s per guest at 20 snapshots a second; Team Splat adds one byte),
  so a guest that reconnects is right again within one snapshot; flag moments also go as ordered `flag` events (the
  sounds), and flag feed lines travel in the score event (`[id, by, -1, code]`). A guest's mirror puts the flags in
  place (`applyFlags`), which drives its HUD, its own slower walk as a carrier (PoseGuard's speed cap is far above
  either speed, so a carrier is never held back) and the drawn flags, on puppets' backs too.

### Splat Squad: Free-for-All (game mode)
The third match mode (`'ffa'`, numbers in `FFA`): no teams, everyone for themselves, on every map. A paint-out is a
point for the painter (`modeRules('ffa')`: `perPlace`); first to 10, or the most points after 5 minutes; a shared top
is a tie ("It's a tie between Ana and Pip!", "Nobody scored – it's a tie!"). One device: 4, 6 or 8 players with
paint-bots; home Wi-Fi: every person a place (joining order, host first), bots fill to the host's count, max 8.
- One helper answers "is this someone else?" everywhere (`match/teams.ts`): `sideOf(mode, entry)` is the team, or
  `p<index>` in Free-for-All; `rivals` / `rivalSides` compare sides; `paintColorOf` gives the team colour or the
  place's own (`FFA.colors`, 8 saturated colours, Pink and Teal first, none pale). Paint hits, splat rules, stomps,
  auto-splat, bot sight, mines, shields, splashes and name tags all ask it; `GearRuntime` works on sides.
- Spots (`world/ffaSpawns.ts`): `map.ffaSpawns`, or derived by farthest-point sampling on reachable nav nodes (12
  aimed, clear of solids, pickups, flag pads, bounce pads and elevators, base-near nodes scored down). Place 0
  starts on a seeded spot (`ffaStartSeed`: roster names and round, the same on every device), the others as far as
  possible from those already given; respawns and rescues take the spot farthest from everyone in play.
- Bots (`buildFfaGoals`): roam points spread over the map, away from the spawn spots; they hunt the nearest rival
  they see, back off away from it to refill, and watch where they last saw one while waiting. Sight rays go to the
  rival with the oldest answer first (`sightTurns.ts`), so no place is hunted more for its index (all modes).
- HUD: your place and points and the leader in the pills (the next one when you lead), clock and "Free-for-All ·
  first to 10", a top-3-plus-you row on desktop; the paint tank in your own colour. Results: a podium of up to three
  places that scored, the rest below, awards Most Paint-Outs, Most Paint Spread and Best Dodger.
- Home Wi-Fi: `LobbyOptionsMsg.ffaSize`; the lobby lists everyone in the colour (and colour name) they will play;
  the score event carries every place's points (`pts`, `applyPoints`), a rejoin is sent the scores again, and
  `OverMsg.ranking` carries the host's ranking. The HUD orders places by points then index on every device (guests
  have no tie-break numbers). `NET.version` 3.

### Phase 3: Weapons and HUD (original plan, superseded by Splat Squad above)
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

### Splat Squad Step 3b: play together on home Wi-Fi (built; replaces the old Socket.io plan)

Goal: a parent hosts on the family PC; kids join from an iPad, an iPhone or another computer on the same Wi-Fi with
Safari, and everyone plays one Team Splat round, paint-bots filling the empty places. Up to 8 people (`NET` in
constants holds every rate, delay and timeout).

- **One Node process, no game server.** `npm run host` (scripts/host/host.mjs) builds the game when the code changed
  (a stamp in dist/), serves dist/ on 0.0.0.0:4173 (static files only, gzip, nothing outside dist/), answers
  `/net-info` (the computer's LAN addresses, best guess first: `rankAddress` in lanAddress.mjs puts real Wi-Fi /
  Ethernet adapters first, then a `vEthernet (External...)` switch bridging the real card, then the Windows Mobile
  Hotspot (`Local Area Connection*`, 192.168.137.x), then WSL / Hyper-V / VirtualBox / VPN / CGNAT ones) and runs
  the relay at `/net` on the same port. It prints the address and a QR code drawn with light blocks on a dark
  background (terminalQr.mjs), so it reads the right way round on a black Command Prompt (the unit test decodes
  its own output). The static server survives bad requests (stat and read errors, client errors). The relay
  (relay.mjs, room.mjs) only does room bookkeeping (one host, guests numbered 1..255 round-robin so a stale id is
  not reused at once, `peer` and `host-left` notices, ping / pong every 5 s to find dead sockets) and routes
  frames: the host's frames start with a routing byte (0 = every guest), a guest's get its id put in front. A slow
  guest socket (over `BACKLOG_LIMIT` bytes waiting; the host page does the same on its own socket with `NET.backlog`)
  is skipped for snapshots only, never for ordered events, and frames to the host are never skipped (their first
  byte is the sending guest's id, not a message type); a malformed
  frame is ignored, never fatal. Host event frames are split to stay under the relay's frame limit. The game itself runs in the browser tab that pressed
  "Host a game". `npm run dev` attaches the same relay to Vite's server (vite.config.ts); one-device play never
  opens a socket. The `?testhooks` hooks exist only where the build-time define `__SPLAT_TESTHOOKS__` is true: the
  dev server, and `npm run host -- --testhooks`, which builds a separate copy into dist-testhooks/ for the
  multiplayer smoke script. A normal `npm run host` build has no hooks.
- **Host only.** "Play on this computer too" (on by default) in the host's lobby: off, the PC takes no roster place
  and no name (an iPhone may then be "Casey" too) and watches (Spectator.tsx: an orbit view or following a player,
  arrows to switch; the watch bar keeps Pause and Stop hosting). `MatchRuntime` then has `me = -1` and a watcher
  participant that is never in the roster.
- **Why the host's tab is authoritative.** The host already runs the whole simulation (bots, gear, paint, match
  rules) for one device; making it the referee for everyone reuses all of it unchanged and needs no headless
  physics on Node. The cost is that the host's computer must keep its tab visible (hiding it pauses the round).
- **Movement: client-authoritative, sanity-checked.** Each guest moves its own player with the full local
  controller (no input lag on a phone) and sends a 28-byte pose 30 times a second, stamped with the guest's own
  send time. The host maps that stamp onto its clock (`PoseClock` in hostRules.ts: the smallest delay seen), so a
  pose's gap is the time between sends, not between arrivals. It blends the poses `NET.hostDelay` behind
  (interpolation.ts) through `PoseGuard` (no faster than `NET.maxSpeed` over that gap, a jump further than
  `NET.teleport` plus the gap's reach held as a glitch for `teleportGrace` seconds of real time before it is
  believed, kept inside the map) and puts the guest's kinematic capsule there, also while the host's round is
  paused or held still, so the host's paint and bots see it. A spawn epoch on every respawn and every hand-back
  makes poses from before it count for nothing.
- **Paint: guests fire, the host decides.** A guest launches its own paint at once (for show) and sends a fire
  event (blaster, origin, direction, charge, a seed: `GearRuntime.shoot` draws spread and pellets from it, so the
  host replays the very same pellets; and the guest's render time on the synced host clock). The host checks it
  (hostRules.ts): the shooter's own fire rate and paint tank (`ShotGate`, a token bucket with a little slack for
  jitter, the Overclock boost included), the main blaster really held, the origin within `NET.fireReach` of the
  shooter's body as the host has it, and fire stamped before a pause began is still taken while fire after it is
  dropped (`pausedFire`; counted in `net.fireStats`). Lucky Glob is the host's own count. **Lag compensation:** the
  host keeps 1.5 s of everyone's capsule positions (`PositionHistory`, recorded each step) and judges a
  guest's shot against people where they were at the guest's render time, rewound at most `NET.maxRewind`
  (250 ms; `rewindFor`, `segmentHitsCapsule`); walls and the map still come from Rapier. (The smoke test raises
  the cap to 1.4 s with a test hook, as its SwiftShader pages answer about a second late.) The host launches it for
  real; its hits, splats,
  paint-outs, scores, pickups, drops, mines and shields count. Every projectile the host launches goes to the
  guests (20 bytes each) and they fly it themselves, cosmetically: splats where it lands on their own copy of the
  map, no paint state. Requests a guest may not decide on its own (extra items, swaps, slot keys, stomps, the
  bubble shield, a bounce pad) go to the host as small JSON acts. A swap request is latched for
  `GEAR.swapLatch` s, so it still happens when the host's copy of the body reaches the item a moment later.
- **Skill effects for everyone.** Stomp rings and bounce pads are host events (`skill`), kept in
  `MatchRuntime.skillShows` and drawn by SkillShows.tsx on every device (the host's puppets and the guests' too;
  a guest's pad counts when it is within reach of its body across the ground, up to a bounce's height above it, as
  its first bounce may arrive with it);
  bubble shields and stuns ride in the snapshot flags.
- **Snapshots.** 20 a second (4 while paused): match time, clock, score and per participant 24 bytes (position
  in cm, yaw in 1/65536 turn, pitch, velocity, flags for grounded / crouched / out / shielded / stunned / aiming /
  away / connected, special move, shot count, gear in hand, splats, respawn and shield time, epoch). Guests draw
  everyone else (Puppets.tsx) `NET.interpDelay` (100 ms) behind the host's clock (`HostClock`: smoothed, never
  backwards, standing still while paused; each snapshot observed with its own arrival time, and puppets sampled
  after that step's snapshots are in), blending neighbours and extrapolating at most `maxExtrapolate`; a gap
  over `maxGap` holds instead of sliding. Events (splats with direction, the score and feed, respawns, knocks,
  each guest's inventory, the gear world, gear sounds and ground paint) go in order as JSON every second step.
  Measured on localhost with 4 participants: see the Step 3b notes in CLAUDE.md.
- **Lobby (lobby.ts, pure).** The title offers Play (on this device), Host a game, Join a game. The host's
  lobby shows the address big with a QR code, who joined (names remembered on each device), teams (newcomers go
  to the smaller team, tap a name to move them, Balance), a handicap per person (2 Dad mode to 4 Kid mode), map,
  team size (never fewer places than people) and bot level. Play gives everyone a roster place (people first, then
  paint-bots with names nobody has), everyone loads, and a 3-2-1 countdown starts on all devices together.
- **Pause by anyone.** Esc or the touch Pause button asks the host; the round stops for everyone with
  "Paused by Sunny"; anyone's Resume carries on (`pauseRule`). Game-made releases of the controls (results, a
  touch / mouse switch) are marked quiet (`releaseCapture({ quiet: true })`) and do not pause.
- **Leaving and coming back.** Each device makes a random reconnect token once (localStorage, a memory fallback
  if storage is refused; no secure-context APIs, as the game is served over plain http on the LAN) and joins with
  it: the token, never the relay id or the name, says who it is, so a new person with the same name never gets
  someone else's place (tokens are never sent to other devices). A guest whose connection drops, whose page is
  hidden (iOS freezes hidden pages), or that says nothing for `NET.timeout` once it has loaded is "away": its place
  stands still and shielded for `NET.awayTimeout` (60 s), then a paint-bot plays it. The guest reconnects by itself
  while its page is visible (after `NET.reconnectFirst` s, backing off to every `NET.reconnectMaxEvery` s, until
  `NET.awayTimeout` after the drop; each new socket gets its own silence clock, `guestRetry.ts`), or as soon as the
  page is shown again, and gets the same place back: if it still has the round
  loaded it carries on at once, otherwise it loads the round again and the host hands the place back when it says
  it has (where the bot left it; a new epoch and a spawn event, which works while paused). Leave says goodbye, so
  that place goes to a bot at once. A page that itself stood still (a long frame) does not time anyone out. The
  host closing (or the relay going) shows the guests a friendly "The host left" card. "Play again" names the round
  and only counts once that round is over.
- **The host's window hidden.** A hidden tab gets no animation frames, so the simulation stops: the round pauses,
  a countdown is called off, guests see "Waiting for the host's screen" and nobody can resume or start until it is
  back (`session.hostScreen`, from `visibilitychange`).
- **Not done / limits.** Lag compensation covers people only (bots and players; balloons, mines and shields are
  judged at the host's present), and only up to 250 ms; guests see others' ragdolls as the animated flop; one game
  per relay; LAN only (no internet play, no accounts, no encryption: home networks only).

### Splat Squad Step 3c: easier phone controls (tilt, auto-splat, the secure address)

Goal: a phone needs at most two fingers, and fingers cover less of the screen. The owner's family found moving,
looking and firing at once (three touches) too hard on an iPhone.

- **Controls choice** (`input/controlsMode.ts`, the store's `controls` / `autoSplat`): Tilt (the default), Thumbs,
  Classic, in Settings and on every pause card in touch mode (`ControlsChoice` in StartScreen.tsx), remembered in
  localStorage (try/catch), `?controls=` for one visit. `controlsFeatures(mode, autoSplat, tiltReadiness)` says what
  is on: Tilt with readings coming ('on') = no stick (the tracker's move zone is 0, so every touch off a button looks),
  tilt, auto-splat, the `tilt` layout; Tilt still starting (needs permission, asking, waiting for the first reading)
  = the `tilt` layout (with "Tilt on") plus the thumb stick, so nobody stands stuck; Thumbs = the Step 3a stick with a
  smaller Fire, auto-splat; Classic = Step 3a exactly, no auto-splat. A Tilt that can't work ('off') is drawn and
  played as Thumbs. Auto-splat works in every match round (Team Splat, Capture the Flag, Free-for-All), not in Practice (its targets are not candidates); its sight ray ignores people, so it can fire at a rival standing behind someone else.
- **Tilt maths** (`input/tiltMath.ts`, pure, `TILT` in constants). Each `deviceorientation` reading's beta / gamma
  becomes the direction of gravity in the device's axes (`Z(α)·X(β)·Y(γ)`, α drops out), turned into screen axes
  with `screen.orientation.angle` (or `window.orientation`). Using the vector, not the angles, avoids the gimbal
  jump of gamma near upright. The first reading after tilt starts (each time the round gets the controls), after
  Re-centre or a double tap on an empty spot, and half a second after the screen rotates is the neutral: a frame of
  gravity then, the screen's x made perpendicular to it ("side") and their cross product ("forward", the way gravity
  moves when the top edge tips away). Tilt = asin of the current gravity along those axes, so any holding angle works
  (flat, upright, screen facing down on the couch). A small cross-talk share keeps a sideways roll of a leaning phone
  from drifting backwards (a second-order effect). Then dead zone (4°), full speed (20°), run when tipped 27° and
  mostly forward (the stick's own run rule), and a 60 ms low-pass. The result is a `StickReading` written into
  `localControls.move.stick`, so Player.tsx and `wishDirection` are untouched.
- **When tilt can't work** (`input/tiltStatus.ts`, pure): insecure page (browsers give orientation only to https or
  localhost), no `DeviceOrientationEvent`, iOS permission needed / asking / denied, waiting for a reading, on, or no
  reading after 2.5 s. Failures fall back to Thumbs with a friendly note (in the round and on the menus; the insecure
  note names `https://<this host>:<secure port>/` from `/net-info`). iOS's `requestPermission()` must come from a
  tap: `usePointerLock`'s `lock()` (Play, Resume, Tap to start / get ready, Jump back in) and the lobby's Join call
  `askTiltPermission()`, and the Re-centre button turns into "Tilt on" when permission is still needed (asked on
  touchend; a second tap while the prompt is up never asks twice). A "no" falls back to Thumbs for this visit with a
  note; the saved choice is kept. Picking Tilt again calls `requestPermission()` again at the next tap, but iOS
  keeps answering "denied" by itself until Safari is closed completely (what the note tells the player). Tilt writes the stick only while its status is
  'on', so the thumb stick owns it while tilt starts or after a fallback; the no-data timer runs only while
  listening. Glue: `input/tiltInput.ts`.
- **Auto-splat** (`input/autoSplat.ts`, pure, `AUTO_SPLAT`; glue in PaintSystem.tsx's `autoStep`). Each physics step
  in touch mode with the option on: candidates are the other participants (enemy, not painted out or shielded or
  away); the pick is the one whose body plus a 0.04 rad margin contains the crosshair, within 85 % of the held
  blaster's reach (capped at 32 m); one Rapier ray (people ignored) and one drawn-surface check prove the line of
  sight. `autoTrigger` holds while on target and 0.15 s after (spin-ups don't wind down on a flicker); for the Long
  Drip it charges on target and lets go at full charge (a charge that loses the target is let go after 0.6 s); never
  while empty or refilling. The result is `localControls.fire.autoHeld`, OR-ed with the player's own trigger
  (`triggerDown`), so the tank, fire rate, spin-up, charging and, for a guest, the host's shot checks all apply
  unchanged. While on target, touch look turns at 0.65 speed (light magnetism, `autoAim` + useMouseLook). Bots and
  mouse players never have it.
- **Layouts** (`touchLayout(w, h, insets, mode)`): Tilt draws Fire, Jump, Skill, Extra, Switch, View and Re-centre
  smaller (sizes `TOUCH.tilt*`, at least 44 px) and more see-through, Swap only on an item, Pause top left; no Crouch
  or Refill (the tank refills itself when empty; Thumbs has both), a small tilt indicator where the stick rests, the
  stick's spot clear of every button (for while tilt starts), and nothing in the middle 40 % of the screen
  (unit-tested on seven screens). Thumbs = Classic with `TOUCH.thumbsFireSize`.
- **The secure address** (`scripts/host/cert.mjs`, host.mjs). `npm run host` serves the same handler on https 4443
  next to http 4173 and attaches ONE relay room to both servers (`attachRelay([http, https])`), so the computer (http)
  and the phones (https / wss) meet in one game; the page builds its socket URL from its own protocol (`relayUrl`).
  The certificate is self-signed (RSA 2048 from Node's crypto, wrapped and signed SHA-256 by node-forge, pinned; no
  openssl, which Windows lacks), names localhost, 127.0.0.1, the computer's name and its likely home-network
  addresses (not WSL / VPN adapters, whose addresses change at each boot), lasts 820 days in all (start backdated a
  day; Apple's devices refuse more than 825), and lives in `~/.splat-squad/https/` so a fresh download keeps it; it is
  made again when missing, damaged (certificate or key), when the key doesn't match it, when it lasts longer than 825
  days (read from the certificate itself), within 30 days of expiring or missing a current address. If the secure
  port can't be used (busy, or the same as `--port`) the host says so in plain words, closes the secure server, stops
  advertising it (`/net-info`, the lobby, the console) and carries on over http. The console and the host's lobby show the https address and QR code for
  phones, explain the one-time "not private" warning, and keep the http address for the PC. `/net-info` lists both.
- **Tests**: see CLAUDE.md (Step 3c). `scripts/smoke/touch.mjs --only tilt` drives the whole tilt journey with
  synthetic orientation events; `scripts/smoke/multiplayer.mjs --secure` runs the Step 3b journey with the guests on
  the https address over wss. Real phones, sensors, permission prompts and certificate warnings are untested.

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
- **Screen effects** (`MapEffects.tsx`): ambient occlusion (N8AO), bloom, saturation, AgX tone mapping, the
  painterly look (section 4, Step 1), vignette and SMAA anti-aliasing, tunable per map. The quality tier drops the
  costly ones (Step 3a); `?lowfx` turns them all off for slow machines; `?nopaint` turns off only the painterly look.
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
- **Asset pipeline:** all textures and models are CC0: maps from Poly Haven, the character rig and animations from
  Quaternius' Universal Animation Library via a GitHub mirror pinned by commit (`assets/manifests/characters.json`,
  section 4 Step 2.5).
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
Pick a character and a map and press Play to capture the mouse; Esc releases it. Click to shoot paint, R to refill,
E for the character's skill, V to switch between first and third person.
`npm run dev:lan` (vite --host) also serves the game to phones and tablets on the same network (touch controls;
docs/GETTING_STARTED.md section 6). `npm run host` serves the built game and the relay for playing together on
home Wi-Fi (docs/GETTING_STARTED.md section 7; port 4173, `--port` to change, `--rebuild` / `--no-build`). `?touch` / `?touch=0` force the touch controls on or off; `?quality=` picks a tier.
Add `?debug` to the URL to see physics colliders.
