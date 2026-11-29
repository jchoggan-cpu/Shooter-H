# Shooter-H (Splat Squad)

Splat Squad: a family-friendly, non-violent first-person paintball game in the browser, built with React Three
Fiber + Three.js, Rapier physics (`@react-three/rapier`) and Zustand. Architecture and phase plan: `docs/ARCHITECTURE.md`.
Players are aged 9+: nothing may look like a real gun, and no violent words in the game ("splat", "painted out",
never "kill", "damage", "die").

## Commands

- `npm ci` – install exact pinned versions from `package-lock.json`.
- `npm run dev` – dev server on http://localhost:5173 (fixed port, below 49152).
- `npm run dev:lan` – the same, also served on the local network (`vite --host`) so a phone or tablet on the same
  Wi-Fi can open it (touch controls; `docs/GETTING_STARTED.md` section 6). Home networks only.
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
- Step 2.6 gear is procedural (`src/game/gear/gearModels.ts`): no downloaded models, sounds or icons. Gear numbers
  live in the `GEAR_DEFS` table (`gearDefs.ts`, balance-tested) and `GEAR` in constants; pickup spots are map data
  (`map.pickups`, checked by `validateMap`).
- Map looks are data too: `theme.cover` / `particles` / `skyBody` / `fog.density`, `map.scatter`, `map.grass`,
  `map.effects` (fire, hologram, lightShaft, screen); all documented in `mapTypes.ts` and checked by
  `validateMap`, including budgets (fire lights count toward the 8 point lights). Check performance with `?stats`.

- Step 3a input: every input source (keyboard / mouse hooks, `TouchControls.tsx`, test hooks; later the network)
  writes the one control-state shape in `src/input/inputState.ts` (`localControls`); game code reads that, never
  DOM events. Press counts are counters, held things booleans released together by `releaseHeld`. Touch mode
  (the start screen's Touch controls Auto / On / Off, remembered; Auto = `(pointer: coarse)` or an iPad, switching
  live on the first touch or a mouse click; `?touch` / `?touch=0` for one visit) has no pointer lock: the store's `pointerLocked` means "the game has
  the controls" and `releaseCapture()` gives them back. Touch tuning and button sizes are `TOUCH` in constants;
  button spots come from `touchLayout.ts` (tested on phone and tablet screens in both orientations).
- Quality tiers are `QUALITY` in constants (`high` desktop, `medium` phone default with adaptive step-down, `low`);
  `?quality=high|medium|low` overrides. Every tier keeps the same colour look (AgX, saturation, vignette, SMAA); a
  step changes only what differs (pixel ratio, shadow map size, decor / weather counts, the costly effects), never
  remounting the environment. `?lowfx` keeps its old meaning (`QUALITY.lowfx`: no effect chain, 2048 shadows).
  New heavy features should read the tier settings, not `?lowfx`.

- The browser console shows two harmless upstream deprecation warnings (`THREE.Clock` from R3F 9.8.2 on
  three 0.186, and Rapier's WASM init parameters from @react-three/rapier 2.2.0). They go away when those
  libraries catch up; don't "fix" them by unpinning versions.

## Known test gaps

- **What unit tests cover:** pure logic only.
  - Maps: structure and validation, kit pieces, surface heights, scatter and grass placement and budgets, target placement.
  - Player: look math, movement math (including the analog stick axis), key bindings (including ignoring
    Ctrl/Cmd/Alt shortcuts).
  - Touch and quality (Step 3a): touch-mode detection, joystick maths (dead zone, rescale, clamp, sprint, the
    floating base), touch-to-look and smoothing maths, the multi-touch tracker (zones, buttons never look, Fire
    aims, one stick thumb, cancel, reused ids, resize), the button layout on seven phone / tablet screens in both
    orientations with safe areas, the control state's merge and release, quality tier picking, the lowfx profile,
    the colour look on every tier and the step-down watch with its resets, touch-mode detection (iPad with a
    trackpad) and Auto switching, the blaster offset for any aspect ratio, the near-camera paint fade and droplet ageing.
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
    painted-out or shielded players, refills, level differences, the pickup goal, reached only once inside the pickup radius).
  - Gear (Step 2.6): the gear table and balance (every pickup blaster the best of all five, starter included, in
    one range; none at least as good as the starter or another pickup everywhere; the Long Drip's far and near
    limits; the budget in the score; the extras' worth worked out from their own numbers, pros and cons hold in the
    numbers), the Paint Popper's Lucky Glob (every 8th ball, its splash) and refill sputter, every trigger mode plus
    cancel and the bots' rate share, pellet rings, spray and throw maths, splash / pump tally / hose soak, mines,
    one-sided shields, inventory slots, swaps and top-ups that leave the rest, the pickup / drop / despawn / respawn
    life cycle (respawning away from where it was taken), pickup spot validation on every map, the gear keys, the
    store's gear card, bot gear choices and bot ranges (taken from the gear table, each within its blaster's reach),
    and `gearRuntime.ts` end to end with a fake host, including a randomised check that every item stays in exactly
    one place and splash sight lines starting just off the hit surface (`GEAR.splashLift` along its normal).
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
    and cleaned up, skill cooldown, stomp knocks) and takes screenshots; looks are judged by eye. The ragdoll checks
    sample the hips every 0.1 s during the tumble and fail if they never see it (or never see the get-up); they
    check one bot on one map, not that ragdolls never sink anywhere.
  - Big Bonk's 2.0 m capsule is taller than the nav grid's headroom: he can't fit everywhere bots can (no low
    ceilings on the current maps).
- **Gear glue not covered:** nothing automatically proves `GearWorld.tsx` (drawn pickups, drops, mines, shields and
  their Rapier sensor colliders), the gear parts of `PaintSystem.tsx` (hits by shot kind, splashes on the ground, the
  hose push, the Long Drip zoom, Lucky Glob launch and the sputter, cancelling on pause / paint-out / stun), the view
  models in `Blaster.tsx` (the Lucky Glob charm), `CharacterRig.holdGear`, the bots' gear glue in
  `Bots.tsx`, the gear card, toast and icons, or the gear sounds.
  - Nor that the gear is fun or fair in play (the balance test uses a model, not playtests), that bots use it well,
    or that the toys look good. The smoke script checks the journey (pickups, each blaster, a balloon, a mine, a
    shield, drops and respawns, bots using gear) and takes screenshots; looks are judged by eye.
  - Pickup items have no collider of their own: they are taken by walking within `GEAR.pickupRadius`.
  - Nothing but the smoke script proves that `Bots.tsx` and `PaintSystem.tsx` share one `GearRuntime` (a React
    component test would need a renderer the project doesn't have).
  - The balance model samples 4, 5, 6, 8, 10, 20 and 35 m only; nothing checks the ranges in between, and the
    real game (aim, cover, movement) differs from the model.
- **Touch glue not covered (Step 3a):** nothing automatically proves `TouchControls.tsx` (DOM touch listeners,
  drawing the stick, reading safe areas, measuring the layer, the pressed highlight, the crouch label poll,
  `--touch-hud-top`), the touch / pointer-lock switch in `usePointerLock.ts` and the Auto switching and Esc pause in
  `App.tsx`, the smoothed look in `useMouseLook`, the CSS layouts of the screens and touch HUD, the quality tiers as
  rendered (`Game.tsx`, `QualityWatch`, the effect levels, the shadow map resize in `MapEnvironment`), the blaster's
  offset as drawn or the near-camera fade in `PaintSystem.tsx`; the touch smoke script exercises them.
  - The fake safe-area insets (`?insets=`) override the CSS variables, not Safari's env() values; the smoke's "iPad
    with a trackpad" is a Mac user agent with `maxTouchPoints` patched to 5, not a real iPadOS.
  - **Real iOS Safari and real touch hardware are not tested** (the cloud has neither). The touch smoke script uses
    Chromium's iPhone emulation: Chromium's touch events, `(pointer: coarse)`, an iOS user agent and an emulated
    viewport, not WebKit. Untested on real devices: Safari's own gesture handling (pinch, double-tap, edge swipes,
    the toolbars resizing the page), safe-area values on a real notch, audio unlocking (and the silent switch),
    `visibilitychange` when switching apps, real multi-finger timing, how the controls feel, and real phone frame
    rates (SwiftShader numbers say nothing about an iPhone GPU).
  - The smoke script checks the journey, not that the controls are comfortable or the layout pretty; screenshots
    are judged by eye.
- **Rendering not covered:** nothing proves the game renders, that maps look right or are fun to play, that the
  physics world runs, or that pointer lock works in a real browser.
  - Nor that any shader compiles and looks right: cover, sway, flames, holograms, grass, light shafts, screens,
    sky body, weather, painterly, splats, blaster.
- **How these are checked:** by hand in a browser each phase.
  - `?testhooks` exposes `window.__player`, `window.__paint`, `window.__match` and `window.__gear` on the dev server, so a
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
    It checks the journey runs, not that it looks right or is fun. Step 2.6 added `__gear` and the gear checks
    (and the `?lineup=gear` screenshot with `--shots`). Step 2.5 added `--character <id>` (picked on the
    start screen) and `--scale 2` (sharper screenshots), and checks bot looks and animation, pause freezing
    animation, third person, a hit reaction, a ragdoll tumble / get-up / cleanup and the skill (screenshots of each
    with `--shots`). Last run (Step 2.6 fixes): village 4v4 Buddy as Whiskers at --scale 2, all checks passed
    (about 70 minutes in SwiftShader; run nothing else meanwhile, or Chromium can run out of memory). It checks that
    bots walk over and take gear themselves, counted by `GearRuntime` (that check found bots and the paint system
    using two different gear runtimes on the dev server, now fixed).
  - Step 3a has a touch smoke script, run by hand and not in CI: `scripts/smoke/touch.mjs`. With `npm run dev`
    running, `NODE_PATH=$(npm root -g) node scripts/smoke/touch.mjs --shots <folder>` (options `--map`, `--size`,
    `--level`, `--scale`, `--quality`, `--only <case>,...` with cases portrait, landscape, tablet-portrait,
    tablet-landscape, notched-landscape, desktop). As an emulated iPhone 13 it starts in portrait, then again in
    landscape; then a short journey as an iPad Mini both ways and as a notched landscape phone (fake insets), then the
    desktop checks (a 1280x560 window, a touch laptop switching, an iPad with a trackpad, the Touch controls option).
    It checks touch mode and touch help, every start-screen control scrolled into view clear of the Play footer,
    tapping through the start screen, every button on screen /
    clear of the safe area / of each other / of the HUD, stick move and run, look, Fire held while moving and
    looking (three touches), touchcancel, a drag from a button not looking, Jump, Skill, Crouch toggle, View,
    the Crouch label resetting on blur, Fire staying lit while held, Refill, Extra, Switch, Swap (shown only on an
    item, with the swap prompt), a quality step keeping the environment map and resizing the shadow map, Pause /
    Resume, Esc pausing in touch mode, rotating (layout again, canvas follows),
    painted out, the results screen, a clean console; it prints the `?stats` line. Do not run it alongside
    `npm run check` or the Team Splat script (memory). Last run (Step 3a fixes): village 2v2 Rookie as Pip at
    --scale 3, all checks passed for portrait and landscape (about 25 minutes each in SwiftShader), and in earlier
    runs of the same round of fixes for tablet portrait / landscape, notched landscape and desktop (the last CSS
    change after those only moved landscape-phone HUD rows). The emulated phone sits against a painted wall after
    the stick run, so frames there take 2–4 s (full-screen splat overdraw in SwiftShader); polls allow for that.
  - After the Step 3a fixes the Team Splat script was run on village 4v4 Buddy as Whiskers, --seconds 40, --scale 1,
    three times: one failed "pause freezes bot animation", one failed "E uses pounce" (and the badge check after
    it), the third passed every check; each failing check passed in the other runs. Those checks, and "dropped
    gear goes back to a pickup spot", can be flaky at SwiftShader frame rates.
  - Decision: accepted for now; a browser smoke test that runs automatically in CI is still to come.

## Manual steps ledger

| Step | Where | How to verify |
| --- | --- | --- |
| Allow the cloud environment to reach CC0 asset hosts: `api.polyhaven.com`, `dl.polyhaven.org` and `raw.githubusercontent.com` (the character rig's pinned GitHub mirror) (only needed when fetching new assets; committed assets need nothing). `polyhaven.com`, `ambientcg.com` and `kenney.nl` were also allowed for browsing but no script uses them | claude.ai project settings → Cloud environment → Network access → Allowed domains | `curl -sI https://api.polyhaven.com/assets` returns 200 from a cloud session |
