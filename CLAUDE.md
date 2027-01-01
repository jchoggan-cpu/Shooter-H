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
- `npm run host` – Step 3b, play together on home Wi-Fi: builds into dist/ when the code changed (`--rebuild`,
  `--no-build`), serves it on 0.0.0.0:4173 (`--port`) with the WebSocket relay at `/net` and `/net-info`, and prints
  the LAN address and a QR code (`scripts/host/`; `docs/GETTING_STARTED.md` section 7). Step 3c: it also serves the
  same files and the same relay room over HTTPS / WSS on 0.0.0.0:4443 (`--https-port`, `--no-https`) with a
  self-signed certificate made with node-forge on first run and kept in `~/.splat-squad/https/` (`--cert-dir`; made
  again when missing, damaged, expiring, lasting over 825 days, its key doesn't match, or not naming a current
  home-network address), and prints that address and its QR code for the phones (tilt needs a secure page); the
  computer keeps using `http://localhost:4173/`. If the secure port is unusable it says so and carries on over http.
  `npm run dev` attaches the same relay to the dev server (one-device play never opens a socket). `npm run host -- --testhooks` (the
  multiplayer smoke only) builds a copy with the `?testhooks` hooks into dist-testhooks/ and serves that; the hooks
  exist only where the build-time define `__SPLAT_TESTHOOKS__` is true (dev server, that build), never in dist/.
- `npm run online` – online play on this computer: builds, then runs the Cloudflare worker locally on
  http://localhost:8787 (`docs/ONLINE.md`: setup, costs, how it works). Merging to `main` puts the game live.
- `npm run check` – asset checksums/registry + typecheck + unit tests + production build + the online worker built without
  deploying (`check:online`) + a scan of dist/ proving it
  has no test hooks (`npm run check:nohooks`, `scripts/host/testHookScan.mjs`; `npm run host` runs the same scan
  before serving dist/). CI runs exactly this.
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

- Plain colours read as flat plastic: give big surfaces `wear` (`WearDef` in `mapTypes.ts`, drawn in `materials.ts`:
  patches, wall streaks, fine grain, damp or dull spots; no textures or extra solids) and, to keep a bright colour
  but show real relief, `texture.reliefOnly`. Starlight Mall is deliberately dark and run-down (its `faded()` greys
  every plain prop colour; some lights are out), Rainbow Park sunny with long shadows. Players must stay easy to spot.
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
- Game modes: a round is played in one match mode (`MatchMode` in `gameStore.ts`: `'splat'` Team Splat, the
  default, `'flag'` Capture the Flag, `'ffa'` Free-for-All or `'hide'` Hide-and-Seek; every mode works on every map), picked on the start screen's mode cards and remembered on the device
  (`splat-squad:matchMode`, `?matchMode=` for one visit); `startMatch` copies it into `roundMode` (a home Wi-Fi
  round passes the host's mode instead, `startMatch(mode)`), which the HUD (it names the mode under the clock),
  get-ready, pause and results screens read, and `MatchRuntime` takes it as `opts.mode` (its score to win, round
  length, whether paint-outs score and whether points go to each place come from `modeRules`; one-device rounds are
  built from `roundMode` too). A new mode adds an id there and its own pure rules
  file, like `match/flagState.ts`. In home Wi-Fi play the host picks the mode in its lobby (`LobbyOptionsMsg.mode`,
  remembered like its other options), the round start carries it (`StartMsg.mode` → `net.setup.mode` → `Game.tsx`)
  and the results carry it back (`OverMsg.mode`, with each place's flag numbers). Capture the Flag numbers are `CTF` in constants; its rules are pure and tested
  (`flagState.ts`: grab / capture / return / drop / auto-return / win; a carrier whose feet jump more than
  `CTF.jumpDrop` in one step drops the flag where they were, and whoever dropped it can't grab it back until out of
  reach; every change goes through its `emit`; captures count straight into the match's `scores` object, so the score
  lives once; `flagEventToMatch` is the runtime's feed / win glue, pure), bots' flag goals are
  `bots/botFlag.ts` (tested), flag spots are map data (`map.flags`, optional: without it each spot is derived from
  the team spawns by `world/flagPlacement.ts`, a few metres in from them and at least `CTF.fromSpawn` from every
  spawn; given spots are checked by `validateMap`, and maps.test.ts checks the spots in use and the derived ones on
  every map; a dropped flag lands on the nav grid, keeping the carrier's spot only when the map's ground there is
  that floor). Flags are drawn procedurally (`match/flagModels.ts`,
  `FlagWorld.tsx`): a carried flag hangs on the carrier's drawn body (`Participant.body`, set by the Player, Bots and
  Puppets). MatchRuntime exposes the flag state (`flags`), events (`flagListener`) and `leftPlace` / `dropCarried`
  as the seams for home Wi-Fi: only the host steps the flag rules (from guests' checked poses); both flags ride in
  every snapshot (`FlagWire`, 9 bytes each, put into a guest's mirror by `applyFlags` in `net/snapshot.ts`), flag
  moments go as ordered `flag` events (sounds, `playFlag`) and flag feed lines in the score event (`flagFeedCode`).
  Step 3c's auto-splat picks targets the same way in every mode (`fillAutoCandidates` in `input/autoSplat.ts`: a
  rival, in play, not shielded, not away; a flag carrier is a target like anyone else, team-mates never).
- Free-for-All (`'ffa'`): everyone on their own side. Every "is this someone else's?" question (paint hits and
  pass-through, splat rules, stomp, auto-splat, bot sight and targets, mines, shields, splashes, friendly name tags)
  goes through one helper in `match/teams.ts`: `sideOf(mode, entry)` (the team in team modes, `p<index>` in
  Free-for-All), `rivalSides(a, b)` and `rivals(mode, a, b)` (string-free, the same answer, tested);
  `MatchRuntime.rivals(i, j)` compares its precomputed `.sides`, `.paintColor(i)` its colours, and `GearRuntime` takes
  sides (`Side`), not teams. Paint colours come from `paintColorOf(mode, entry)`: the team colour, or
  `FFA.colors[index]` (8 saturated colours, Pink and Teal first, far apart in hue or lightness, none pale or greyish
  (the bots' shells are off-white), each readable on the dark HUD; tested), used for splats, the body tint, name
  tags, mines, shields, the feed, the HUD, the paint tank (the store's `myPaint`, the team colour in team modes) and
  the results; `FFA.colorNames` / `ffaColorName` show beside each person in the home Wi-Fi lobby. Numbers are `FFA`
  in constants (10 to win, 300 s, 4 / 6 / 8 players, `ffaSize` in the store, not remembered between visits).
  `modeRules(mode)` carries `paintOutsScore` and `perPlace`, which `MatchRuntime` copies into its match rules.
  Scoring per place is in `matchState.ts` (`points[]`, a tie when the top is shared, `ffaRanking`, `ffaAwards`: Most
  Paint-Outs, Most Paint Spread, Best Dodger); the HUD / results words are pure in `match/ffaText.ts` (`placeLine`
  "2nd · 4 pts", `boardPills`, `topAndMe`, `winnerLine` with "Nobody scored – it's a tie!", `podiumSplit`: up to three
  places that scored, `textOn`). The HUD board orders places by points then index on every device (a guest has no
  tie-break numbers); the results keep the host's ranking (ties by times painted out, then splats landed). Spots are
  `map.ffaSpawns` when given, else derived by farthest-point sampling on the nav grid (`world/ffaSpawns.ts`,
  `derivedFfaSpawns`, cached per map; a map with no spots at all would fall back to `map.spawnPoints`);
  `ffaSpawnProblems` is run by `validateMap` for given spots and by `maps.test.ts` for the spots in use and the
  derived ones on every map. Its rules: at least `FFA.minSpawns` (8); each `FFA.spawnApart` (8 m, flat) from every
  other; no team; at least 1.5 m inside the playable area; standing on a walkable surface on a reachable nav node
  (within 0.5 m up or down); a 0.6 m half-width, 2 m tall box clear of solids; `FFA.fromPickup` (3 m) from pickups and
  `FFA.fromFlag` (4 m) from flag pads on the same floor (within `FFA.sameFloor`, 2 m, up or down: spots a floor
  above or below are fine); off every bounce pad and its `BOUNCE_PADS.clearance` rim; not on or under an elevator
  shaft (0.5 m margin); and at least half of them `FFA.fromBase` (10 m) from every team spawn. Place 0 starts on a
  seeded spot (`ffaStartSeed`: an FNV-1a hash of the roster names and the round number, so every device agrees;
  `StartMsg.round` → `net.setup.round` → `opts.round`), the others as far as possible from the spots already given.
  A respawn, and a rescue or a fall out of the map (`MatchRuntime.rescueSpawn`), takes the spot farthest from everyone
  in play (`pickSpawn`); team modes rescue at the start spawn as before. Bots use `buildFfaGoals` (`bots/botGoals.ts`:
  roam points spread over the map away from the spawn spots, retreat away from the rival, never a guard spot, even
  after a refill; waiting at a point they watch where they last saw a rival for `BRAIN.ffaWatchMemory` s, else the
  middle). In every mode a bot's sight rays go to the rivals in view with the oldest answer first
  (`bots/sightTurns.ts`, tested), so nobody is hunted more for a low place index. Home Wi-Fi: the host picks the mode
  and `LobbyOptionsMsg.ffaSize` in its lobby (one list of everyone in their colour, numbered over the people who play
  and are connected, as `startRound` places them; no team columns); every person gets a place, joining order, host
  first, and paint-bots fill to `ffaSize` (at most 8); the score event carries every place's points (`pts`, put into
  the guest's store by `applyPoints`), a rejoin is sent the scores at hand-back, and `OverMsg.ranking` carries the
  results. Every pause card (one device, and the home Wi-Fi ones) shows the same `PauseScore` (StartScreen.tsx).
  `NET.version` is 6 (with `RELAY_VERSION`).
- **Round settings** (`match/roundSettings.ts`, pure, tested; choices in `ROUND_OPTIONS`, constants): per mode the length
  (`time`, s) and the score to win (`score`), 0 = no limit / no target, never both 0 (switching one off switches the other back
  on); Hide-and-Seek has `hide` (time to hide), `time` (to seek, always on) and `seekers`. Defaults are the old numbers. Picked
  with `RoundChoices` (start screen and host lobby), remembered per mode (`splat-squad:roundSettings`), sent in
  `LobbyOptionsMsg.settings` and `StartMsg.settings`; every receiver runs `cleanSettings`. The round's own copy is the
  store's `roundSettings` (HUD, get-ready, results read it, never the constants); `modeRules(mode, settings)` turns 0 into
  Infinity. No time limit is `timeLeft` Infinity (65535 on the wire, `∞` on the clock).
- **Hide-and-Seek** (`'hide'`; rules `match/hideState.ts`, numbers `HIDE`): hiding phase (seekers held, `MatchRuntime.held`,
  screens covered by `SeekerCover`, also behind the pause card), then seeking. The role IS the roster `team` (Pink seeks, Teal
  hides); `rolesChanged` moves a found hider over, so sides, colours, gear and paint follow; `mayFire`, `hidden`, `showsTag`,
  `showsBody` answer the rest. One splat finds. Found players carry on from the nearest nav node after `HIDE.foundTime`.
  The match clock is the phase's clock. Snapshots carry phase (spare bits of the running byte) and seekers (one byte).
  Noises come from `stepNoises` (`firstNoise`, `noiseGap`) on every device by itself: no messages; more and more often as the
  time runs down (every 22 s to every 10 s), and in the last third they show the seekers a ring (`HidePings`).
  Down in a map's tunnels (`underground.below`) a hider is heard and ringed every `HIDE.belowEvery` s through the ground, is
  told to come up, and after `HIDE.belowTime` s in one go is given away (`giveAway`: found by nobody). Seekers: 8 shots, 3 s refill (also in the
  host's `ShotGate`). No gear in this mode, no auto-splat (it would give hiders away), no hider names.
  Away hiders have no shield (else leaving would be a safe spot); a paint-bot taking over stays hidden there.
- Whose turn it is (`match/hideTurns.ts`): fewest turns first, nobody two rounds running while someone else can; the
  paint-bots count as one more in the queue. Kept in the host's lobby by device token; on one device while the page is open.
- Bots (`bots/hideSpots.ts`, `bots/hideBots.ts`): spots scored from the nav grid only, a few hundred nodes a step, cached.
  Seeker bots share a board of checked places, follow noises roughly, and notice people only after a moment in clear sight.
- `CharacterRig.repaint` swaps in the same look built in another paint colour.
- Sounds: `match/hideSounds.ts` (who, and where: a `Spot`) and `audio/hideSoundDefs.ts` (recipes): `hide.noise.<speaker>`, two takes for
  each character and the paint-bots; keep the wide reach (`near` / `far`): it has to carry half a map with clear left and right. `hide.found` is
  also played on a guest when only the snapshot tells it (given away by the tunnels). `audio/playgroundSounds.ts`: bell, creak, rope, spring,
  ratchet (`SWINGER_SOUNDS` by swinger kind, at most one per thing every `SOUND.swingerGap` s) and the trapdoor; `Soundscape.tsx` listens to
  `swingerEvents` (its own file now) and `pitDoors.onOpen` (lids opened by anybody). No network traffic. All sounds: 129, 321 takes, about 146 s
  (the test's limit is 150 s).
- A round on a map with detailed props starts its hiding countdown only when they stand (`matchRunning` / `localLoaded`, sceneGate.ts).
- Seekers: at most half the players (`seekersFor`); `playedSettings` is what a round really plays (lobby message, round start):
  online "No limit" becomes 30 min, and the online lobby offers 30 min instead.
- The host holds covered guest seekers itself (`guestMoves`), and `reseatSeekers` gives them a new spawn epoch where they waited
  when the seeking starts. The only seeker being away hands the place to a paint-bot after `HIDE.loneSeekerAway` s (8).
- "End round" (`EndRoundButton`, two taps; host and one-device pause cards, never a guest's) → `roundControl.end` →
  `MatchRuntime.endNow`, `endReason: 'host'`. Every pause card shows the round's length and target (`PauseScore`).
- Hiders are drawn with empty hands (`holdGear('none')`).
- Seeker bots wade into ball pits (`pitLooks`) and glance into one they pass (`pitBeside`).
- What a character is made of is a per-vertex attribute, `surf` (kind, fur layer, fur length, drawn size), next to its
  colour; `characters/surfaces.ts` draws every kind (fur, tabby, metal, bare, cloth, knit, rubber, leather, feather,
  slime, skin, denim, plastic) in one shader patch from one 256 px tile made in code, so a character with its costume
  stays one mesh. In `lookSpecs.ts` use `s.as('leather')` before the shapes it applies to (`as('fur', 0.03)`: hair 3 cm
  long) and `surfaces` / `frontSurfaces` / `fur` / `furOf` for body regions. Patterns are laid out in the rest pose.
- Fur is hair layers merged into the same mesh (`furLayers` in `looks.ts`; none inside painted faces), so no extra draw
  calls; how many per graphics tier, and how near the camera must be, is `CHARACTER_DETAIL` in constants (low: none).
- `Shapes` gives small shapes few triangles by itself; triangle budgets are in `surfaces.test.ts`.
- `CharacterRig` turns bones on top of the clips' pose. three's mixer writes a bone only when the clips' value changed,
  so the rig puts the clips' own pose back before every mixer update (`restoreClipPose`). Any new layer that turns a
  bone must have that bone in `POSED_BONES`, or it spins whenever the pose holds still.
- The lower body eases round to the aim (`stepBodyYaw`); the chest is never drawn over `ANIM.maxChestTurn` off it. A new
  rig, a respawn or a jump over `ANIM.snapJump` faces the aim at once.
- Worn things lie on the body: `c.skin` / `ring` / `overShoulder` find its surface, `c.worn` gives a strap the skin weights under
  it (`limb`: one leg or arm only; `rigid`: buckles). `costume.test.ts` fails on anything hovering or a strap over 5 cm off.
- `buildLook` pads hips, knees and wrists inside (`pad`): the mannequin's separate shells gape there (seen in the live game too).
- Hair follows the tier as it is now and the distance (`RigInput.distance`, `furDistance`), body and springy parts alike, by draw
  range (`bodyView`: hair, solid, blaster in one index buffer). Shadows are always drawn without hair (`onBeforeShadow`).
- Blobs find the figure with `solidRay.ts` (no hair, no skinning of every vertex) instead of three's ray cast.
- In the surface shader the `discard` between hairs comes after the last derivative; keep it there.
- `CharacterRig.look` is the look as drawn: `repaint` (a found hider) swaps in the same look in another colour, hair and all (tested).
- **Mini-map** (`src/game/minimap/`, HUD `ui/MiniMap.tsx`, numbers `MINIMAP`): north up, the player's triangle fixed in the middle and
  turning. `bake.ts` (pure) turns a map's colliding solids, cut at a person's height, into flat shapes; `paint.ts` paints each level once
  into a bitmap; `MiniMapFeed.tsx` (in the 3D scene) slides it and draws the dots straight on the HUD's canvas. No
  React per frame, no second 3D picture, no network traffic (positions are in the snapshots already).
- Levels are map data: `map.levels` (`from`, `floor`, `label`, `secret`; checked by `levelProblems` in `validateMap`), `miniMapArea` when the
  play area is less than the square (Starlight Mall). Which level: what someone stands over (`levelHeight`), so jumps and trampolines change
  nothing; 0.8 m slack going down. Upstairs shows the floor below dimmed. Dots on another level: small, faded, with an arrow.
- The park's tunnels are `secret`: the ground's picture is the same with and without them (test), and nobody shows across the lawn either way.
- Who shows: `showsDot` (never in Hide-and-Seek; painted out, away: no; an opponent crouched in a ball pit: no). Team-mates out of reach
  wait at the rim, opponents don't. Capture the Flag: both home pads only.
- Choice `MiniMapOptions` (`on`, `mates`, `foes`; default on / on / off): host lobby and start screen, remembered (`splat-squad:miniMap`),
  `LobbyOptionsMsg.miniMap` and `StartMsg.miniMap`, cleaned by `cleanMiniMap`; the round's own copy is the store's `roundMiniMap`. A host
  that only watches has no map. `NET.version` and `RELAY_VERSION` are 6.
- Place: always the top right corner; `html.mini-map` moves the rest of the HUD. Touch: `withMiniMap` (touchLayout.ts, tested on 12
  screens x 3 controls) gives its size and moves the Swap button beside Jump on phones held sideways, where the map needs its place; the
  tank sits left of it there. Upright phones: gear card and flag chips on the left, without the blaster's name. The level's name has its
  own strip under the map. No map while a seeker's eyes are covered (`miniMapShown`).
- Team modes: team-mates are dots, opponents diamonds (more than colour). Marks never shrink under `minMark` (own-level dots about 9 px
  wide). Who shows is worked out 20 times a second; the picture is drawn every frame (20 a second at low quality).
- Test hook `__match.miniMap()`; smoke: `multiplayer.mjs --only map`; `--only hide` checks that nobody shows.
- Escalators (`map.detail.escalators`) carry people: rules in `world/escalatorRide.ts` (pure), handed to the character controller
  by `world/escalatorMove.ts` (Player, Bots, tests) BEFORE the person's own move, so walls, rails and people stop it. One speed,
  `ESCALATOR.speed` (1 m/s along the floor, 1.19 up the slope), drives drawing (`BELT_SPEED`) and carrying; the time is
  `MoverRuntime.advanced` (0 while the shared clock stands). `vel` never includes the carry: no leg movement, bob or footsteps while
  standing (`Soundscape` takes off only what really moved them: `carriedBy`). A jump keeps the speed; past the last step riders roll on about 0.4 m.
- Bots: `NavGrid.belt` (paths against the steps cost `againstCost`), a bot holding its place walks against the steps, no hiding spots
  there, aim leads riders. Bots held by a test hook and guests that are away are not carried.
- Mines, shields and Bloop's pad are refused on the steps ("Not on the escalator!", `world/noGear.ts`; `GearRuntime.noPlace` now returns
  the reason or null). Dropped gear and flags, tumbling bodies: left as they are, they don't ride.
- Someone standing at the end stops nobody: after `ESCALATOR.patience` (0.8 s) held up, a rider goes through people and rolls on until clear
  (`ride.through`, `Crowd`); two people overlapping near the steps can walk apart. Riders held up stay grounded. Pushing into a rail counts only along it.
- The carousel doesn't carry anyone.
- `SoundEngine.watch` (every `SOUND.watchEvery` s, page showing) + `audio/soundHealth.ts`: audio clock standing still 1.2 s and 5 looks, 8 looks running
  in the middle of an audible sound that hear nothing, or a number that isn't one -> `wrong`; it clears itself when clock or sound are back (not for a bad number), and the tap looks once more; else a new context at the next tap (at most 6; from the second with
  `latencyHint: 'playback'`; the rendered sounds are kept). Paused by the browser: resumed by itself, on return to the page, on a device change,
  and at every tap; 4 tap events over 3 s without starting -> a new one. No context before a real gesture (`userActivation`).
- Six basic sounds are made on the main thread if the worker hasn't brought them 2 s after the first tap. `play` never throws.
- **Test sound** beside Sound (start, pause, network pause cards): a beep straight to the speaker, then three shots through the bus, one line and a
  code (it plays a second time, up to 5 s, before calling anything stuck; follows Low). "Sound is Off: tap to turn it on" beside Play and on the network get-ready card.
- Map looks are data too: `theme.cover` / `particles` / `skyBody` / `fog.density`, `map.scatter`, `map.grass`,
  `map.effects` (fire, hologram, lightShaft, screen); all documented in `mapTypes.ts` and checked by
  `validateMap`, including budgets (fire lights count toward the 8 point lights). Check performance with `?stats`.
- Bounce pads are map data too (`map.bouncePads`: position on a walkable surface, radius, `launch` = peak height in
  metres; `BOUNCE_PADS` in constants). The rules are pure in `src/game/world/bouncePadRules.ts` (which pad is under the
  feet, `padBounce` with the world's full gravity even while Super Jump hovers, `bouncePadProblems` run by
  `validateMap`: flat ground round the whole rim, nothing solid in or over it up to launch plus the tallest body, clear
  of spawns, pickups, flags, targets, elevators and other pads); `Player.tsx` bounces only the local player (guests
  move themselves, so they bounce too; a bounce counts in the test hooks' `takeoffs`), crouching stays down, bots walk
  over pads, and `BouncePads.tsx` draws them (instanced, rims in the team colour of their half, registered as paint
  surfaces; mounted in `Game.tsx` outside the decorations' Suspense; no collider: they lie on the map's own ground).
  Rainbow Park (`maps/park.ts`) is the first map with them. `map.ffaSpawns` (no team) are hand-placed Free-for-All
  spots on Rainbow Park and Starlight Mall, checked by `validateMap` (`ffaSpawnProblems`); the other maps use derived
  spots. Rainbow Park's south team spawns sit at z 35.2-35.5 so they are `CTF.fromSpawn` from the derived flag spot;
  flag spot checks skip spawns more than `CTF.otherFloor` above or below (Starlight Mall's flags are a floor up). `mirrorZ` (mapBuilders.ts) builds a map's second half,
  with an optional material rename (park turns `pink…` materials into `teal…`).
- Moving platforms are map data too: `map.movers` (`MoverDef` in `mapTypes.ts`; for now glass elevators). The
  timetable, the shaft volume, how a rider is carried and the checks are pure (`movers.ts`: `moverState`,
  `platformCarry`, `moverExit`, `moverGates`, `overMover`, `moverProblems`, run by `validateMap`, which also refuses
  decor inside a shaft); its numbers are `MOVERS` in constants. `moverRuntime.ts` works out each cabin's height at the
  start of every physics step and moves its kinematic body from last step's height to this one (a real velocity, so
  ragdolls ride), shuts each landing gate (a thin collider across every open side at every stop, drawn as glass) while
  the cabin is away from that floor, and `MoverCabins.tsx` makes the bodies and gates and draws them with the player's
  camera blend. `Player.tsx` adds the carry to the step's move (so the camera blends it like walking); while the cabin
  travels the carry keeps the rider's centre `radius + CHARACTER.offset` inside every open side. The cabin floor's top
  slab is in `MOVER_FLOOR_GROUPS`, which the player's controller skips (`PLAYER_MOVE_GROUPS`), and a bot's only while
  it is carried: Rapier's controller sticks fast walking across a collider on a kinematic body moved every step (and
  the slab's collider is still at the step's start height while controllers run), so the carry holds them up there;
  the column below stays solid. The runtime keeps its own time, one step per prepare; with a match
  clock (`match.match.elapsed`, frozen while paused, the host's on a guest) it is pulled towards it, snaps when far
  off, and stands still when the clock does (at once on the host, after `MOVERS.clockHold` on a guest, whose clock
  changes once a frame). The bots' nav grid treats each shaft as solid: bots never plan rides; a bot pushed in is
  carried and walked out at the next landing (`botCarry`). Mines, pop-up shields and Bloop's pad are refused over a
  cabin (`GearRuntime.noPlace`, `Player.tsx`) with a short toast ("Not over the elevator!"); paint on a cabin or a
  shut gate bursts into droplets without a splat.

- Step 3a input: every input source (keyboard / mouse hooks, `TouchControls.tsx`, test hooks; later the network)
  writes the one control-state shape in `src/input/inputState.ts` (`localControls`); game code reads that, never
  DOM events. Press counts are counters, held things booleans released together by `releaseHeld`. Touch mode
  (Settings' Touch controls Auto / On / Off, remembered; Auto = `(pointer: coarse)` or an iPad, switching
  live on the first touch or a mouse click; `?touch` / `?touch=0` for one visit) has no pointer lock: the store's `pointerLocked` means "the game has
  the controls" and `releaseCapture()` gives them back. Touch tuning and button sizes are `TOUCH` in constants;
  button spots come from `touchLayout.ts` (tested on phone and tablet screens in both orientations).
- Quality tiers are `QUALITY` in constants (`high` desktop, `medium` phone default with adaptive step-down, `low`);
  `?quality=high|medium|low` overrides. Every tier keeps the same colour look (AgX, saturation, vignette, SMAA); a
  step changes only what differs (pixel ratio, shadow map size, decor / weather counts, the costly effects), never
  remounting the environment. `?lowfx` keeps its old meaning (`QUALITY.lowfx`: no effect chain, 2048 shadows).
  New heavy features should read the tier settings, not `?lowfx`.

- Step 3b home Wi-Fi play: the host's browser tab is the referee (its match, bots, gear and paint decide); guests
  move themselves (poses checked by `PoseGuard`), fire paint for show and send fire events with a seed the host
  replays after checking it (`src/net/hostRules.ts`: rate, tank, reach, pause boundary, lag-compensated hits); the
  host sends snapshots, every projectile and ordered events (skill effects too). Identity is a per-device reconnect
  token, never the relay id or the name. Message layouts live once in
  `src/net/protocol.ts` (quantised binary for per-step traffic, JSON for rare messages); every rate, delay and
  timeout is `NET` in constants (keep `RELAY_VERSION` in `scripts/host/relay.mjs` equal to `NET.version`). Per-step
  network state goes through `net` (`src/net/link.ts`), never the store; screens read `useNetUi` and the store's
  `net`. Releases of the controls the game makes itself use `releaseCapture({ quiet: true })` so they don't pause
  everyone. The relay passes frames only; it never runs game code.

- Online play (`docs/ONLINE.md`): the same game and session code over the internet. `online/worker.ts` (Cloudflare) serves
  dist/ and runs one Durable Object per room code; `online/onlineRoom.mjs` wraps the home relay room with a host that may
  come back (secret key, 90 s), limits and silence checks (tested in `src/net/onlineRoom.test.ts`). The page learns from
  `/net-info` which kind it is (`useNetUi` `online` / `known`): never assume Wi-Fi addresses or "this computer" in texts.
  Online numbers are `NET.online` and `ONLINE_LIMITS`; `net.interpDelay` / `hostDelay` / `poseRate` / `rewindCap` hold the
  ones in use. The free plan counts messages: think before sending more. Whatever a guest must know has to survive a host's
  dead connection: `hostResumed` in `session.ts` tells it all again (START, countdown, pause, results).
- Step 3c easier phone controls: the touch **Controls** choice (`src/input/controlsMode.ts`; start and pause screens,
  remembered; `?controls=tilt|thumbs|classic` for one visit): Tilt (default; tilt moves, every non-button touch looks,
  auto-splat, the smaller see-through reduced button set: Fire, Jump, Skill, Extra, Switch, View, Re-centre, Pause,
  Swap on an item, no Crouch / Refill; the thumb stick too until tilt readings come), Thumbs (Step 3a stick,
  smaller Fire, auto-splat), Classic (exactly Step 3a, no auto-splat). Tilt maths is pure (`tiltMath.ts`: orientation → gravity
  vector in screen axes, calibrated reference frame, dead zone / full tilt / run, low-pass, cross-talk, re-centre on
  rotation; numbers in `TILT`), the permission / secure-context / no-data state machine is `tiltStatus.ts`, the glue
  `tiltInput.ts` (iOS `requestPermission()` only from a tap: `lock()` and Join call `askTiltPermission()`). Tilt writes
  `localControls.move.stick` only while its status is 'on', so movement code is unchanged; when tilt can't work the
  controls fall back to Thumbs with a note (a "Don't Allow" falls back for that visit and keeps the saved choice;
  iOS asks again only after Safari is closed completely). Auto-splat (every match round, not Practice; `autoSplat.ts`, `AUTO_SPLAT`) is decided in `PaintSystem.tsx` each physics
  step and written to `localControls.fire.autoHeld` (read with `triggerDown`), so tank, fire rate, spin-up, the Long Drip charge and a
  guest's host checks are unchanged; touch only, never bots or the mouse. The relay URL scheme follows the page
  (`relayUrl`: wss from https).
- Procedural shapes are map data: `map.kit` (`KitPieceDef`: `kind` such as `crown:1` or `net:1.4:7.4`, a map material, tint)
  built in `world/kitShapes.ts` / `shapeBuilder.ts` (geometry with vertex colours, cached), drawn by `KitPieces.tsx`:
  shapes used 8 times or more are instanced, the rest baked into one mesh per material; paint is tested against each
  piece's own shape. A kit piece never has a collider: add an `invisible: true` solid. Pieces below `map.underground.below`
  are drawn only for a camera lower than 0.6 m.
- Climbing (`map.climbs`, `world/climb.ts`, `CLIMB`): pushing at a net or ladder climbs, pulling back goes down, letting go
  holds on, Jump lets go; no button, so stick, tilt and keys all work. A net is grabbed by a push within about 35 degrees of straight at it, kept up 0.08 s; Jump is ignored for 0.3 s after. Local player only (guests move themselves; far under
  the pose limit); bots don't climb. A flag carrier climbs at `carrierScale`.
- Ball pits (`map.ballPits`, `world/ballPit.ts`, `BALL_PIT`): walk speed x0.62, jump height x0.5, for the player and bots.
  Crouched with the feet 1 m or more under the balls and the viewer over 4 m away, bots and auto-splat don't see you
  (paint still hits), unless you fired in the last 2 s (`MatchRuntime.sinceShot`; a guest learns of others' shots from the host's paint). The balls are drawn only (no colliders), pushed on each device.
- Trapdoors: open after 0.45 s crouched or 1.1 s standing still on them (Tilt / Thumbs have no Crouch), only for that
  player (an open lid draws them to its middle, so every opening ends in a drop): the lid collider (`BallPits.tsx`, handle in `ballPitRuntime.ts`) is skipped by that player's controller while
  open, and always from below. Everyone else's bodies and all paint find it shut. The hint is the golden ball.
- Tunnels are real geometry: the lawn is slabs round holes (`tunnels.ts` `slabsAround`), a deep floor at -4.2 m, walls from
  `tunnelWalls`. Nobody is teleported. `map.underground.below` keeps the bots' nav grid out; a bot down there for
  `UNDERGROUND.botRescue` s is put on the nearest path. Materials with `lamps: true` are lit by `underground.lamps` in their
  own shader (no point lights); the sky light dims for a camera below ground (`MapPlay.tsx`).
- A flag may be carried through the tunnels; painted out down there it lands by the nearest way out, from a nest on
  the deck below, from a ball pit beside it (`flagDropSpot`). Bots never go to the tunnels or nests, so a carrier who stays there 15 s
  drops it (`match/flagHideout.ts`, run by the referee; `map.flagLimits` names the nests; 3 s outside starts over). Each device works out its
  own player's warning toast 5 s before: no network traffic.
- Playground things (`map.swingers`, `world/swingers.ts`, `SWINGERS`) are looks only, on each device, no network traffic:
  pushed by paint (`paintSweep.ts`, fed by PaintSystem's hit test; never changes a hit) and by people. They stop no paint and
  push nobody; phases differ between devices by design.
- Rainbow Park: `?testhooks` adds `window.__park.swingers()`.
- Sounds live in `src/game/audio/`, all procedural (no files). `dsp.ts` is pure sample maths (`Mix`: noise, tones, struck
  resonances, drops, bubbles, a formant voice, saturation, early echoes); recipes are tables in `weaponSounds.ts`,
  `splatSounds.ts`, `voiceSounds.ts`, `skillSounds.ts`, `stepSounds.ts`, `eventSounds.ts`, joined in `catalog.ts`
  (129 sounds, 321 takes, 146 s, about 19 MB of samples, about 1 s of work in Node). `renderTake` levels every take to the
  same perceived loudness, so `gain` in the tables is the whole mix. `engine.ts` has them made in a Web Worker (`renderWorker.ts`) after the
  first tap, common ones first (`RENDER_ORDER`), or a take at a time between frames where a worker can't start; nothing is
  made while the sound is Off. It plays them (distance, low-pass, pan, voice limit with priorities, never the same take twice running) through
  a low shelf, compressor, limiter and a soft ceiling (0.98). Loops (`sustain`) stop when the page hides, the scene unmounts or
  the sound goes Off. Numbers: `SOUND` in constants.
- Game code calls `gameSounds.ts` with where it happened (`null`: the player's own). `paint/paintAudio.ts` only re-exports it.
- `Soundscape.tsx` (mounted in PaintSystem) works out feet, landings, others' bounces, blaster switches and skills on every
  device from state it already has (on guests: snapshots). No new regular network traffic.
- What is underfoot or hit by paint: `surfaceKinds.ts` (theme cover, then the material's NAME, then its texture) and
  `ground.ts`, from map data, no ray casts. A new material only needs a telling name (sand, rubber, carpet, tile, water...).
  Ball pits sound like balls; any other place that isn't a solid: `addGroundZone`, which returns the undo.
- Sound: Off / Low / Full on the start and pause screens (`SoundChoice`, `splat-squad:sound`).
- Water Balloons: splash 2.6 → 3.7 m (+42 %). 3 a pickup would then break the balance test (3.53, limit 2.5). There are two
  fair options with the same worth (2.355): **2 a pickup** (built; the owner's choice, 2026-12-29) or **3 with a 6 s cooldown** instead of 0.8 s.
  `splashLook` (gear/splash.ts) scales the drawn splats with the radius. docs/ARCHITECTURE.md lines updated.
- Others' bounces are heard from their network-blended vertical speed (`bounceWatch.ts`, tested through the real
  `InterpBuffer` at 20 and 30 poses/s, 5 to 120 fps). Pads that launch lower than about 2.3 m are too close to a jump to be heard
  from others (all current ones throw 5 m or more).
- New gear moment `minePlace` (was `throw`), sent to guests as the same one-off `fx` event. Host and guests must run the
  same build (hence the version).
- Test hook `__sound` (added to `testHookScan.mjs`). Smoke, by hand: `scripts/smoke/sound.mjs`. Render and measure:
  `SOUND_OUT=<folder> npx vitest run --config scripts/sound/vitest.config.ts`, then `scripts/sound/measure.py <folder>`. The demo as heard: `scripts/sound/demo.mjs`.
- Detailed props are map data too: `map.detail` (`MapDetailDef` in `mapTypes.ts`; Starlight Mall is the first user), drawn by
  `world/detail/MapDetail.tsx`, mounted in `Game.tsx` after `MoverCabins`. **Drawn only**: whatever blocks people is an
  ordinary solid under the prop, usually `invisible: true` (collider only; paint and bots' sight then meet the drawn prop).
  Move the solid and its prop together: `detail.test.ts` fails when a prop sticks more than 35 cm out of the colliders.
  - A prop is `{ kind, position, yaw, group, size?, color?, text?, variant?, style? }`, its front facing -z. Kinds are in
    `arcadeProps.ts`, `shopProps.ts`, `buildProps.ts` (signs, shop fronts, railings), built with the small modelling kit
    `geoKit.ts` (bevelled boxes, turned shapes, tubes, extrusions, sheets) and `blobs.ts` (animals, plush, mannequins:
    signed distance field -> surface nets). No downloads; colour, roughness, metalness, glow and picture tile are stored per
    vertex, so everything shares ONE material (`detailMaterial.ts`, with grime) and each `group` is one draw call.
  - Pictures (invented games, films, menus, marquees) are painted on one canvas sheet (`atlas.ts` layout, `atlasPaint.ts`);
    arcade screens are four-frame strips flipped in the shader (no uploads per frame).
  - Neon lettering is bent from pen strokes (`strokeFont.ts`): capitals plus the small letters listed there; every sign text
    must pass `canWrite` (tested). Shop names live in `SHOPS` in `mall.ts`, the two stores' in `STORE_NAMES`.
  - Versions by distance: `DETAIL.tiers[tier].steps` in constants, nearest first (level 2 high, 1 medium, 0 low, -1 a bare shell; medium: 1
    to 5.5 m, 0 to 17 m, -1 to 34 m; low: 0 to 11 m, -1 to 28 m); `closeUp` shortens the first step for kiosks and the carousel (not on
    high). `Kit.fine()` parts (shelf goods, small trims) exist only in the nearest version; `Kit.afar()` draws their stand-in picture (a painted
    row of the same goods, `row-<theme>` tiles) in all others; `Kit.part()` is left off shells, `Kit.by(shell, low, medium, high)` picks a
    number, and shells drop pieces too small to see by themselves. `detail.cull` (`seen.ts`) hides groups behind floors and shop fronts.
  - Built bit by bit (`detailBuild.ts`, a generator run a few ms per frame by `MapDetail.tsx`: `DETAIL.buildMs`), plainest version first,
    nearest groups first, so nothing freezes; until a model's finest version exists, paint and bots' sight pass through it (the first seconds after
    the map loads, normally behind the start screen). A tier step-down mid-round skips the finest version, no rebuild.
  - Everything mirrored by `halves()` in `mall.ts` turns with -yaw; kinds built along local +x (`FACES_X`: sofa, rampSkirt, slopeRail) with pi - yaw.
  - At both ends the escalator from floor 1 runs up and the one between floors 2 and 3 down, the same for both teams.
  - Mannequins wear neutral clothes on purpose: pink or teal ones looked like players.
  - Carousel (`carousel.ts`) and escalators (`escalator.ts`) run on `MoverRuntime.time` (the match clock; its own in practice; frozen on
    pause), so all devices agree with no network traffic. Escalators carry people (below); the ramp collider is
    unchanged. The carousel is a closed ride behind a fence: same round collider as before (plus a shallow cone for its roof).
  - Moving paint surfaces: `paintSurfaces.register(mesh, ids, motion)`; splats on them ride along (`paint/movingDecals.ts`).
- Paint and sight rays: big surfaces are cut into bunches of up to 64 triangles (`paint/rayParts.ts`, `splitForRays`; own triangle test, about 20x
  faster than before in Node) and a splat is cut only from the triangles near it (`nearTriangles`).
- `MaterialDef.tiles` (`TilesDef`): a polished tiled floor in world space on upward faces only (`materials.ts`).
- Builds target Safari 15 (`build.target` in `vite.config.ts`) so older iPhones and iPads can parse the code (three.js's
  class static blocks need Safari 16.4); the game needs iOS 15.4 or newer at run time (`Object.hasOwn`). `index.html`
  has a plain-JavaScript boot card ("Loading Splat Squad…") that shows start-up errors and the browser on screen
  instead of a white page, and `ShowErrors` in `src/main.tsx` sends any screen-drawing error to it. Untested on a
  real old iPhone; the cloud only checked that the build parses as ES2022 with no static blocks or lookbehinds.

- The browser console shows two harmless upstream deprecation warnings (`THREE.Clock` from R3F 9.8.2 on
  three 0.186, and Rapier's WASM init parameters from @react-three/rapier 2.2.0). They go away when those
  libraries catch up; don't "fix" them by unpinning versions.

- **Menu pages** (`src/ui/menu.ts`): title → (character page) → setup page (`StartScreen.tsx`), or Host / Join → the lobby. Cards over them:
  How to play and Settings (`MenuPanels.tsx`; sound, touch and tilt choices live there and on the pause cards). `?intro=0` skips the
  intro, `?setup` opens the setup page, `?testhooks` opens a plain title without its 3D scene (`&intro` brings it back). Styles: `ui/menus.css`.
- The game itself (`game/Game`: physics, drawing the maps, rounds) is a separate download, fetched once the title stands and mounted when someone goes past it
  (`wantsMap`): keep `game/Game` and Rapier out of what the title imports, or the first page gets heavy again (the maps' data is in it:
  the setup page and lobbies list them). Behind a full page the map draws about 8 frames a second (`useCoversMap`).
- **Title intro** (`src/ui/title/`): live 3D, not a video file. `introScript.ts` is the whole film as pure data (four shots, `FREEZE` 3.15 s,
  buttons at 3.6 s, one line-up for wide and one for upright screens; tested: everyone in frame). `TALL_BELOW` and `SIDE` are also in
  `menus.css`. Tap or key skips it; once per visit; never for people who ask for less motion. Step it frame by frame with `__intro.stepper`.
- **Character page** (`src/ui/select/`, stage in `src/ui/show/`): `acts.ts` (pure, tested) is what the figure does when; nothing changes in the
  game or lobby until Pick. Face pictures come from the real 3D figures at run time (`characters/portraits.ts`), only the ones a page needs.
- **Faces** (`faceStyle.ts` cells, `faceDecals.ts` drawing, `personalities.ts` data): seven expressions, each played each character's own way;
  nobody rests wide-eyed (tested). The game still says only happy / determined / surprised / dizzy; `shownFace` adds cheer (special moves)
  and quirk (a habit now and then). Zappy's and the bots' screens have the same cells (`characterMaterials.ts`).
- **Stances** (`stances.ts`): how each stands with its blaster (`STANCES`) and poses in action (`ACTION`), as hand targets in arm lengths;
  `CharacterRig.strike` bends the arms. Menus only: in a round the blaster is always held in the real aiming pose.
- No 2D canvas `roundRect` and the like: iOS 15 must still work.

## Known test gaps

- **Menus:** the pure parts are tested (film and show timing, who is in frame, faces and stances complete). The look, the intro's real speed on
  a phone, and the sounds of the buttons are only checked by eye in a software-drawn browser, never on a real phone or graphics card.

- **What unit tests cover:** pure logic only.
  - Maps: structure and validation, kit pieces, surface heights, scatter and grass placement and budgets, target placement.
  - Movers: the elevator timetable (stops, waits, easing, cycle, offset, negative time, step sizes, depending on time
    and offset only), carrying a rider up and down, keeping a travelling rider clear of the open sides, catching a
    faller, never holding down a jump, nudging someone in the doorway out of the shaft, a bot's way out, the landing
    gates' panels, where gear may not go, the mover checks, the shaft kept out of the nav grid, and `MoverRuntime`
    with a fake world (once per step, the body moved from last step's height to this one, its own clock without a
    match, standing still while the clock is frozen, a guest's once-a-frame clock followed smoothly with snaps only
    when far off, the carry's skin gap, the gates switching), and the floor slab deeper than the controller's step and
    snap; Starlight Mall's nav grid reaching all three floors, both stores, both flags and the staff hallway from each
    base, by escalator and store ramp, its mirror symmetry, the shafts off the bridges and the two lifts half a cycle
    apart, and its furniture (within 1400 solids, room round every pickup spot, nothing floating: a flood fill from the
    floors through touching pieces, shop names shaping ids and signs); the gear runtime refusing a mine over a
    mover with the toast.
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
  - Capture the Flag: the flag rules (grab, reach up and down, the lower index winning a tie, painted-out people
    not grabbing, the flag following its carrier, capture only while your own flag is home, drops, returns,
    re-grabbing a dropped flag, auto-return and its timer stopping at dt 0, a carrier no longer in play dropping it,
    a carrier jumping more than `CTF.jumpDrop` in one step dropping it where they were and a move just under that
    keeping it, the landing spot and going home (told) with nowhere to land, a carrier gone from the list sending it
    home (told), the one who dropped it not grabbing it back until out of reach while someone else may at once, the
    win and nothing after it, the state's own objects kept), the runtime glue as pure functions (captures being the
    match scores, a paint-out drop landed and credited as a carrier stop with no feed line, a drop with nowhere to
    land going home with a feed line, the winning capture finishing the match), paint-outs not scoring, captures and
    flag feed lines, the awards (Flag Hero, Best Defender, ties, friendly words), the store's match mode (default,
    remembered and read back by a fresh module load with a stubbed storage, each mode's clock and score, a home Wi-Fi
    round's mode over the device's pick), the pointer's goal (the other flag, home while carrying even while your own
    flag is carried, never that carrier, your own dropped flag), flag spots (derived a few metres in from the spawns
    and clear of them, less on a small map, moved off a crate, given ones used and checked: outside, in a wall,
    floating, too close, near a spawn, unreachable from one team), every map's flag spots (in use and derived, both
    with no problems at all), where a dropped flag lands (on open ground, off a box, from the edge of a box top onto
    the floor beside it, beside a box, back inside the map, giving up), auto-splat's target choice in a flag line-up
    (team-mate carrier, enemy carrier, painted out, shielded, away), and the bots' roles and flag goals (grab, carry
    home and wait, return, stop the carrier and never into the enemy base even while it waits on its pad, escort
    outside the enemy base, defend spots, the lane first and again for a new grab trip, range slack for the errand
    a bot is on, items on the way only when the goal allows a detour and an unreached item kept, walking urgent goals
    while firing, new paths only past `CTF.replan`, Team Splat's lane push without a flag goal).
  - Free-for-All: the sides helper (`sideOf`, `rivals`, `rivalSides`: everyone a rival of everyone else, team modes
    unchanged), the roster and colours (8 different, deterministic, pink and teal first, far apart), per-place
    scoring (a point per paint-out, the win at 10, a shared top a tie, nothing after the win, the leaders), the
    ranking (shared places, ties broken by times painted out and splats landed), the awards (Most Paint-Outs, Most
    Paint Spread, Best Dodger, no winner with 0 points), the HUD and results words (`ffaText.ts`: ordinals, "2nd · 4
    pts", the pills, top 3 plus you, "It's a tie between Ana and Pip!", readable text on every colour), the store's
    mode and player count, the respawn farthest from everyone, the spots (`ffaSpots`: given and derived spots on every
    map with no problems, and each rule refusing a bad spot: too few, too close, on a team, outside, in a solid, near a
    pickup / flag / bounce pad, over an elevator), the bots' roam goals on every map (no guards, no spawn spots,
    nearest rival, retreat away), auto-splat aiming at anyone else, gear (mines, shields and splashes hitting anyone
    else and never their owner), gear sync of sides, the lobby (size kept in range, people in joining order then
    bots to the count, at most 8, option changes) and the score / results on a guest (`applyPoints`, the ranking).
    After the review: the string-free `rivals` agreeing with the sides in every mode, the sight-ray turns (seven
    rivals in view each get a fair share; the old index order gave all rays to two), the seeded start spot (the same
    seed from the same roster and round, every spot used for place 0 over many rounds, no shared starts), the HUD
    order without stats (points, then index), "Nobody scored – it's a tie!" and a podium only of places that scored,
    `modeRules` carrying `paintOutsScore` / `perPlace`, the palette (no pale or greyish colour, each readable on the
    dark HUD), and FFA bots roaming after a refill and watching where they last saw a rival.
    Merge checks: Rainbow Park's and Starlight Mall's flag spots, and an elevator ride or a bounce pad never moving a
    carrier as far as `CTF.jumpDrop` in one step.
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
  - Home Wi-Fi (Step 3b): protocol encode / decode round trips and quantisation bounds (every map fits the position
    range, bandwidth of an 8-person snapshot), the interpolation buffer (in order, out of order, repeats, gaps,
    extrapolation clamp, full buffer, trim) and the host clock (smoothing, snapping, never backwards, pauses), pose
    sanity clamps (scaled by the time between poses, grace in real time), snapshot application both ways, gear
    world and inventory sync (keeping the blaster in hand, toasts, numeric signatures), the lobby / room state
    machine (join, names, a guest numbered because of the host getting its own name back when the host stops
    playing, full at 8, leave, rejoin by device token into the same place, a new person with the same
    name never inheriting a place, tokens never sent out, host only with its name free, late joiners, teams and
    balance, handicaps, options, bot fill and names, back to the lobby), the pause-by-anyone rule, the host's rules
    (pose clock, shot gate with burst and Overclock, reach, the pause boundary, position history and rewind cap,
    segment against capsule, guests' shield / stomp requests only for their own skill and after its cooldown), the
    guest's retries (each new socket's own silence clock, backoff capped at `NET.reconnectMaxEvery`, giving up only
    after `NET.awayTimeout`), the skill-effect cap removing the oldest, event frames split under the size limit, the swap latch, the relay room (one host,
    round-robin ids, refusals, routing, leave notices, versions, skipping snapshots for a backed-up guest socket and never for the host, even
    from guest id 4), the test-hook scan (every hook the source exposes is one it looks for), LAN
    address ranking with real Windows adapter names (Wi-Fi, Ethernet, vEthernet External, Mobile Hotspot, WSL,
    Hyper-V, VirtualBox, VPNs) and formatting, and the terminal QR code (read back, light on dark).
    Capture the Flag on home Wi-Fi: the mode in the lobby options (Team Splat by default, picked, sent out, an
    unknown mode ignored, changed only in the lobby, kept after a round), both flags in snapshots (round trip within
    1 cm / 0.1 s, every map's flag spots in range, the return timer fitting its byte, no flags in Team Splat, a
    carried flag without a carrier or an unknown status read as home, objects reused, a cut-off field, the bandwidth
    with flags), the flag feed codes and flag events, the host's flags put into a guest's mirror step by step (a grab,
    carrying it, a drop with its timer, the chip changing only on whole seconds, a capture with the flag home and the
    captures, a flag at home on the guest's own home spot, a carrier outside the roster), a guest's results with its
    flag numbers, and a carrier's slower walk (or a full-speed one before it knows) never held back by the pose guard.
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
- **Capture the Flag glue not covered:** nothing automatically proves the flag parts of `matchRuntime.ts` (stepping
  the rules from everyone's feet, `landFlag` calling `flagDropSpot`, `syncFlagHud` writing the store only on changes,
  the pointer), the explicit drops at the teleports in `Bots.tsx` (rescue, falling out) and `Player.tsx` (falling
  out), the bots' item choice gated by the flag goal's `detour` in `Bots.tsx`, the slower Belly Slide,
  `FlagWorld.tsx` / `flagModels.ts` (the drawn flags, pads, beams, the return ring, a carried flag hung on the
  drawn body), the carrier's slower walk in `Player.tsx` and `Bots.tsx`, the bots' flag glue in `Bots.tsx`, or the
  flag HUD (`FlagHud.tsx`, its touch CSS: compact chips on touch, the short desktop window layout), the mode name
  under the clock (hidden on portrait phones, where the clock's small line is), the mode cards, get-ready / pause /
  results text. The smoke script's `--mode flag` checks the journey (see below); looks are judged by eye in
  screenshots (the review fixes' HUD on an emulated iPhone 13 with Tilt and Thumbs, portrait and landscape, and an
  800x450 window; at 800x450 the bottom row's gear card overlaps your splats card and the tank in either mode, a
  Team Splat layout from before Capture the Flag, left as it was).
  - A Pounce and a bounce pad's launch are not slowed for a carrier (short bursts); the Belly Slide is.
  - Nor that Capture the Flag is fun or fair: bots grab flags in the smoke runs but rarely capture (defenders
    respawn at their flag); the flag spots are judged by eye in screenshots only (village, station and training use
    the derived spots, downtown has its own because the derived ones hid behind the plaza dumpsters). Since the
    review fixes the derived spots sit about 6 m in from the spawns (training's moved to the sides, as its spawns are
    only 33 m apart): only training's was looked at again, in the HUD screenshots.
  - Home Wi-Fi Capture the Flag: nothing automatically proves the flag glue in `NetHost.tsx` (the snapshot's flags,
    the `flag` events, the feed tuples) or `NetGuest.tsx` (applying them, the guest's HUD and pointer), the lobby's
    mode cards, the mode on the guests' get-ready and pause cards, or the flag sounds (`playFlag`, heard by nobody in
    the cloud); the multiplayer smoke's flag round checks the journey (see below), only as a host-only round with two
    guests, so a playing host's own player carrying a flag as seen from a guest is not checked (it is drawn by the
    same Puppets path as the bots and guests). A guest going away while carrying (`__net.away(true)`) is run in the
    smoke (the host drops the flag); a paint-bot taking over a carrier's place after the away timeout relies on the
    same `leftPlace` / away check in `matchRuntime.ts`, reasoned about, not run in a browser with a flag.
- **Free-for-All glue not covered:** nothing automatically proves the Free-for-All parts of `matchRuntime.ts`
  (sides, colours, start spots, respawns, the board written to the store), the colours as drawn (splat decals per
  colour in `PaintSystem.tsx`, body tints and name tags in `Bots.tsx` / `Puppets.tsx` / `Player.tsx`, mines and
  shields in `GearWorld.tsx`), the bots actually roaming and fighting everyone in `Bots.tsx`, the HUD (`FfaHud` in
  `TeamHud.tsx`), the podium (`EndScreen.tsx`), the mode card and player count (`StartScreen.tsx`), the lobby list
  (`Lobby.tsx`) or the `pts` glue in `NetHost.tsx` / `NetGuest.tsx`; the smoke scripts' `--mode ffa` and `--only ffa`
  check the journey (see below), and the layout was judged by eye in screenshots (emulated iPhone 13 portrait and
  landscape at device scale 2 with Tilt controls, 1280x720 desktop, village).
  - Nor that Free-for-All is fun or fair: the derived spots are judged only by the validator and by eye in one
    map's screenshots; bots score against each other in the smoke runs, but how often they camp, chase or flee is
    unmeasured. At 800x450 the bottom row's gear card overlap of the Team Splat layout (above) applies here too.
  - Home Wi-Fi Free-for-All was run only as a round with the host playing, two guests and one paint-bot held still,
    with paint-outs made by the host's hooks (not by real paint from a guest); a paint-bot taking over a guest's
    place after the away timeout keeps the place's points by design (the place index does not change), reasoned
    about, not run in a browser in this mode.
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
- **Character surfaces and turning:**
  - `CharacterRig.test.ts`: the real rig at 60 steps a second through what once spun or snapped (frozen clock, steady aim,
    sideways / backwards walking, setting off, turning across the half-turn seam, looking at something circling behind),
    teleport, long pause. 10 of its 11 cases fail on the code before the fix.
  - `getUp.test.ts`: every character tumbling three ways in the real physics engine and getting up without a head or body snapping round
    (`getUpWay` / `slerpAsIs` keep each bone turning the same way; three's slerp picks the shorter way afresh each frame).
  - `CharacterRig.test.ts` also: every bone still over 300 frozen updates, hair shed on a live step to low and far away, the blob ray
    against three's.
  - `costume.test.ts`: nothing hovers; straps lie on the body at rest, idle, walking and sprinting (every character, three bots).
  - `surfaces.test.ts`: surface tags, hair only on fur and never in faces, the tile, triangle budgets for every look.
  - `locomotion.test.ts`: easing round, no flipping between forwards and backwards, head turn, waist limit.
  - Spinning, person-frames over 720 degrees a second (first ~25 s, from the drawn bones), before -> now (merged with 6227dff):
    one-device rounds on village 8 -> 0, park 74 -> 3; relay on training as the host sees it 1153 -> 9, as a guest sees it
    1232 -> 5. Chest against hips reached about 178 degrees before, 81 at most now. What is left: each rig's first drawn frames (it
    faces the aim at once) and bots turning at their full 400 degrees a second while the hips swing (at most 815).
  - Triangles per character at high, shadows not counted: 23k (bot) to 81k (Big Bonk), 3-10 draw calls; the joint padding is about 1.4-2k of it.
  - Frame time with 8 characters 5 m away, village, before the review fixes: high 1136 -> 1164 ms, medium 668 -> 700 ms (+5%).
  - Nothing automatic proves the surface shader compiles or looks right: judged by eye in screenshots after the merge (everyone
    from front, three-quarter, side and back; 5 m on park high, mall medium, village low; the eight Free-for-All colours on
    bots; a bot's tumble and get-up on training at medium). Paint blobs, shield, dizzy stars and the picker were looked at before the
    review fixes only.
  - No real phone or GPU. The live step-down shedding hair is unit-tested, not watched in a browser. After it the material
    keeps its fur variant (a cheap test per pixel), only the hair triangles go.
  - The tumble was watched for one bot; playable characters tumbling (tails, ears) were not.
  - Practice was not measured for spinning on its own (it draws the same rig, for the local player only).
  - Fur edges are cut out pixel by pixel (no blending), so close up they look a little grainy. A small notch can show at the outer hip
    between thigh and waist from some angles.
  - The smoke scripts (Team Splat, multiplayer, touch) were not run on this branch.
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
- **Bounce pad glue not covered:** nothing automatically proves the bounce in `Player.tsx` (it was checked in headless
  Chromium on Rainbow Park: feet peaked at 6.5 m on the 6.5 m pad and 5.0 m on the 5 m pad, none just outside the
  radius; a sprinting run-up landed on the ship's quarter-deck and main deck, at walking pace on the slide top / back
  on the lawn), how `BouncePads.tsx` looks or that splats sit on it without flicker, or how a guest's bounce looks
  on the host (the pose limit `NET.maxSpeed` is above the take-off speed plus a sprint, by a unit test only).
  Bots never bounce and don't plan routes over pads. Rainbow Park's crawl tubes (rings of box staves) were walked
  through once in headless Chromium (Whiskers standing and crouched, Big Bonk crouched); bots never use them (no
  nav headroom inside).
- **Mover glue not covered:** nothing automatically proves the Rapier side of `moverRuntime.ts` (the kinematic body's
  motion as the solver runs it, ragdolls riding), `MoverCabins.tsx` (the drawn cabin and gates, the gate colliders),
  the carry as applied in `Player.tsx` and `Bots.tsx` (Rapier's controller starting from the carried spot), the gear
  and pad refusals and their toast as wired, or the droplets on a cabin or a gate. `scripts/smoke/elevator.mjs` (run by hand, not in CI; with a
  dev server running, `NODE_PATH=$(npm root -g) node scripts/smoke/elevator.mjs --url <server>`) rides the pink
  elevator 1 → 3 → 2 → 1 on the practice scene, walks at the door while it travels, walks off north and back in at
  every stop, then walks at floor 2's door with the cabin away (the gate), and prints the feet and cabin heights. It
  rides only mid-cabin as the local player on the practice scene: never in a match, as a guest, or as a bot. The walk
  back in is crouched: at SwiftShader frame rates a walking player coasts a metre or two after the key is let go.
  Last run (two lifts, gates, the open-side clamp): 14 ok, 0 FAIL; walking at the door while travelling the rider got
  no nearer than z -6.52 (door line -6.85), the gate held at floor 2 (furthest z -7.35, feet never below 5.02), the
  largest gap between feet and moving floor 0.020 m (the controller's skin), never below it.
  - Nor that riding feels smooth on a real screen, that a remote player riding looks right on other devices (their
    pose comes by snapshot; the cabin is drawn from each device's clock), that a guest's cabin stays smooth on real
    Wi-Fi (the clock following is unit-tested only), that ragdolls really ride, or that a bot pushed in gets out (never
    seen happen). Gear dropped by someone painted out in the cabin stays where it fell (in the air of the shaft once the
    cabin moves on) until it goes back to a spot after `GEAR.dropLife`.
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
- **Home Wi-Fi glue not covered (Step 3b):** nothing automatically proves `session.ts` (the WebSocket, timeouts,
  away and auto-reconnect, the host's hidden window), `NetHost.tsx` / `NetGuest.tsx` / `Puppets.tsx` /
  `SkillShows.tsx` / `Spectator.tsx`, the remote-driven places in `Bots.tsx`, the host's shot checks and rewound
  hit tests and the guest parts of `PaintSystem.tsx` (cosmetic hits, replayed shots, gear acts), the lobby and
  network screens, `host.mjs` (build stamp, static server, error handling) or `relay.mjs` (ping / pong,
  backpressure); the multiplayer smoke script exercises most of them (not the static server's error paths, the
  backpressure or a frame over the limit, which were only reasoned about).
  - **Real iPhones, iPads and real Wi-Fi are not tested** (the cloud has neither): the smoke runs everything in one
    headless Chromium on localhost (Chromium's iPhone emulation, not WebKit), so latency, jitter and bandwidth were
    only measured on localhost (round trips there are dominated by SwiftShader frames). Untested: Safari's
    WebSocket behaviour when the phone sleeps or switches apps (the "away" path is driven by `visibilitychange`,
    untested on iOS), the Windows Defender Firewall prompt and Private / Public network settings, routers with
    client isolation, VPNs, and how play feels with several real devices.
  - Lag compensation is checked in the smoke on localhost only (a hit on a walking bot, judged where the guest drew
    it), and with the cap raised to 1.4 s, because SwiftShader pages answer about a second late; the real 250 ms cap
    is covered only by the unit tests. Nothing measures how fair it feels at real Wi-Fi latency, and balloons, mines
    and shields are judged at the host's present.
  - The host's hidden window is driven in the smoke by `__net.hostScreen(true)`, not a real hidden tab (headless
    pages stay visible); the guest's auto-reconnect by `__net.drop()` (a closed socket), not a frozen iOS page.
    The smoke's drop reconnects at the first try: the backoff over a long outage, giving up with "Game over for
    now" after `NET.awayTimeout`, and the host refusing a guest's shield / stomp (wrong skill, too soon) are only
    unit-tested (`guestRetry.ts`, `SkillGate`), not run in a browser; nor is the start screen's mode put back after
    leaving.
  - The terminal QR code was decoded from the script's own output with jsQR (outside the project), not scanned by
    a real iPhone camera on a real Command Prompt; Windows adapter names in the tests are typical ones, not read
    from a real PC.
  - The smoke checks the journey, not that it is fun or fair; screenshots are judged by eye.
- **Online play not covered:** nothing automatic proves `online/worker.ts`, the online parts of `session.ts` or the invite
  and join screens. `scripts/smoke/online.mjs` (by hand, about 5 minutes; see its header) runs them in Cloudflare's local
  runtime with two games at once, 40-60 ms of lag each way, a dropped host, a dropped guest, a server restart, and
  connections that die silently while the results or START are being sent. Last run: every check passed.
  - Hide-and-Seek online was played once by a reviewer's script (not in the repo): a host drop while hiding, finds with real paint, two
    seekers, and the host's connection dying silently as the seeking starts (`hostResumed` hands every loaded guest its place again, or a
    lost `spawn` leaves them frozen on the host). Not run: three or more people online in this mode, a whole 30 min round.
  - **Not tested:** the real Cloudflare network, real homes' and phones' connections, how fair hits feel at real distances
    (shots are judged at most `NET.online.maxRewind` back), more than two people in an online room, a phone as host going
    to the messages app to send the invite (reasoned about only), the share sheet, the rate limit, running out of the free
    plan, a slow guest (Cloudflare gives no send-queue size, so snapshots are never skipped for it as they are at home).
- **Sound (engine and game sounds):**
  - Nobody has listened: sounds were only measured (peak, loudness, attack, spectrum, length) and looked at as spectrograms.
    Whether they are pleasant, recognisable or well balanced is unproven. Starter shot: attack under 1 ms, centroid about 3 kHz,
    about 40 % of the energy at 80-250 Hz, about 0.16 s to 1 % of peak.
  - Unit tests: recipes (clean, levelled, lengths, weight), surface mapping on all six maps, feet, distance / pan / voice
    limit, the sound choice. Not covered by them: the audio graph and `Soundscape.tsx`.
  - `scripts/smoke/sound.mjs` last run: every check ok (Practice and 4v4 on Rainbow Park, all blasters and skills, Off
    silent, a hidden page letting go of the hose, no console errors). `scripts/smoke/sound-guest.mjs` (host + one guest
    through the dev relay, Rainbow Park; the host also hears the guest on a trampoline): every check ok. An earlier guest run failed its footstep check because the
    script stood the host inside an obstacle.
  - Levels through the bus (offline render in Chromium): one starter shot peaks at 0.78 (was 0.53) and is 5 dB louder; 20 balloon
    bursts at one instant peak at 0.97. The worker was run from the built game on the home host, and Cloudflare's local
    runtime serves its file as JavaScript; it is one plain script with no imports.
  - A really hidden tab is imitated (headless pages can't hide).
  - Not tested: iPhone / Safari 15 (unlocking, silent switch, the worker), online play, a guest hearing another guest's skill or bounce,
    mines or shields, flag sounds in a round, how two balloons per pickup plays, the older smoke scripts.
- **Rainbow Park rebuild (tunnels, ball pits, climbing, moving playground):**
  - Unit: climb, ballPit, swingers, tunnels, kitShapes, park (validity, mirror symmetry, trunks under every crown, no nav node
    underground, closed roofs, ways up clear of spawns and flags). `parkWalk.test.ts` walks the map in the real physics engine
    with Player's own movement functions as the smallest, a middle and the biggest character: both masts from both sides
    and down, all four tunnel routes, back up the trapdoors, in and out of the pits.
  - Headless Chromium (`?quality=low`, as Whiskers): the same journeys through the real Player; walking 5.9 m/s on the lawn and 3.7 in
    the pit, jumps 1.44 and 0.70 m; a 121 s 4v4 Buddy round with the player standing in the main nest: bots splatted them (painted
    out once), stuck counts 0, 0, 0, 1, 0, 0, 0, no plan failures or rescues.
  - Not covered: online or home Wi-Fi with these features (guest climbing, a guest in a tunnel as the host draws it: reasoned
    about only: ordinary moves under the pose limit), touch and tilt climbing or the stand-still trapdoor on a phone, a bot
    really ending up in a tunnel, a flag carried through one, real GPU frame rates, how fun or fair any of it is.
  - A climber looks as if standing still on the net to others (no climbing animation). The merry-go-round doesn't carry anyone.
    Fast paint and people pass through swings by design.
  - The seesaw's invisible collider is a level box; the drawn plank tips up to 0.17 rad, so feet on an end may float ~0.3 m.
  - After the review: seesaws tip from either end; every mover answers one ball and one bump (test); painted windbreaks along each
    pavilion's front hide all spawns from both nests (rays in `parkWalk.test.ts`); spawns moved back 1.5 m and face the ways out.
  - Tiers: movers cast shadows on high only; tree shadows come from one coarse shape (`shadowOnly`); `low` on a kit piece names a lighter
    shape or 'none'; clouds use 22 / 13 / 8 puffs.
  - `?stats` (800x450, SwiftShader; four spots), old map -> now
  - medium: calls 265 / 241 / 253 / 246 -> 342 / 305 / 316 / 314 (+25 to 29 %); triangles 477 / 497 / 473 / 520k -> 593 / 598 / 581 / 671k (+20 to 29 %).
  - low: calls 260 / 224 / 237 / 227 -> 309 / 270 / 283 / 277; triangles 463 / 476 / 452 / 484k -> 495 / 497 / 477 / 544k (+4 to 12 %).
  Checked in Chromium: a flag carrier left in the tunnel is warned at 10 s and drops the flag beside the stump at 15 s; bots in a 63 s
  Capture the Flag round: stuck 0, plan failures 0, rescues 0 (held still for the first 17 s).
  - Seen in a browser afterwards by a reviewer: the trapdoor draw, seesaws, the low tier, a real host and guest in the
    tunnels and on the nets, the 15 s flag rule on both.
- **Starlight Mall props:**
  - `rayParts.test.ts`: bunches keep every triangle, hit what three's ray cast hits, splats cut the same. `detail.test.ts` also: every hidden collider has
    something drawn over it, about as tall, on both halves (it fails with the ramps turned the old way); the build in small steps (Node, medium).
  - `detail.test.ts`: sheet tiles don't overlap, shapes face outwards, props known / inside / writable, triangles per tier from nine
    viewpoints, props against colliders, step height against the ramp (within -9 / +12 cm), carousel clearances, culling.
    `movingDecals.test.ts`. `mall.test.ts`: the shop-name check now reads the sign props (the letter blocks are gone); new: no unused
    materials, no hidden collider without a prop.
  - Nothing automatic proves `MapDetail.tsx`, the detail and tile shaders, `atlasPaint.ts` (its lettering uses the device's own fonts, so
    marquees and menus differ a little between devices) or the paint glue; looks were judged by eye in SwiftShader screenshots at all three tiers.
  - Real GPUs and phones are untested. Building the props in Node: about 1.0-1.3 s of work at medium in steps of 1-2 ms (longest 17-43 ms), 40-45 MB at the
    most including the 31 MB that stay; high 2.5 s, longest step about 80 ms (desktop only). In a browser the spreading over frames was only seen to work in
    SwiftShader; how long a real phone takes to show the finest version is not measured (this file's 24 / 7 ms a frame).
  - `?stats` (960x540, SwiftShader, practice scene; the old mall -> now), triangles:
    - medium: long atrium view 214k -> 238k, beside the carousel 200k -> 251k (+25 %; right at its fence 291k, no old number), escalator foot 226k -> 281k
      (+24 %), arcade 193k -> 205k. Draw calls 333 / 328 / 352 / 232 -> 226 / 232 / 241 / 127.
    - low: atrium 212k -> 204k, carousel 204k -> 217k (+6 %), escalator foot 226k -> 238k (+5 %), arcade 193k -> 168k.
    - high: atrium 214k -> 339k, carousel 212k -> 340k, arcade 200k -> 242k (taken soon after loading, the finest versions may not all have been in).
  - Paint and sight rays in Node (756 entries): 0.03-0.07 ms on average, 0.05-0.21 ms at the 99th percentile (before 0.4-1.7 / 0.8-6.3); a splat's cut at most 1 ms.
  - Smoke: elevator 14 ok, 0 FAIL. Capture the Flag on mall (`--mode flag --seconds 20`): 35 ok, 0 FAIL; stuck 1, 0, 1, 2, 8, 0, 1 (the 8 not
    explained; a full 300 s flag round watched after it: 1, 0, 0, 1, 3, 0, 1, by the escalators and store doors, no rescues).
    Team Splat on mall was run twice and never reached its results screen: our 500 s limit cut it both times. Other fails: first run the water
    balloon (passed in the second, and in a probe on open floor), second run "a splat makes a bot flinch" (passed in the first) and "dropped gear goes
    back to a pickup spot" (known flaky). A separate probe watched a 4v4 Buddy round to its end (19-25): all floors, stuck 0 for all, no plan failures or
    rescues, longest sight step 37 ms once, 7747 nav nodes.
  - A water balloon that bursts more than 1.2 m above the floor (on a tall prop or wall) leaves only droplets, no splats (`paintGround`; older than this work).
  - Bots: one 4v4 Buddy round watched to its end at `?quality=low` (202 s of game time): all 7 bots reached all three floors, stuck 0,0,1,0,0,0,1, no plan
    failures or rescues, 7745 nav nodes, clean console. (First version of the new mall.) The multiplayer smoke was not run.
  - Paint: 33 of 33 test shots left a splat (carousel, steps, shelf, tank, arcade cabinet). A guest's view of the moving parts, and splats on them, is reasoned
    about only (same clock as the elevators). A splat on one escalator step is cut to that step. Balloon splashes on an escalator are laid on the
    ramp under the steps, so they mostly hide.
  - Arcade goods, chairs' backs, curtains and newel ends have no collider of their own (all within 35 cm of one, curtains and pit balls by design).
- **Hide-and-Seek and round settings:**
  - `team-splat.mjs --mode hide` (two rounds), `--mode settings`; `multiplayer.mjs --only hide`.
  - Test hooks: `__match.hide()`, `__match.settings()`, `settings` in `__match.start`.
  - Unit tests cover: settings (ranges, never endless, words), hide rules, noises, close calls, awards, seeker turns, hiding
    spots on every map, both bot minds, `MatchRuntime` in this mode without a scene, lobby, snapshots, guest results.
  - Not covered by unit tests: the cover, HUD and steppers, `Bots.tsx` / `Player.tsx` / `PaintSystem.tsx` / net glue of this
    mode (the smoke scripts run the journey), `CharacterRig.repaint` as drawn, `HidePings` (seen in screenshots).
  - Balance is judged from a rough offline model (6 players, 3 min, 200 rounds a map; `/home/claude/run/modes/balance.test.ts`, not in the repo)
    and a few smoke rounds, not playtests: seekers win 31 % (Rookie), 45 % (Buddy), 72 % (Tricky) on average; Training Ground 35 / 42 / 60 %,
    Starlight Mall 28 / 46 / 85 %, Rainbow Park 40 / 51 / 83 %. `hideLevelOn` makes seeker bots slower to notice on small maps; `HIDE.mapEase`
    evens out two maps.
  - Nobody has listened to the new sounds: measured (length, loudness, spectrum), and seen reaching the speakers with left / right in a browser.
  - Never run: real phones, more than 3 devices, 2-3 starting seekers in a browser, a watching-only host, online play
    (`online.mjs`) or `hostResumed` in this mode, `--secure`, touch.mjs, the full multiplayer script.
  - Seeker bots never go down into the tunnels: only the giving-away rule ends a stay there. Hider bots use pits only where a
    pit's floor scores as a nook (Rainbow Park: 3 places in each).
  - Two players in the same room can hear each other's speakers; the seeker also hears footsteps while covered.
  - After merging main (6227dff) and the new sounds: `npm run check` passed (1307 tests); `--mode hide` mall, 6 players 26 ok, 0 FAIL; `--mode settings`
    16 ok, 0 FAIL; `multiplayer.mjs --only hide` 69 ok, `--only flag` 60 ok, 0 FAIL each. `--mode hide` park passed too, just before the last change
    (`HIDE.mapEase`, which leaves the park alone).
  - A sound probe on Rainbow Park (built-in hooks): hiders' noises played with the right loudness and side, found, trapdoor, bell and every playground
    kind but the ship's wheel (the probe didn't bump it). Characters' own giveaway noises were only rendered and measured: the hiders were bots.
- **Mini-map:** no real phone or GPU; online play (`online.mjs`, `hostResumed` resending the choice) not run; elevator and escalator rides not
  watched on the map (unit tests only); ball-pit hiding and the trapdoor drop not watched in a browser. Long feed lines still pass under the
  flag chips on sideways phones, and the bottom cards overlap at 800x450, both as before.
- **Riding escalators, sound on phones:**
  - Unit: `escalatorRide.test.ts`; `maps/escalatorWalk.test.ts` (real physics, smallest and biggest character, all four ends to ends standing, crouched, near both
    rails, with and against, jump, paused clock, blocked exit); `engine.test.ts` (faults above).
  - Browser (SwiftShader), local player on all four: 0.99-1.01 m/s, feet 0.09 m over the ramp line, grounded throughout, own speed 0, ends 0.42 m past the steps.
  - Dev server, host + guest on this machine, guest riding one up and one down: no backward step on either page, host ends in the same place to 1 cm, 0 stale
    poses; paused: moved 0.0000. Judged from positions, not watched as video.
  - 4v4 Buddy on the mall to its end (19-25): stuck 0,0,0,0,0,1,0, no plan failures or rescues; all bots used the escalators.
  - Not run: real phones, real online play, Capture the Flag / Hide-and-Seek on the escalators, footsteps by ear, the other smoke scripts.
  - Scripts and pictures: /home/claude/run/ride/.
  - `scripts/smoke/elevator.mjs`: 14 ok, 0 FAIL (before the review fixes; not re-run after them).
  - After the review: an effect in braces, because Chrome's `scrollIntoView` now returns a promise and React took it for a clean-up (page died on Test sound;
    reproduced in Chromium 159 with the old line). TypeScript doesn't see it (its DOM types say void): keep DOM calls in effects in braces. All 126 effects were
    checked by type and for such calls: that was the only one.
  - Test sound in Chromium 159, phone emulation: start screen, practice and round pause cards at 1x; start screen at 6x and 20x CPU throttle on the mall: always "on", no false alarm, no restart.
  - Rounds on the mall: Pounce and Belly Slide up and down the steps, a flag carrier and a crouched hider riding end to end: fine (one device, bots held still).
  - Crouch-walking diagonally into a rail against the steps takes up to 17 s end to end (uphill, half speed as on any ramp); nobody is trapped.
  - Going through somebody at the end was tested in the physics engine only, not in a browser with two people.
  - Why the owner's Surface Duo was silent (2026-12-29):
    NOT FOUND for certain; nobody has tried a real Duo or any Android phone with this build.
    - Shown to be able to silence the game by fault injection in Chromium, and to recover now: Sound saved as Off; audio clock standing still; a NaN in the
      bus; context suspended in play; a worker that never answers (that was 8 s of silence, then slow, not for good).
    - Best guess: Sound: Off tapped by accident. The choice is new since sound last worked there, is remembered, and the Off / Low / Full chips are 35 px high,
      about 29 px under Touch controls' own "Off". Not proven.
    - Other guesses: a stalled context after folding / app switching / Bluetooth. Web search found reports for iOS, none for Android Chrome or the Duo.
    - Ruled out: NaN from a bad place or listener. WebAudio refuses such numbers with an exception, so it could never silence the bus, but it could throw
      into a frame. Guarded now.
    - Can't be detected by any page: media volume at zero, the browser's per-site sound permission set to blocked. Then the test says "Sound is on".
    - Ask the owner: tap Test sound, say whether the beep and/or the shots are heard, and read out the small code.
      Beep only: our bus. Neither, code fine: phone volume or site permission.
- **Rendering not covered:** nothing proves the game renders, that maps look right or are fun to play, that the
  physics world runs, or that pointer lock works in a real browser.
  - Nor that any shader compiles and looks right: cover, sway, flames, holograms, grass, light shafts, screens,
    sky body, weather, painterly, splats, blaster.
- **Step 3c (unit tests):** tilt maths (gravity from beta / gamma, gimbal-safe near upright, every screen rotation,
  calibration in six holding poses, the real directions, a device reporting tilt a quarter or half turn off (`holdingCorrection`, the Surface Duo's forward came out sideways on 2026-12-27) and a browser reporting a screen angle that disagrees with the page's shape (`checkedScreenAngle`), dead zone / clamp / run, cross-talk, smoothing, the tracker
  with re-centre and rotation, double tap), the tilt status machine and its notes, auto-splat (cone, reach per blaster,
  team-mates / painted-out / shielded left out, the trigger hold, keep-for, Long Drip charge and release), the controls
  modes and their storage (the thumb stick while tilt starts), the Tilt and Thumbs layouts on seven screens (View in
  the Tilt set, nothing over the centre or the stick's spot), the certificate (names, when to make a new one, at most
  825 days from start to end, the PEM read back by Node, kept / remade in its folder, remade for a damaged or
  mismatched key or a too-long kept certificate), https URLs, the relay URL scheme, and an http host and an https guest meeting in ONE relay room over ws / wss with `/net-info` listing both.
- **Step 3c glue not covered:** `tiltInput.ts` (the real `deviceorientation` listener, `requestPermission`, the
  no-data timer), the tilt parts of `TouchControls.tsx` (indicator, double tap, Re-centre / Turn on tilt), the
  auto-splat glue in `PaintSystem.tsx` (sight ray, pooled candidates) and the magnetism in `useMouseLook`, `host.mjs`'s
  https server; the touch smoke's `tilt` case and the multiplayer smoke's `--secure` run exercise them. The host
  carrying on over http when the secure port is busy (or equals `--port`) was checked by hand once, not by a test;
  a second tap while the iOS prompt is up not asking again, and a "no" keeping the saved choice, are reasoned about
  only (the smoke's mocked prompt always says yes).
  - **Real sensors, real iOS permission prompts and real certificate warnings are untested** (the cloud has no
    phones): the smoke dispatches synthetic `deviceorientation` events in Chromium's iPhone emulation, mocks
    `DeviceOrientationEvent.requestPermission`, patches `screen.orientation.angle`, and accepts the certificate with
    `ignoreHTTPSErrors`. Untested: how tilting feels and whether the `TILT` numbers suit real hands, iOS Safari's and
    Android Chrome's real event axes and rates (the formula follows the W3C spec), the Surface Duo, Safari's "This
    Connection Is Not Private" flow and whether Safari then allows the wss socket to the same self-signed address,
    Android Chrome's interstitial, what iOS does after "Don't Allow" (the note says to close Safari; unverified), and
    Windows Firewall with the second port (the same Node.js program rule should cover it).
  - The quarter-turn correction is decided at each neutral moment from which screen edge is lowest; held flatter than
    about 24° (`TILT.correctionLean`) it can't tell and assumes the device is right. Not yet confirmed on the real Duo.
    The player's own **Tilt fix** (start / pause screens with Tilt: None / Went right / Went left / Went back,
    `applyTiltFix`, remembered per device) turns the stick back and switches the automatic check off.
    `?tiltdebug` shows the raw beta / gamma, both reported screen angles, the page size, the angle used and the turn.
  - Auto-splat runs in every match round (Team Splat, Capture the Flag, Free-for-All), not in Practice (its targets
    are not candidates); its sight ray ignores people, so it can fire at a rival standing behind someone else (a
    team-mate, or in Free-for-All another player); it was checked only against Rookie bots on Training Ground in SwiftShader.
  - The insecure-page note shows in Settings (not on the title or setup page), and in the round.
- **How these are checked:** by hand in a browser each phase.
  - `?testhooks` exposes `window.__player`, `window.__paint`, `window.__match`, `window.__gear` and (Step 3b)
    `window.__net` (host, join, play, pause / resume, play again, leave, away, lobby options, host plays, drop the
    connection, away timeout, rewind cap, the host's screen hidden, the device token, `inspect()` with traffic,
    round trip and shot checks) on the dev server and in `npm run host -- --testhooks` (never a normal build), so a
    headless browser can fire shots, read counts and the last hit, start / pause a Team Splat round, read the
    bots, land splats and fast-forward the clock. Capture the Flag adds `__match.flags()` (both flags, captures, the
    HUD, and `onBack`: whether a carried flag hangs on the carrier's drawn body on that device), `giveFlag`,
    `sendHome` (both change the flag state directly, without a flag event: no feed line, sound or net event),
    `setReturnIn` and `holdBots` (paint-bots stand still and hold their fire, for the multiplayer
    smoke's flag round). Free-for-All adds `__match.ffa()` (points, colours, sides, leaders, the spots in use, the
    leaderboard rows, this device's place and who its rivals are) and `ffaSize` in `__match.start`.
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
    `--mode flag` (Capture the Flag) skips the character and gear look checks and instead checks: the round starts
    in flag mode with both flags home, the flag chips and pause screen, the player grabs the enemy flag (slower,
    banner, pointer home), carries it home and captures (score 1), a painted-out carrier drops it, a dropped flag
    goes home by itself when its timer runs out, a painted-out bot carrier drops it and the player returns it,
    the feed lines, bots grabbing on their own, and the results screen's mode and flag awards. A bot carrying a
    flag towards home is a soft check (reported, not failed). Last run (Capture the Flag): village 4v4 at
    --scale 2, --seconds 60, all checks passed; soft: bots grabbed 3 times but no bot carried a flag nearer home.
    The plain Team Splat run after it (village, --scale 1, --seconds 40) failed one check, "pause freezes bot
    animation", on two runs; the commit before Capture the Flag fails it the same way at --scale 1, so it is older
    than this work and still open. After the Capture the Flag review fixes and the merge of Step 3c (`--mode flag`
    now also checks that a carrier teleported home drops the flag where they were, the capture uses the hooks'
    `giveFlag` on the pad, and bots taking gear is a hard check again): village 4v4 Buddy as Whiskers, --scale 1,
    --seconds 60: 36 ok, 0 FAIL, one soft (bots grabbed once; no bot carried a flag nearer home); bots took gear 26
    times.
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
  - After the Step 3b fixes the Team Splat script was run on village 4v4 Buddy as Whiskers, --seconds 40, --scale 1,
    twice: the first failed only "the mine arms and pops on the player" (the bot had dropped its mine against a big
    log, so the player's teleport next to it did not reach it; it passed in the second run); the second failed
    "pause freezes bot animation", "walking over the bloopPump picks it up" and "dropped gear goes back to a pickup
    spot", all of which passed in the first. The touch script (`--only portrait`) passed every check (54).
  - Starlight Mall (the first map with movers): after the review fixes (two lifts, gates, furniture placed rather than
    removed) the Team Splat script on mall 4v4 Buddy as Whiskers, --seconds 40, --scale 1 passed all 43 checks, with
    stuck counts 2, 1, 1, 0, 0, 0, 0, 0 plan failures and 0 rescues; nav grid 7851 reachable nodes in 77 ms. A separate
    probe (not in the repo) watched a 4v4 round for about 200 s of game time: 0 stuck events, all 7 bots reached all
    three floors. After the last fixes (carried bots skip the cabin slab, 1363 solids): 42 ok, 1 FAIL, the known flaky
    "dropped gear goes back to a pickup spot" (dropped after 21 s); stuck 0, 0, 0, 1, 0, 0, 0, no plan failures or
    rescues; the elevator smoke 14 ok, 0 FAIL. `?stats` was last measured on the mall's first version (`?quality=medium`, 800x450, first spawn,
    SwiftShader: mall median 4 fps, village 3 fps; says nothing about real GPUs), not after this round's changes.
  - Step 3b has a multiplayer smoke script, run by hand and not in CI: `scripts/smoke/multiplayer.mjs`.
    `NODE_PATH=$(npm root -g) node scripts/smoke/multiplayer.mjs --shots <folder>` starts the real host server itself
    (`node scripts/host/host.mjs --testhooks`, what `npm run host -- --testhooks` runs: it builds dist-testhooks/
    when the code changed, which takes a few minutes) and stops it at the end (options `--port` (4173), `--url` (use
    a server already running instead, e.g. the dev server), `--map` (default training), `--level`, `--scale`,
    `--guest-quality` (default low for the iPhone guest)). One Chromium, three contexts: the host and guest A (Bloop,
    the bounce pad) as 800x450 desktop windows, guest B an emulated iPhone 13 (taps). Round 1: the lobby (address, QR
    code, "Play on this computer too" on, names, automatic teams, a token per device, a handicap set per person),
    the synced countdown (then the round clock is set long, as the checks take a while),
    everyone seeing everyone (the host's match held still before comparing, as the pages answer a second or more
    apart in SwiftShader; guest poses still applied while it is held), guest B's paint hitting a walking bot as the
    host judges it with lag compensation (guest B follows the bot as it draws it and fires; the rewind cap is raised
    to 1.4 s for this check with `__net.maxRewind`, because SwiftShader pages answer about a second late, then set back
    to 0.25 s) and painting it out, guest A's bounce pad drawn on the host and guest B, the host painting guest A out
    and A coming back, a guest's pickup, guest A's connection dropped (`__net.drop()`): the host keeps the place away
    (still, shielded, no bot), A reconnects by itself on a new relay id into the same place without loading the
    round again and the host follows it walking; pause by a guest and resume by the other, the host's window hidden
    (`__net.hostScreen(true)`: "Waiting for the host's screen", a guest's Resume refused) and back, results on all
    three, Play again from a guest. Round 2, host only: unticking the option takes the host off the teams, guest B
    renamed "Casey" keeps the name, the host takes no place and shows the watching bar, guest A closes its page and
    a paint-bot takes the place after the away timeout (shortened to 4 s with `__net.awayTimeout`), A opens the page
    again and its device token puts it back into the same place where the bot left it; results, and back to the lobby
    (Play again). Round 3, Capture the Flag, host only (`--only flag` runs just the lobby, this round and "The host
    left"): the host picks the mode in its lobby (remembered), both guests see it in the lobby and on the get-ready card
    or HUD, the paint-bots are held still on the host (`__match.holdBots`, else they grab and capture during the slow
    checks), guest A is teleported onto the enemy flag and the host judges the grab from its poses; the host and guest B
    see the flag on A's back (`onBack`), guest B's feed shows the grab, A sees its banner and walks at 0.9; A captures at
    home (1 on every scoreboard), grabs again and is painted out by the host's hook: both guests see the flag dropped
    where the host dropped it, with its timer; A grabs again and goes away (`__net.away(true)`): the host drops it; the
    results show the mode, the flag awards and A's own capture on all three; then "The host left". It
    prints bandwidth, round trip and the host's shot checks. Do not run it alongside `npm run check` or the other
    smoke scripts (memory). Last runs (home Wi-Fi Capture the Flag), training 2v2, rookie: `--only flag --scale 2`
    59 ok, 0 FAIL; the full script at --scale 1 146 ok, 0 FAIL (the walking-bot hit took 32 tries; guests received
    about 2.1 kB/s); an earlier full --scale 1 run failed only that walking-bot hit (0 in 41 tries; the commit before
    this work passed it in 3 tries in one run, and this work's game code with the old script in 5, so it is flaky; the
    flag round's DOM watcher, then installed on every page from the start, was moved into round 3 in case it slowed
    rounds 1 and 2). At --scale 2 rounds 1 and 2 are too slow in SwiftShader to pass reliably: one full run had
    143 ok, 3 FAIL (guest B seeing guest A where it walked, 1.2-1.3 m off; guest B seeing the bot move; the
    walking-bot hit), every flag-round check passing; another failed the walking checks and then guest A's reopened
    page could not reach the relay ("Couldn't reach the game", the rare failure described below), which ended the
    script before round 3. Earlier runs (Step 3b fixes): training 2v2, rookie, --scale 1, guest B at
    `?quality=low`, three runs in a row with every check passed (99 each, about 25 minutes per run), and once more after the
    last small fixes (retries, relay backpressure direction, skill checks, names, the test-hook scan): 99 ok, 0 FAIL; each guest
    received about 1.8-2.1 kB/s and sent about 60 B/s (round trip about 1.7-2 s on localhost, all of it SwiftShader
    frame time, so it says nothing about real Wi-Fi); the hit on a walking bot took 1 to 10 tries. Earlier runs in
    the same round of fixes found real bugs (the host-only round crashing on `roster[-1]`, a guest's bounce pad
    refused when its first bounce arrived with it, the spectator camera inside walls, "next round" shown in the
    lobby) and test problems (the 5-minute round clock running out during the long checks, an empty paint tank, the
    camera turning a frame late at SwiftShader frame rates); one run's guest A did not reconnect when its page was
    opened again (no connection reached the relay; not seen again in the ten later runs that got that far, cause unknown, the script
    now prints the guest's network state if it happens).
  - After online play was added, the full multiplayer script (home Wi-Fi) was run at --scale 1 five times: in two complete
    runs and three cut short, the only failures not caused by stopping it were "guest B paints the bot out" (2 of 4 runs
    that reached it) and once "guest B sees the paint-bot move"; both passed in other runs of the same code, and the hits
    themselves landed every time (a 3-minute limit against bots that keep painting guest B out). The commit before passed
    both in its one run.
  - Step 3c: the touch script's `tilt` case (`--only tilt`, see the script's header; `--url https://localhost:4443`
    with `npm run host -- --testhooks` running, or the dev server) and the multiplayer script's `--secure` option
    (guests on https / wss; guest B plays with `?controls=classic` in every run so its Step 3b checks are unchanged;
    the Step 3a touch cases use `?controls=classic` too). Last runs (Step 3c): tilt case on the https host, training
    2v2 Rookie as Pip at --scale 3: 44 ok, 0 FAIL (an earlier run found a strafe drifting backwards, fixed with
    `TILT.crossTalk`, and three test problems: slow double-tap time stamps, a cascade from it, a walk blocked by a
    bot); touch `--only portrait` (Classic) against the same host: 54 ok, 0 FAIL; multiplayer `--secure`: 102 ok,
    0 FAIL (guests about 1.8 kB/s in, 55 B/s out over wss on localhost). The insecure-page check needs a LAN address
    from `/net-info` (the cloud's was 192.0.2.2). After the Step 3c review fixes (the thumb stick while tilt starts,
    View in Tilt, the host carrying on without its secure port): tilt case 47 ok, 0 FAIL (an earlier run failed "tipping
    the top away walks forward" because the new thumb-stick walk ended at a wall; the script now respawns after it);
    touch `--only portrait` 54 ok, 0 FAIL; multiplayer `--secure` 102 ok, 0 FAIL on the second run. The first run
    failed 21 checks in a cascade: the hit on a walking bot took 24 tries, meanwhile the paint-bot painted guest B out
    again and again and Teal reached the target score of 25, ending the round under the later checks (a test
    weakness, not a code change; nothing in the fixes touches bots or the network) After the final small fixes (stale tilt notes, one touch tracker
    for the round, the auto trigger reset on pause, host port messages): tilt case 47 ok, 0 FAIL.
  - After merging Step 3c into Capture the Flag and the Capture the Flag review fixes: touch `--only portrait`
    (Classic, dev server) 54 ok, 0 FAIL; multiplayer `--only flag --scale 1` 60 ok, 0 FAIL (it now checks that
    guest A teleported home while carrying has the flag dropped by the host, no capture, before the hooks hand it the
    flag on its pad). Not re-run after the merge: the full multiplayer script, `--secure`, the tilt case, the other
    touch cases and a plain Team Splat run. A flag round with Tilt and Thumbs controls was only looked at in
    screenshots (an emulated iPhone 13, portrait and landscape: the compact flag chips, banner and pointer clear of
    the touch buttons and the gear card), not driven by a smoke script; auto-splat in a flag round is covered by the
    unit tests (`fillAutoCandidates`), not run in a browser.
  - Rainbow Park (`--map park`, Step 3b code plus the map and bounce pads): the Team Splat script on park 4v4 Buddy as
    Whiskers, --seconds 40, --scale 1: all 43 checks passed; stuck 0, plan failures 0, rescues 0 for every bot; nav
    grid 7768 reachable nodes in 47 ms. `?stats` at `?quality=medium` in the same headless SwiftShader setup: park
    about 2 fps (415-428 ms a frame, 273-286 draw calls, 565-594k triangles), village about 1 fps (713-718 ms, 252-274
    calls, 757-761k triangles); says nothing about a real phone GPU. After the review fixes (merged with Starlight
    Mall and Step 3c; hollow crawl tubes, new pad rules) one more run: 42 ok, 1 FAIL ("pause freezes bot animation",
    one of the known SwiftShader-flaky checks above); stuck 0, plan failures 0, rescues 0; 7768 nav nodes in 55 ms.
  - Free-for-All: the Team Splat script's `--mode ffa` (`--players 4|6|8`, default 6; it skips the Step 2.5 / 2.6
    look checks) checks the round starting in ffa mode with everyone in a different colour and on their own side, at
    least 8 spots, the HUD (mode line, leaderboard pills, no flag chips), the pause screen, a bot painting out another
    bot and scoring (feed line), the player painting out a bot and scoring (points, leaderboard, the player's pill),
    bots walking, firing and taking gear, bots painting each other out on their own (soft), and the results (podium
    plus the rest, the mode, Most Paint-Outs and Best Dodger, friendly words). The multiplayer script's `--only ffa`
    runs the lobby and a Free-for-All round (see the script's header). Last runs (Free-for-All): `--mode ffa`
    village 6 players Buddy, --seconds 60, --scale 1: 29 ok, 0 FAIL (bots made 10 paint-outs on their own; stuck 0,
    2, 0, 0, 2); park and mall --seconds 40: 29 ok, 0 FAIL each; `--mode flag` park --seconds 40: 36 ok, 0 FAIL (soft:
    no bot carried a flag nearer home); `--mode flag` mall --seconds 40, three runs: the first failed "bots walk"
    (net moves 4, 0, 12, 1, 11, 49, 7 m: defenders stayed near their flag), the second failed "a carrier painted out
    drops the flag at their feet" (the flag did drop there with its timer; the check now prints the carrier and splat
    results), the third passed every check (37); plain Team Splat on mall --seconds 40: the first run stopped at the
    gear checks (every item listed at the start had been taken by bots; the script now reads the items again after
    holding the match), the second 44 ok, 0 FAIL. Multiplayer `--only ffa --scale 1`: 49 ok, 0 FAIL (an earlier run
    failed only the reconnect check, which waited for a status name the session doesn't use; fixed in the script);
    `--only flag --scale 1`: 60 ok, 0 FAIL; touch `--only portrait`: 54 ok, 0 FAIL. Not re-run: the full multiplayer
    script, `--secure`, the tilt case and the other touch cases.
    After the Free-for-All review fixes (sight-ray turns in every mode, seeded starts, rescues, shared pause score,
    palette, podium; the multiplayer `--only ffa` round now also has guest B pause and checks the "Paused by" cards
    show the Free-for-All scores; the flag script holds the bots still from the carrier's drop to the auto-return
    check): `--mode ffa` village 60 s 29 ok, 0 FAIL; `--mode ffa` mall 40 s 29 ok, 0 FAIL; plain Team Splat park 40 s
    44 ok, 0 FAIL; `--mode flag` village 40 s first run 2 FAIL ("the dropped flag stays on the ground while nobody
    touches it" and then "a dropped flag goes home by itself": a teal bot walked into its own dropped flag while the
    player waited to come back), after holding the bots 37 ok, 0 FAIL; multiplayer `--only ffa --scale 1` 55 ok,
    0 FAIL; `--only flag --scale 1` 60 ok, 0 FAIL; touch `--only portrait` 54 ok, 0 FAIL. Screenshots judged by eye:
    an 800x450 Free-for-All round (the feed moved below the leaderboard row, which it overlapped) and an all-zero
    results screen (desktop and iPhone portrait: no podium, everyone listed as sharing 1st). Not re-run: the full
    multiplayer script, `--secure`, the tilt case and the other touch cases.
  - Decision: accepted for now; a browser smoke test that runs automatically in CI is still to come.

## Manual steps ledger

| Step | Where | How to verify |
| --- | --- | --- |
| Windows (the owner's PC, Step 3b): let Node.js accept connections from the home Wi-Fi for `npm run host`. Allow **Private** networks only, never Public | The Windows Security Alert on the first `npm run host` (tick Private, untick Public, Allow access); later: Start menu → "Allow an app through Windows Firewall" → Node.js JavaScript Runtime → Private | With `npm run host` running, a phone on the same Wi-Fi opens the printed address (e.g. `http://192.168.1.23:4173/`) and sees the start screen; `curl http://<that address>/net-info` from another computer returns JSON. Step 3c: the same program rule covers the secure port 4443 (`https://192.168.1.23:4443/` opens too); if the PC uses port rules instead (the owner was given a TCP 4173-only rule on 2026-12-27), add one for TCP 4443 on Private (`netsh advfirewall firewall add rule name="Splat Squad secure" dir=in action=allow protocol=TCP localport=4443 profile=private`, administrator Command Prompt). 4173 and 4443 are the only ports phones need (wss shares 4443) |
| Windows (the owner's PC, Step 3b): keep the game window visible during a round (not minimised, not covered by the Command Prompt) and stop the PC sleeping or locking mid-round | Start → Settings → System → Power & battery (Power & sleep on Windows 10) → Screen and sleep: 30 minutes or Never when plugged in; Settings → Personalisation → Lock screen → Screen saver: off, or untick "On resume, display logon screen" | Start a round, leave the PC alone for longer than a round: the phones never show "Waiting for the host's screen" |
| Each phone or tablet (Step 3c): accept the secure address's one-time certificate warning, and on iPhone / iPad allow Motion & Orientation for tilt | Open the `https://<PC address>:4443/` address `npm run host` prints. iPhone Safari: "This Connection Is Not Private" → Show Details → "visit this website" → Visit Website; Android Chrome: "Your connection is not private" → Advanced → Proceed. With Controls: Tilt, the first tap on Join / Play / Tap to get ready shows "...would like to access Motion & Orientation" → Allow. Again only when the console says "Made a new certificate" | The start screen loads on the https address with no "Tilt needs the secure address" note; in a round, tipping the phone forward walks forward and the small circle bottom left follows the tilt |
| Online play: a Cloudflare account connected to this GitHub repository (once) | `docs/ONLINE.md`, "Setting it up" | The project's Deployments page shows a green deploy of the latest `main`; `https://splat-squad.<name>.workers.dev/net-info` answers `{"online":true,...}` |
| Allow the cloud environment to reach CC0 asset hosts: `api.polyhaven.com`, `dl.polyhaven.org` and `raw.githubusercontent.com` (the character rig's pinned GitHub mirror) (only needed when fetching new assets; committed assets need nothing). `polyhaven.com`, `ambientcg.com` and `kenney.nl` were also allowed for browsing but no script uses them | claude.ai project settings → Cloud environment → Network access → Allowed domains | `curl -sI https://api.polyhaven.com/assets` returns 200 from a cloud session |
