/** World units are metres. Tuned values live here so gameplay tweaks never touch component code. */
export const PHYSICS = {
  gravity: [0, -20, 0] as [number, number, number], // stronger than Earth's for snappy, game-like jumps
  timeStep: 1 / 60,
} as const;

export const PLAYER = {
  eyeHeight: 1.7,
  /** Standing capsule: total height (feet to top of head) and radius. */
  height: 1.8,
  radius: 0.4,
  /** Crouched capsule height and eye height (CS-like: about 70% of standing). */
  crouchHeight: 1.25,
  crouchEyeHeight: 1.15,
  /** How quickly the eye eases between standing and crouched heights (1/s; higher is snappier). */
  eyeHeightDamping: 14,
  /** Falling below this height (out of the map) respawns the player. */
  killY: -50,
  /** Spawns drop the capsule from this far above the spawn point so it never starts inside the floor. */
  spawnLift: 0.05,
  /**
   * The stand-up check tests a standing capsule this much thinner (and raised by as much), so a wall or floor the
   * crouched capsule rests against does not count as blocking. Kept below CHARACTER.offset (the gap the controller
   * leaves), so a real overhang above the head is never missed.
   */
  headroomShrink: 0.01,
} as const;

/** Horizontal speeds (m/s), accelerations (m/s²) and jump timing. */
export const MOVE = {
  walkSpeed: 5.5,
  /** Shift; only while holding forward (W, alone or with a strafe key) and not crouched. */
  sprintSpeed: 8,
  crouchSpeed: 2.6,
  /** On the ground, velocity reaches the target almost at once (~0.1 s from rest to walk speed)... */
  groundAccel: 50,
  /** ...and stops nearly as fast with no keys held (friction). */
  groundDecel: 40,
  /** In the air, input only steers a little (limited air-strafing) and momentum is kept with no keys held. */
  airAccel: 8,
  airDecel: 0,
  /** Peak jump height in metres; the take-off speed follows from gravity. */
  jumpHeight: 1.2,
  /** A jump still works this long after walking off a ledge (s). */
  coyoteTime: 0.1,
  /** A jump pressed this long before landing fires on landing (s). */
  jumpBuffer: 0.12,
  /** Terminal falling speed (m/s). */
  maxFallSpeed: 40,
} as const;

/** Rapier kinematic character controller settings. */
export const CHARACTER = {
  /** Gap the controller keeps between the capsule and the world (m). */
  offset: 0.02,
  /** Steps up to this height are climbed without jumping (map stairs use 0.3 m and 0.35 m risers). */
  stepHeight: 0.4,
  /** A step must be at least this deep to be climbed. */
  stepMinWidth: 0.2,
  /** Stays glued to the floor going down steps and ramps up to this drop (m); as tall as the highest step, so
   *  walking down any climbable stairs stays grounded instead of hopping off each riser. */
  snapToGround: 0.4,
  /** Slopes up to this angle can be walked up; map ramps stay under 35°. */
  maxClimbAngle: (50 * Math.PI) / 180,
  /** Only slopes steeper than this slide the player down. */
  minSlideAngle: (55 * Math.PI) / 180,
  /** Mass used when the player pushes loose props (kg). */
  mass: 80,
} as const;

/** Camera bob while walking, and the small dip on landing. */
export const BOB = {
  /** Bob cycle advance per metre travelled (radians); one cycle (2π) is two footsteps. */
  phasePerMetre: 2.1,
  /** Peak vertical and sideways camera offsets at walk speed (m). */
  vertical: 0.04,
  sideways: 0.03,
  /** Bob strength while crouched, as a fraction of standing. */
  crouchFactor: 0.5,
  /** Bob strength never exceeds this multiple of the walk-speed bob (sprinting bobs a bit more). */
  maxStrength: 1.3,
  /** How quickly the bob fades in and out when starting, stopping, jumping or landing (1/s). */
  fade: 10,
  /** Landing dip: metres of camera drop per m/s of landing speed above `dipMinSpeed`, capped. The camera eases
   *  down toward the dip at `dipDrop` while the dip itself eases back to zero at `dipRecovery` (1/s). */
  dipMinSpeed: 2,
  dipPerSpeed: 0.015,
  maxDip: 0.15,
  dipDrop: 27,
  dipRecovery: 9,
} as const;

/** Per-frame camera smoothing. */
export const CAMERA = {
  /** Render frames longer than this (a background tab, a hitch) count as this long so nothing visual jumps (s). */
  maxFrameDt: 0.1,
  /**
   * Stair smoothing: while grounded, the camera follows the feet up at most as steeply as a ramp of this angle
   * (map ramps stay under 35°, so they are never smoothed). Anything steeper, a riser climbed in one step or the
   * capsule rolling over a step edge, becomes a lag that the camera catches up at `stepRecovery` (1/s) instead of
   * snapping up. The lag never exceeds CHARACTER.stepHeight.
   */
  stepSmoothSlope: (40 * Math.PI) / 180,
  stepRecovery: 18,
} as const;

export const LOOK = {
  /** Radians of rotation per pixel of mouse movement. */
  sensitivity: 0.002,
  /** Just shy of straight up/down so the camera never flips over. */
  maxPitch: Math.PI / 2 - 0.01,
} as const;

/** Splat Squad paint blaster: projectiles, fire rate and the paint tank. */
export const PAINT = {
  /** The player's paint colour (hot pink). Teams pick other colours later. */
  color: '#ff2d95',
  /** Paintball speed leaving the barrel (m/s). Real paintball markers shoot about 90 m/s; slower reads better. */
  muzzleSpeed: 45,
  /** Downward pull on a paintball (m/s²). Real gravity rather than the player's snappy jump gravity, so the arc is gentle. */
  gravity: 9.81,
  /** Shots per second while the trigger is held. */
  fireRate: 6,
  /** Random aim wobble per shot: the largest angle from the crosshair (radians, about 0.7°). */
  spread: 0.012,
  /** Shots in a full paint tank. */
  tankSize: 30,
  /** Seconds to refill the tank (R, or automatically when it runs dry). */
  reloadTime: 1.2,
  /** Paintball radius as drawn (m); the hit test is a thin ray. */
  ballRadius: 0.04,
  /** A paintball that has hit nothing after this long is dropped (s). */
  maxFlightTime: 3,
  /** Paintballs in flight at once (fixed pool, shared by the player and up to 7 bots; Step 2.6 gear fires pellets
   *  and droplets through it too). */
  maxInFlight: 192,
  /** Drawn paintballs glide from the blaster's muzzle onto the true path from the eye over this long (s). */
  muzzleBlend: 0.12,
} as const;

/** Paint splats left on surfaces. */
export const SPLATS = {
  /** Splats kept at once; the oldest is recycled after this (ring buffer). */
  max: 600,
  /** Splat diameter range (m). */
  minSize: 0.38,
  maxSize: 0.78,
  /** Lifted off the surface along its normal (m): clears the decor strips maps lay 1.2 cm over the ground (roads) and never flickers into the wall. */
  surfaceOffset: 0.02,
  /** Splats on drawn model and decor surfaces (trees, rocks, roofs) are decals fitted to the mesh, kept in a ring
   *  of this many (each is its own small geometry, so far fewer than flat splats). */
  maxDecals: 96,
  /** How deep a decal reaches into and out of a bumpy surface, as a fraction of its size. */
  decalDepth: 0.8,
} as const;

/** Paint droplets bursting from a splat or a popped balloon. */
/**
 * Step 3a: paintballs and droplets closer to the camera than `hide` (m) are not drawn, and they grow back to full
 * size by `full` (nearFade.ts). A ball a few centimetres across right in front of the eye would otherwise fill the
 * screen (point-blank splats on a wall fling droplets back at the player). The player's own shots leave the muzzle
 * further away than `full`, so they are unaffected.
 */
export const NEAR_FADE = { hide: 0.25, full: 0.45 } as const;

export const DROPLETS = {
  pool: 320,
  perSplat: 9,
  perPop: 18,
  /** Launch speed range (m/s) and lifetime (s). */
  minSpeed: 1.2,
  maxSpeed: 3.6,
  life: 0.55,
  radius: 0.03,
} as const;

/** Balloon targets and practice buddies. */
export const TARGETS = {
  /** Splats a balloon takes before it pops, and seconds until it floats back. */
  balloonHits: 1,
  balloonRespawn: 4,
  /** Splats a practice buddy takes before it is painted out, and seconds until it comes back. */
  buddyHits: 3,
  buddyRespawn: 3,
  /** Balloon radius (m); drawn slightly taller than wide. */
  balloonRadius: 0.42,
  /** Gentle bobbing: height (m) and speed (radians/s). */
  bobHeight: 0.15,
  bobSpeed: 1.3,
  /** Practice buddy footprint half-width and height (m). */
  buddyHalfWidth: 0.4,
  buddyHeight: 1.7,
  /** How long the crosshair shows a hit marker (s). */
  hitMarkerTime: 0.18,
} as const;

/** The first-person paint blaster (view model). Offsets are in camera space: +x right, +y up, -z forward (m). */
export const BLASTER = {
  offset: [0.25, -0.25, -0.52] as [number, number, number],
  /**
   * Step 3a: the blaster's sideways offset is at most this share of the visible half-width at its depth
   * (viewModel.ts), so on a tall portrait phone it moves in towards the middle and stays fully on screen. On a
   * 16:9 screen the share allows more than offset[0], so desktop is unchanged.
   */
  maxScreenShare: 0.45,
  /** Overall size of the blaster model (1 = as modelled, about 40 cm long). */
  scale: 0.8,
  /** Recoil per shot: how far it slides back (m) and tips up (radians); recovery rate (1/s). */
  recoilBack: 0.05,
  recoilTip: 0.12,
  recoilRecovery: 14,
  /** Lag behind mouse turns: radians of tilt per radian/s of turning, capped; recovery rate (1/s). */
  swayPerTurn: 0.02,
  maxSway: 0.08,
  swayRecovery: 10,
  /** Walking bob (m at walk speed) and its cycle per metre (radians). */
  bob: 0.012,
  bobPerMetre: 2.1,
} as const;

/** Splat Squad Step 2: the two teams' paint colours (pink is the player's team). */
export const TEAM_COLORS = {
  pink: PAINT.color,
  teal: '#14e0c8',
} as const;

/** Team Splat matches. */
export const MATCH = {
  /** First team to this many paint-outs wins. */
  scoreToWin: 25,
  /** Round length (s); the higher score wins when it runs out, equal scores are a tie. */
  duration: 300,
  /** Splats that paint out a bot (the player's number is the start-screen handicap). */
  hitsToOut: 3,
  /** Skill effects (stomp rings, bounce pads) kept showing at once; a new one past this removes the oldest. */
  maxSkillShows: 24,
  /** Handicap choices for the player: 2 (Dad mode), 3, 4 (Kid mode). */
  handicaps: [2, 3, 4] as readonly number[],
  defaultHandicap: 3,
  /** Seconds painted out before coming back at the team base. */
  respawnTime: 3,
  /** Spawn shield after coming back (s): cannot be splatted; ends early when firing. */
  shieldTime: 2,
  /** Team sizes offered on the start screen (the player counts as one of the Pink team). */
  teamSizes: [2, 3, 4] as readonly number[],
  defaultTeamSize: 4,
  /** Lines kept in the splat feed, and how long each one stays on screen (s). */
  feedSize: 5,
  feedTime: 6,
} as const;

/**
 * Capture the Flag (the `'flag'` game mode; rules in match/flagState.ts, flag spots in world/flagPlacement.ts). Each
 * team's flag stands on a base pad at home; walk into the other team's flag to grab it, carry it to your own pad
 * while your own flag is home to capture it. Paint-outs count in the stats but never score.
 */
export const CTF = {
  /** First team to this many captures wins; otherwise the higher count when the clock runs out (equal: a tie). */
  capturesToWin: 3,
  /** Round length (s). */
  duration: 300,
  /** Walk within this distance (m, horizontally; and within `reachHeight` up or down) of a flag to grab or return it. */
  grabRadius: 1.4,
  /** A carrier within this distance (m) of their own flag's home spot captures (while their own flag is home). */
  captureRadius: 2.2,
  reachHeight: 1.8,
  /** A dropped flag nobody touches goes home by itself after this long (s). */
  returnTime: 20,
  /** The carrier walks at this share of their speed, so defenders can catch them. */
  carrierSpeedScale: 0.9,
  /** A dropped flag lands on the nav grid: the nearest walkable node within this many cells of the carrier's feet
   *  (horizontally further than `dropKeep` m away: the flag is moved onto that node); none at all, it goes home. */
  dropRing: 30,
  dropKeep: 1.2,
  /** A carrier whose feet move further than this (m) in one physics step was put somewhere else without being
   *  painted out (a fall out of the map, a stuck bot moved, a guest's frozen page catching up): the flag drops where
   *  they last were. The fastest real move (a pounce or bounce pad, `NET.maxSpeed` 32 m/s) is about 0.5 m a step. */
  jumpDrop: 3,
  /** Map checks: flag spots at least this far apart (m) and this far from every spawn point and pickup spot. */
  minApart: 24,
  fromSpawn: 6,
  fromPickup: 2,
  /** A spawn point this far (m) or more above or below a flag spot is on another floor: `fromSpawn` does not apply
   *  (Starlight Mall's flags stand on the floor above their team's spawns). */
  otherFloor: 2.5,
  /** A derived flag spot (no `map.flags`) starts from the centre of the team's spawns moved this far (m) towards the
   *  other team's, so a grab isn't made among defenders just back with spawn shields (flagPlacement.ts). */
  deriveInward: 6,
  /** Drawn base pad radius (m) and the flag's pole height (m). */
  padRadius: 1.25,
  poleHeight: 2.3,
  /** Bots in flag mode (botFlag.ts): defenders hold spots this far (m) from their flag towards the enemy; anyone
   *  within `chaseRange` m of the enemy carrier chases it (defenders always); anyone within `returnRange` m of their
   *  own dropped flag runs to return it (defenders always); goals that move further than `replan` m get a new path. */
  defendDistance: 7,
  chaseRange: 22,
  returnRange: 30,
  /** Slack (m) on `chaseRange` and `returnRange` for a bot already on that errand (no flipping at the edge). */
  goalHysteresis: 3,
  replan: 2.5,
  /** Attackers first go through their lane point when the enemy flag is further than this (m), so they come by
   *  different routes. */
  laneFirst: 30,
} as const;

/**
 * Free-for-All (the `'ffa'` game mode): no teams, everyone can splat everyone else, a paint-out scores 1 point for
 * the shooter (matchState.ts). Spawn spots are `map.ffaSpawns` or derived from the nav grid (world/ffaSpawns.ts).
 */
export const FFA = {
  /** First to this many points (paint-outs) wins; otherwise the highest score when the clock runs out (equal top
   *  scores share first place). */
  scoreToWin: 10,
  /** Round length (s). */
  duration: 300,
  /** Players in all (the player plus bots) offered on the start screen; the most a home Wi-Fi round fills up to. */
  sizes: [4, 6, 8] as readonly number[],
  defaultSize: 6,
  maxSize: 8,
  /**
   * Everyone's own paint colour by place index (`paintColorOf`, match/teams.ts), so every device agrees with no
   * network data: bright, clearly different, told apart by lightness too (colour-blind aware), Pink and Teal first.
   * No white or grey: the bots' shells are off-white, and pale splats vanish on light floors. The names show beside
   * each person in the home Wi-Fi lobby (for anyone who can't tell two colours apart).
   */
  colors: ['#ff2d95', '#14e0c8', '#ffd21f', '#8b5cf6', '#ff7a1a', '#2f6bff', '#8ee000', '#d77bff'] as readonly string[],
  colorNames: ['Pink', 'Teal', 'Yellow', 'Purple', 'Orange', 'Blue', 'Lime', 'Lilac'] as readonly string[],
  /** Spawn spots: at least `minSpawns`, each `spawnApart` m (flat) from every other, `fromPickup` m from pickups and
   *  `fromFlag` m from flag pads on the same floor (within `sameFloor` m up or down), and at least half of them
   *  `fromBase` m from every team spawn (ffaSpawns.ts). Derived spots aim for `deriveCount`. */
  minSpawns: 8,
  spawnApart: 8,
  fromPickup: 3,
  fromFlag: 4,
  fromBase: 10,
  sameFloor: 2,
  deriveCount: 12,
  /** Bots never hang about this close to a spawn spot (m): roam points and goals are kept out of it. */
  spawnKeepOut: 4,
  /** Roam points spread over the map for bots (farthest-point sampled from the nav grid), and the lanes among them. */
  roamPoints: 16,
  lanes: 5,
} as const;

/**
 * What the host (or the one-device player) may pick for a round (match/roundSettings.ts): the length in seconds and the
 * score to win, 0 for "no limit" / "no target" (never both). A round's settings from another device are kept inside
 * `minTime`..`maxTime` and 1..`maxScore`. Hide-and-Seek has a time to hide, a time to seek and how many seekers.
 */
export const ROUND_OPTIONS = {
  times: [120, 180, 300, 480, 600, 900, 0] as readonly number[],
  paintOuts: [5, 10, 15, 25, 40, 0] as readonly number[],
  captures: [1, 3, 5, 7, 0] as readonly number[],
  seekTimes: [120, 180, 300, 480] as readonly number[],
  hideTimes: [15, 30, 45, 60] as readonly number[],
  seekers: [1, 2, 3] as readonly number[],
  minTime: 20,
  /** The longest a round can be set to; online also what "No limit" comes to. */
  maxTime: 1800,
  minHide: 5,
  maxHide: 120,
  maxScore: 200,
} as const;

/** Hide-and-Seek (the `'hide'` game mode; rules in match/hideState.ts, bots in bots/hideBots.ts). */
export const HIDE = {
  /** Defaults: seconds to hide, seconds to seek, seekers. */
  hideTime: 30,
  seekTime: 180,
  seekers: 1,
  /** The "Found!" moment before someone found plays on as a seeker (s). */
  foundTime: 2.5,
  /** The seekers' paint: a small tank that refills slowly and a calmer rate, so spraying every corner costs time. */
  tankSize: 8,
  reloadTime: 3,
  rateShare: 0.6,
  /** Hiders make a small noise: the first `noiseFirst` s or more into the seeking (spread by place), then every
   *  `noiseEvery` s, more and more often, down to every `noiseLate` s at the end (give or take `noiseJitter`). In the last
   *  `pingShare` of the time (at least `pingLast` s) it also shows the seekers a short ping. */
  noiseFirst: 14,
  noiseEvery: 22,
  noiseLate: 10,
  noiseJitter: 2,
  pingShare: 1 / 3,
  pingLast: 30,
  pingTime: 1.8,
  /** Down in a map's tunnels: a noise (with a ping) this often (s), heard through the ground, and after `belowTime` s of
   *  seeking time in one go down there the tunnels give the hider away: found. A warning comes `belowWarn` s before;
   *  `belowGrace` s up in the open starts the count over. */
  belowEvery: 7,
  belowTime: 45,
  belowWarn: 15,
  belowGrace: 4,
  /** The only seeker's device is gone: a paint-bot takes over after this long (s) instead of `NET.awayTimeout`. */
  loneSeekerAway: 8,
  /** A close call: a seeker came within `closeIn` m of a hider and went `closeOut` m away without finding them. */
  closeIn: 4,
  closeOut: 8,
  /** Hiders never start within this distance of the seekers' start (m), when the map has other spots. */
  startApart: 14,
  /** Someone found plays on from the nearest walkable spot within this many cells and `foundRise` m of height. */
  foundRing: 3,
  foundRise: 1.2,
  /** How long the role banner stays (s). */
  bannerTime: 4,
  /** Hiding spots for bots: how many, how far apart (m), how far a node looks each way (cells), nodes scored a step. */
  spots: 48,
  spotApart: 5,
  spotLook: 12,
  nodesPerStep: 500,
  /** More places for seeker bots to check, spread over the whole map. */
  roamPoints: 24,
  /** Seeker bots: a place within `checkRadius` m counts as checked. */
  checkRadius: 3.5,
  /** ...and one walking this close (m) to a ball pit looks into it. */
  pitGlance: 2,
  /** Hider bots: a seeker within `alertRange` m worries them; they move on only after `calmTime` s in a spot. */
  alertRange: 11,
  calmTime: 6,
  /**
   * Per bot level. Seekers: how far they notice anyone (m), seconds of clear sight it takes (more for someone far or
   * keeping still), how far they hear noises (m), how often they follow one, how far off they guess it (m), seconds
   * spent looking round at each place. Hiders: the share of the best spots they pick among (smaller is choosier),
   * seconds to react when spotted, chance a second to slip away while a seeker nearby looks elsewhere.
   */
  /** The levels below are for a map `botsSize` m across; on a smaller one everyone is close by, so seeker bots take longer to
   *  notice (by the ratio to the power of `smallMap`) and follow fewer noises. */
  botsSize: 100,
  smallMap: 1.3,
  /** Maps whose rounds came out one-sided all the same (offline model): how much more easily than elsewhere seeker bots notice there. */
  mapEase: { mall: 0.75, training: 1.15 } as Record<string, number>,
  bots: {
    rookie: { view: 14, notice: 1.1, hear: 28, follow: 0.6, hearError: 7, lookTime: 3, spotShare: 1, react: 1.4, slip: 0.02 },
    buddy: { view: 17, notice: 1.08, hear: 28, follow: 0.6, hearError: 6, lookTime: 2.6, spotShare: 0.6, react: 0.8, slip: 0.08 },
    tricky: { view: 19, notice: 1.06, hear: 32, follow: 0.62, hearError: 5, lookTime: 2.3, spotShare: 0.35, react: 0.4, slip: 0.2 },
  },
} as const;

/** Paint-bots: body, movement and thinking. Per-level numbers are in BOT_LEVELS. */
export const BOTS = {
  /** Capsule radius and total height (m) of a medium bot: a little slimmer and shorter than the player (a chunky
   *  big-headed toy). The drawn bot, hat included, is scaled to fill exactly this height (characterRigs.ts). */
  radius: 0.35,
  height: 1.6,
  /** Eye height (m): the middle of the visor, where line-of-sight rays start. */
  eyeHeight: 1.26,
  /** Where the toy blaster's paint leaves, in the bot's frame: right, up, forward (m); matches the drawn blaster
   *  in the aim pose (looks.test.ts checks it). */
  muzzle: [0.2, 1.03, 0.57] as [number, number, number],
  /** Share of the target's current body height (feet to top; crouching and sliding lower it) a bot aims at and
   *  checks line of sight to: about the chest. */
  aimShare: 0.6,
  /** Decisions per second (target choice, goals); movement and aim still run every physics step. */
  thinkRate: 10,
  /** Ground acceleration (m/s²): how quickly a bot reaches its speed or turns a corner. */
  accel: 30,
  /** A waypoint counts as reached within this horizontal distance (m). */
  waypointReach: 0.55,
  /** Stuck: less than `stuckDistance` (m) of progress in `stuckTime` (s) while trying to move. */
  stuckTime: 3,
  stuckDistance: 1,
  /** Path requests served per physics step (the rest wait for the next step). */
  pathsPerStep: 1,
  /** Every goal (push, chase, approach, flank) stays at least this far from the enemy spawns (m), so nobody camps
   *  a spawn. */
  spawnKeepOut: 16,
  /** Lanes: points across the map's middle that pushes run through. */
  lanes: 5,
  /** Paint left at which a bot refills when nobody is in sight. */
  lowPaint: 8,
  /** Keeps this far from an enemy while trading paint (m); closer and it backs off. */
  minRange: 6,
  /** Chases a lost target to where it was last seen for this long (s). */
  chaseTime: 4,
  /** How fast a bot turns to face where it aims, looks or walks (radians/s). */
  turnRate: 7,
  /** Most waypoints a smoothed path keeps, and the longest raw A* path (nodes) a plan can return. */
  maxWaypoints: 96,
  maxPathNodes: 4096,
  /** How far (in grid cells) a bot's feet and its goal are snapped to the nearest walkable node when planning. */
  planStartRing: 6,
  planGoalRing: 8,
  /** Share of its speed a bot strafes or backs off at while trading paint. */
  strafeSpeed: 0.55,
  /** After getting stuck (or failing to plan), it walks a random way for this long (s) before trying again. */
  unstickTime: 0.6,
  /** Plans failed in a row before that random walk, and before it is moved to the nearest walkable spot
   *  (searched out to `rescueRing` cells; failing that, back to its team's base). */
  unstickAfterFails: 2,
  rescueAfterFails: 5,
  rescueRing: 30,
  /** Fires only when facing within this angle (radians) of where it wants to aim. */
  fireAlign: 0.3,
  /** Faces the way it walks above this speed (m/s), when it has nothing to aim at or look at. */
  faceMoveSpeed: 0.6,
  /** Line-of-sight rays (each can cost ~0.5 ms in a software renderer): at most this many per think and per physics
   *  step (all bots). A pair checked less than `sightRefresh` s ago waits; the current target goes first, then the
   *  stalest pairs take turns. Past the caps a bot reuses its last answer for that enemy while younger than
   *  `sightReuse` s. With four enemies in view each pair is still checked about twice a second, the target five times. */
  sightRaysPerThink: 1,
  sightRaysPerStep: 2,
  /** No more sight rays in a step once they have taken this long (ms): one ray past dense trees can cost ~2 ms. */
  sightBudgetMs: 0.75,
  sightRefresh: 0.15,
  sightReuse: 0.7,
} as const;

/** How a bot's brain (botBrain.ts) decides; the per-level differences are in BOT_LEVELS. */
export const BRAIN = {
  /** Switch to another visible enemy only when it is closer than this share of the current target's distance. */
  switchTargetRatio: 0.5,
  /** Flank a target farther than `flankMinRange` (m): head `flankAlong` of the way there and `flankOffset` m aside. */
  flankMinRange: 14,
  flankAlong: 0.6,
  flankOffset: 8,
  /** A flank counts as walked within this distance (m) of its point. */
  flankReach: 2,
  /** A fresh aim error is drawn every `wobbleMin` + up to `wobbleRandom` seconds; pitch error is this share of yaw's. */
  wobbleMin: 0.35,
  wobbleRandom: 0.4,
  pitchErrorShare: 0.6,
  /** Refilling with someone in sight: back off this far (m) towards home. */
  retreatDistance: 6,
  /** Beyond this share of its view range a seen enemy is approached; within it the bot holds and trades paint. */
  holdRangeShare: 0.6,
  /** A new approach path only once the target has moved this far (m) from the last one. */
  reapproachDistance: 4,
  /** Chance (times the level's strafe chance) per decision of standing still again while trading paint. */
  strafeStopShare: 0.5,
  /** After a splat from out of view: aware all round, and turned towards it, for this long (s). */
  awareTime: 1.5,
  /** Free-for-All: a bot waiting at a roam point watches where it last saw a rival, for this long (s); after that the
   *  middle of the map (there is no enemy side to watch). */
  ffaWatchMemory: 8,
  /** Goals count as reached within this distance (m); a chase ends within `chaseReach`. */
  arriveRadius: 2,
  chaseReach: 1.5,
  /** Capture the Flag: a flag goal (grab, return, carry home) counts as reached only this close (m). */
  flagArrive: 0.5,
  /** Seconds held at a guard spot (min + random) and at a push point on the enemy half. */
  guardHoldMin: 3,
  guardHoldRandom: 4,
  attackHoldMin: 1,
  attackHoldRandom: 2,
  /** Chance at a push point of roaming to another one on the enemy half instead of a new lane. */
  roamChance: 0.55,
} as const;

/**
 * Where a team's bots go (botGoals.ts), as fractions of the way from their base to the enemy's: lanes across the
 * middle, push points on the enemy half, guard spots on their own half. Lanes spread `laneReach` of the map's size
 * either side of the centre line.
 */
export const BOT_GOALS = {
  laneReach: 0.38,
  laneAt: 0.5,
  /** Two push points per lane: [along, share of the lane's sideways offset]. */
  attackAt: [
    [0.68, 1],
    [0.8, 0.7],
  ] as const,
  guardAt: [
    [0.22, 0.8],
    [0.33, 1],
  ] as const,
  /** Small maps shrink the spawn keep-out to this share of the base-to-base distance. */
  keepOutShare: 0.3,
  /** Grid cells searched when snapping a goal point to the nav grid. */
  snapRing: 8,
} as const;

/**
 * How each bot level plays. Rookie must be beatable by a 9-year-old: slow to react, misses a lot, slow on its feet,
 * shoots at half the player's rate and never flanks.
 */
export const BOT_LEVELS = {
  rookie: {
    label: 'Rookie',
    /** Seconds from first seeing someone to the first shot. */
    reaction: 1.1,
    /** Aim wobble: the largest angle off target per shot (radians). */
    aimError: 0.11,
    /** Share of the player's fire rate. */
    fireFraction: 0.4,
    /** Walking speed (m/s; the player walks 5.5). */
    speed: 3.4,
    /** Chance per decision of switching strafe direction while trading paint, and of flanking a far target. */
    strafeChance: 0.06,
    flankChance: 0,
    /** How much of a moving target's motion it leads (0 = aims where you are, 1 = perfect lead). */
    lead: 0.15,
    /** Sight: range (m) and half-angle of the view cone (radians). */
    viewRange: 26,
    viewCone: 0.95,
    /** Chance to play guard (hold a spot on its own half) instead of pushing. */
    guardChance: 0.15,
    /** Step 2.6 gear: goes for gear lying within `gearRadius` m when nothing is in sight, deciding on each item with
     *  chance `gearChance` (Rookie rarely bothers); per decision, chance to throw a balloon at someone in view, and
     *  whether it lobs them over cover at someone just lost from view; chance to drop a mine while holding a spot or
     *  to open a shield right after being splatted; how near (m) it notices a mine; whether it paints down enemy
     *  shields and mines. */
    gearRadius: 9,
    gearChance: 0.12,
    throwChance: 0.04,
    lobs: false,
    mineChance: 0.03,
    shieldChance: 0.2,
    mineSight: 5,
    shootsGear: false,
  },
  buddy: {
    label: 'Buddy',
    reaction: 0.6,
    aimError: 0.06,
    fireFraction: 0.6,
    speed: 4.4,
    strafeChance: 0.15,
    flankChance: 0.25,
    lead: 0.5,
    viewRange: 34,
    viewCone: 1.1,
    guardChance: 0.25,
    gearRadius: 16,
    gearChance: 0.6,
    throwChance: 0.08,
    lobs: true,
    mineChance: 0.06,
    shieldChance: 0.5,
    mineSight: 9,
    shootsGear: true,
  },
  tricky: {
    label: 'Tricky',
    reaction: 0.32,
    aimError: 0.03,
    fireFraction: 0.8,
    speed: 5.2,
    strafeChance: 0.3,
    flankChance: 0.5,
    lead: 0.85,
    viewRange: 42,
    viewCone: 1.25,
    guardChance: 0.3,
    gearRadius: 24,
    gearChance: 0.9,
    throwChance: 0.12,
    lobs: true,
    mineChance: 0.1,
    shieldChance: 0.8,
    mineSight: 12,
    shootsGear: true,
  },
} as const;

export type BotLevelId = keyof typeof BOT_LEVELS;
export type BotLevel = (typeof BOT_LEVELS)[BotLevelId];

/** Bot navigation grid, built from the map's solids when a Team Splat map loads. */
export const NAV = {
  /** Cell size (m). */
  cell: 1,
  /** A cell is walkable when a column this far around its centre is clear of colliders (m). */
  clearance: 0.3,
  /** Column checked for headroom: from this far above the floor (anything lower is stepped over)... */
  stepClear: 0.45,
  /** ...up to this height (m). */
  headroom: 1.75,
  /** Floors stacked in one cell (ground under a deck, the deck, a roof) at most. */
  maxLayers: 4,
  /** A* gives up after expanding this many nodes. */
  maxExpansions: 30000,
} as const;

/**
 * Map bounce pads (map.bouncePads, trampolines set into the ground): the pure rules are in world/bouncePadRules.ts.
 * Launch heights stay low enough that the take-off speed, with a full sprint across, is under the host's pose limit
 * (NET.maxSpeed).
 */
export const BOUNCE_PADS = {
  /** Feet count as on a pad from this far below its top to `above` over it (m), like Bloop's pad. */
  below: 0.1,
  above: 0.35,
  /** Allowed pad radius (m) and launch (peak height of the feet above the pad, m) in map data. */
  minRadius: 0.6,
  maxRadius: 3,
  minLaunch: 1.5,
  maxLaunch: 9,
  /** The tallest body that bounces (m, Big Bonk is 2.0): the space over a pad up to launch + this is kept clear. */
  bodyHeight: 2.1,
  /** A pad's whole rim stays this far inside the playable area (m). */
  edgeMargin: 0.5,
  /** The ground under the pad's centre and at `rimSamples` points round its rim must be within this of its height (m). */
  groundTolerance: 0.05,
  rimSamples: 12,
  /** Space kept between a pad's rim and spawns, pickups, flags, targets, other pads and elevator shafts (m). */
  clearance: 1,
} as const;

/** Moving platforms (map.movers, glass elevators): riding rules, the clock, landing gates and the map checks' ranges. */
export const MOVERS = {
  /** Movers a map may have (each is a few kinematic bodies and draws). */
  max: 4,
  /** Feet within this of the floor's top count as standing on it (the controller keeps a 2 cm gap) (m). */
  standBelow: 0.05,
  standAbove: 0.12,
  /** Rising faster than this (m/s) is a jump: the cabin does not hold the player down. */
  jumpVy: 0.5,
  /** Extra clearance when nudging someone out of the column's way, or out of a stopped cabin (m). */
  nudgeGap: 0.03,
  /** A landing's gate stays shut while the cabin floor is further than this from that landing (m). */
  gateOpen: 0.3,
  /** Clock: the runtime's own time is pulled this share of the way to the match clock each step... */
  clockPull: 0.1,
  /** ...snaps to it when further apart than this (s)... */
  clockSnap: 0.5,
  /** ...and stands still once the match clock has not moved for this long (paused) (s). */
  clockHold: 0.15,
  /** Map check ranges: footprint size each way (m), stop spacing (m), wait (s), speed (m/s), wall height (m). */
  minSize: 1,
  maxSize: 8,
  minStopGap: 2.5,
  minWait: 1,
  maxWait: 30,
  maxSpeed: 3,
  minWallHeight: 0.5,
  maxWallHeight: 4,
  /** Spawns, pickups, targets and flags keep this far from a shaft (m). */
  clearance: 0.6,
  /** Default height of the drawn cabin walls (m). */
  wallHeight: 2.6,
  /**
   * Depth (m) of the cabin floor's top slab, the part only the player's controller skips (MOVER_FLOOR_GROUPS in
   * paintGroups.ts). Deeper than CHARACTER.snapToGround and stepHeight, so the controller never snaps or steps onto
   * the solid column below it while the carry holds the feet on the floor (a unit test keeps it so).
   */
  floorSlab: 0.5,
  /** Headroom checked above the top stop's floor (m): a tall character standing in the cabin, plus a jump's start. */
  headroom: 2.2,
  /** The shaft volume starts this far above the lowest stop, so the floor the cabin rests on is not "in" it (m). */
  shaftFloorGap: 0.02,
  /** Landing gate panels: how far outside the footprint they stand and how thick they are (m). */
  gateOut: 0.08,
  gateThick: 0.04,
  /** Map check: decor reaching this far below the shaft's bottom counts as in it (a floor tile in the shaft) (m)... */
  decorBelow: 0.05,
  /** ...a stop needs walkable floor this far outside an open side (m)... */
  landingProbe: 0.5,
  /** ...level with the stop within this (m). */
  landingLevel: 0.05,
} as const;

/** Escalators (map.detail.escalators): the steps as drawn and how they carry people (world/escalatorRide.ts). */
export const ESCALATOR = {
  /** Speed of the steps and handrails along the floor (m/s); at the mall's 33 degrees that is 1.19 m/s up the slope.
   *  One number for drawing and carrying, so feet stay on the step they stand on. Crouch-walking (2.6) still beats it. */
  speed: 1,
  /** How fast someone who steps on takes up the steps' speed, and how fast they stop once off the end (m/s²): rolling on
   *  for about 0.4 m, clear of the comb plate and of whoever comes next. */
  grip: 12,
  glide: 1.2,
  /** Feet this far under and over the ramp line count as on the steps (m): a wide character's round foot hovers 0.13. */
  below: 0.15,
  above: 0.35,
  /** The most time one physics step may carry somebody for (s): a corrected clock never throws anyone. */
  maxCarry: 1 / 15,
  /** A path against the steps counts as this much longer for the bots. */
  againstCost: 1.45,
  /** Held up by somebody standing in the way for this long (s), a rider goes through them, until clear of them again. */
  patience: 0.8,
  /** Round the ends (m): people already inside one another there may walk apart. */
  mingle: 5,
  /** Mines, shields and Bloop's pad stay this far from the ends of the steps (m). */
  gearGap: 0.3,
} as const;

/** Step 2.5 character skills (E): effect strengths. Cooldowns and durations are in characters.ts (SKILLS). */
export const SKILL_TUNING = {
  /** Pounce: forward and upward launch speed (m/s). */
  pounceForward: 11,
  pounceUp: 6,
  /** Ground Stomp: reach (m), push speed at the centre (m/s, falling off to nothing at the edge), upward pop (m/s)
   *  and how long the people it reaches stay off balance (s, can't fire, at the centre). */
  stompRadius: 7,
  stompPush: 9,
  stompPop: 4,
  stompStun: 1.2,
  /** Ground Stomp only reaches people standing within this height of the stomper (m): not up on a roof or below. */
  stompHeight: 1.5,
  /** Super Jump: take-off speed (m/s) and gravity share while the propeller hovers on the way down. */
  superJumpSpeed: 13,
  hoverGravity: 0.25,
  /** Bubble Shield: seconds of shield (paint bounces off; firing pops it). */
  shieldTime: 3,
  /** Overclock: fire-rate multiplier while it lasts. */
  overclockBoost: 1.8,
  /** Bounce Pad: pad radius (m), launch speed (m/s) and seconds it stays. */
  padRadius: 0.9,
  padLaunch: 15,
  /** Belly Slide: speed (m/s) at the start, easing to `slideEnd` by the end. */
  slideSpeed: 12,
  slideEnd: 6,
} as const;

/**
 * Step 2.5 character animation (characters/CharacterRig.ts). Clip speeds were measured from the clips' planted feet
 * (ground speed at model scale 1), and the phases are where each loop has its left foot furthest forward, so blended
 * clips step together. A character's speeds scale with its model scale.
 */
export const ANIM = {
  walkSpeed: 1.0,
  jogSpeed: 5.0,
  sprintSpeed: 6.5,
  crouchWalkSpeed: 0.6,
  walkPhase: 0,
  jogPhase: 0.975,
  sprintPhase: 0.875,
  crouchPhase: 0,
  /** Locomotion clips never play faster than this (beyond it the feet would blur; a little slide is kinder). */
  maxTimeScale: 2.2,
  /** How fast the standing loops' weights change (1/s): setting off, stopping and turning on the spot never pop. */
  gaitFade: 14,
  /** How fast state weights (crouch, air, aim, landing) ease (1/s). */
  fade: 12,
  /** Below this speed (m/s) a character stands; the body then turns in place to follow the aim once it is more than
   *  `turnStart` off (radians), at `turnRate` rad/s, shuffling its feet, until within `turnStop`. */
  standSpeed: 0.25,
  turnStart: 0.8,
  turnStop: 0.08,
  turnRate: 7,
  /** Moving sideways the hips turn towards the walk direction by up to this much (radians) while the chest keeps
   *  facing the aim; walking backwards plays the loop in reverse. */
  maxHipTwist: 1.0,
  /** While moving the lower body eases round to the aim (1/s) at up to this speed (rad/s); the hips' sideways twist
   *  changes at up to `twistRate`. The chest is never drawn more than `maxChestTurn` off the hips: past that the
   *  lower body is pulled round with it. */
  followEase: 12,
  followRate: 10,
  twistRate: 7,
  maxChestTurn: 0.85,
  /** Moving further than this in one frame (m) is a teleport: the whole body faces the aim at once. */
  snapJump: 3,
  /** Head look-at limits (radians) and how much of the turn the neck takes (the head takes the rest). */
  lookYaw: 0.7,
  lookPitch: 0.6,
  lookNeckShare: 0.4,
  /** Recoil kick per shot (upper-body lean back, radians) and its recovery (1/s). */
  recoilKick: 0.12,
  recoilRecovery: 16,
  /** Hit reaction: spine/head sway spring (stiffness 1/s², damping 1/s), the kick per splat (rad/s) and the stagger
   *  push (m/s) a splat gives a bot. */
  swayStiffness: 90,
  swayDamping: 9,
  hitKick: 5.5,
  staggerPush: 1.6,
  /** Beyond these distances from the camera (m) characters skip foot planting, look-at and spring bones, and update
   *  their animation every 2nd / 4th frame. */
  detailDistance: 28,
  halfRateDistance: 40,
  quarterRateDistance: 70,
} as const;

/**
 * How finely characters are drawn, per graphics tier (characters/surfaces.ts): fur layers above the skin (0: the fur
 * is only painted on), and whether surface patterns are blended over three directions (else the nearest one).
 * Beyond `furDistance` (m) from the camera fur layers are not drawn.
 */
export const CHARACTER_DETAIL = {
  high: { shells: 6, blend: true, furDistance: 22 },
  medium: { shells: 3, blend: false, furDistance: 12 },
  low: { shells: 0, blend: false, furDistance: 0 },
} as const;

/** Spring bones: ears, tails, antennas, hats, propellers (characters/springs.ts). */
export const SPRING = {
  /** Default stiffness (1/s²) and damping (1/s); each attachment may override them. */
  stiffness: 120,
  damping: 8,
  /** Radians of lean per m/s² of the parent's acceleration, and the most it may lean. */
  gain: 0.018,
  maxAngle: 0.9,
} as const;

/** Painted out: floppy Rapier ragdolls (characters/ragdoll.ts, ragdollState.ts). */
export const RAGDOLL = {
  /** At most this many ragdolls at once; anyone painted out beyond that plays the animated flop instead. */
  cap: 4,
  /** Seconds of tumbling before the get-up blend, and how long the blend takes (together under MATCH.respawnTime). */
  tumbleTime: 2.1,
  getUpTime: 0.7,
  /** Push from the paintball that did it (m/s at the chest) and the upward pop (m/s). */
  hitPush: 5,
  hitPop: 2.5,
  /** Body damping so limbs flop rather than flail. */
  linearDamping: 0.6,
  angularDamping: 2.5,
  /** Bend limits of knees and elbows (radians). */
  kneeMax: 2.3,
  elbowMax: 2.4,
  /** A ragdoll that falls this far (m) below the feet it started from is ended at once (a safety net). */
  maxDrop: 3,
  /** Fastest any part may move (m/s): clamps a solver hiccup instead of letting a limb fly off. */
  maxSpeed: 12,
} as const;

/** Third-person camera (V): behind and above the character, pulled in when a wall is in the way. */
export const THIRD_PERSON = {
  distance: 2.9,
  /** Height above the character's eye and sideways shift to the right (over the shoulder), in metres. */
  height: 0.35,
  shoulder: 0.55,
  /** Keeps this far in front of anything the camera ray hits (m), and never closer than `minDistance`. */
  margin: 0.25,
  minDistance: 0.8,
  /** How fast the distance eases back out after a wall (1/s). */
  recover: 6,
} as const;

/** Bot body family (Step 2.5): three sizes, applied to the capsule (hit area), the drawn body and the speed. */
export const BOT_SIZES = {
  small: { scale: 0.86, speed: 1.06 },
  medium: { scale: 1, speed: 1 },
  large: { scale: 1.09, speed: 0.93 },
} as const;

/**
 * Step 2.6 gear: pickups, drops and respawns, the gear people carry, and the effects of the extra-slot items. Each
 * item's own numbers (fire rate, paint, spread, splash...) are in the balance-tested table in gear/gearDefs.ts.
 */
export const GEAR = {
  /** Walk within this distance (m, horizontally; and within `pickupHeight` up or down) of an item to take it. */
  pickupRadius: 1.15,
  pickupHeight: 1.6,
  /** Step 3b: a guest's swap request (F) waits this long (s) for its body on the host to reach the item. */
  swapLatch: 1,
  /** Bots on the way to an item count as there only this close (m), well inside `pickupRadius`. */
  botPickupArrive: 0.5,
  /** After dropping or swapping an item away, the same person can't take that item back for this long (s). */
  regrabLock: 1.5,
  /** Dropped gear (painted out, or swapped with F) lies there this long (s), then goes back to a random free spot. */
  dropLife: 20,
  /** Used-up items (an empty blaster, the last balloon or mine, a used shield) come back at a random free spot after this long (s). */
  respawnDelay: 12,
  /** A new item never appears at a spot with someone within this distance (m), unless every spot has someone near. */
  spotClearance: 6,
  /** How many of each pickup item are in the arena at once (resting, held, dropped or waiting to come back). */
  counts: { bloopPump: 1, rapidSplatter: 1, hoseSprayer: 1, longDrip: 1, waterBalloons: 2, splatMine: 1, popShield: 1 } as Record<string, number>,
  /** Pickup spots needed beyond the item count, so there is always a free one to come back to. */
  spareSpots: 2,
  /** Spots stay this far (m) from every spawn point and from each other. */
  spotFromSpawn: 9,
  spotSpacing: 6,
  /** Drawn pickups: hover height above the pad (m), bob height (m) and speed (rad/s), spin (rad/s). */
  hover: 0.75,
  bob: 0.12,
  bobSpeed: 2.2,
  spin: 1.4,
  /** The Long Drip's zoom while charging: field of view at full charge (degrees; normally 75) and the sway (radians). */
  zoomFov: 50,
  zoomSway: 0.012,
  /** How hard a Hose Sprayer droplet pushes whoever it hits (m/s), and the most push one step can add up to. */
  hosePush: 0.35,
  hosePushMax: 2.2,
  /** Hose Sprayer soak fades by this much per second (a splat's worth), so a light misting wears off. */
  soakDry: 0.35,
  /** Drawn sizes in flight: pellet, rapid, droplet, drip (times the paintball) and a balloon's radius (m). */
  pelletScale: 0.8,
  rapidScale: 0.85,
  dropletScale: 0.7,
  dripScale: 1.4,
  balloonRadius: 0.14,
  /** Mines and shields as paint sees them: a ball (m) round a mine, a slab thickness (m) for a shield. */
  mineRadius: 0.28,
  shieldThickness: 0.16,
  /** A balloon's splash leaves this many splats on the ground round where it lands, sized this much (times normal). */
  splashSplats: 5,
  splashSplatSize: 1.6,
  /** Bots: how often they look for gear and extras (s), and the most mines they remember seeing. */
  botGearEvery: 0.5,
  botMineMemory: 6,
  /** Bots hold a pickup blaster out to this share of its reach (the Long Drip only from `botDripFrom` × its
   *  `bigRange` out, where a full charge counts double). */
  botReachShare: 0.9,
  botDripFrom: 1.5,
  /** Bots throw balloons at someone `botThrowMin`–`botThrowMax` m away, aiming this high (m) above their feet; they
   *  lob one over cover at someone who ducked out of sight between `botLobAfter` and `botLobWithin` s ago. */
  botThrowMin: 6,
  botThrowMax: 16,
  botThrowAimLift: 0.3,
  botLobAfter: 0.3,
  botLobWithin: 3,
  /** Bots top up an item below this share of full, and swap their main blaster for another below this share. */
  botTopUpBelow: 0.5,
  botSwapBelow: 0.25,
  /** A splash's sight line to each person starts this far (m) off the surface it landed on, along its normal. */
  splashLift: 0.15,
  /** A person's body as a splash sees it: radius (m) of the upright capsule. */
  bodyRadius: 0.4,
  /** Gone mines and shields are forgotten once more than this many are listed. */
  pruneAt: 8,
  /** Drawn at once (pooled meshes): mines and shields. Every player and bot may have `maxActive` mines out. */
  drawnMines: 10,
  drawnShields: 6,
  /** Drawn pickups are this many times the size of the held toy. */
  itemScale: 2.2,
  /** A dropped item blinks for its last this-many seconds, and fast for the last `dropBlinkFast`. */
  dropBlink: 5,
  dropBlinkFast: 2,
  /** Droplets per hit by shot kind (ball, pellet, rapid, droplet, drip, balloon, Lucky Glob): small paint splashes less. */
  kindDrops: [DROPLETS.perSplat, 4, 6, 2, DROPLETS.perSplat + 4, DROPLETS.perPop, DROPLETS.perPop - 2] as readonly number[],
  /** A Lucky Glob in flight is drawn this many times a paintball's size. */
  luckyScale: 1.35,
  /** The Paint Popper sputters (a sound and a dribble at the muzzle) this often (s) while the trigger is held as it refills. */
  sputterEvery: 0.22,
} as const;

/**
 * Step 3a touch controls (phones and tablets; `src/input/`, `src/ui/TouchControls.tsx`). Sizes are shares of the
 * short side of the screen, clamped to CSS pixels, so the buttons stay thumb-sized from a small phone to an iPad.
 */
export const TOUCH = {
  /** A new touch in this left share of the screen grabs the floating joystick; anywhere else (off a button) looks. */
  moveZone: 0.45,
  /** Joystick: the knob's full travel (px) from where the thumb landed: share of the short screen side, clamped. */
  stickRadius: { share: 0.15, min: 46, max: 66 },
  /** Share of the travel that counts as no push at all (a resting thumb never creeps). */
  deadZone: 0.16,
  /** Pushed this far out (share of the travel, before the dead zone is taken off) runs (sprint). */
  sprintAt: 0.9,
  /** A push this far forward (stick y, 0..1) counts as "forward" for sprinting, so a sideways push never sprints. */
  sprintForward: 0.35,
  /** Pushing past the travel drags the stick's base along behind the thumb, so turning back is instant. */
  followBase: true,
  /** Look: radians per CSS pixel of drag, sideways (yaw) and up/down (pitch). */
  yawSensitivity: 0.0085,
  pitchSensitivity: 0.0065,
  /** Look smoothing: time constant (s) the view catches up with the finger in; 0 = raw. Kept tiny (no lag feel). */
  lookSmoothing: 0.025,
  /** Dragging the Fire button aims too, at this share of the look sensitivity (0 turns it off). */
  fireDragLook: 0.8,
  /** One touch move bigger than this (px) is a glitch (a touch that jumped), not a drag: ignored. */
  maxStep: 140,
  /** Button sizes (diameter px): share of the short screen side, clamped. */
  fireSize: { share: 0.24, min: 84, max: 124 },
  buttonSize: { share: 0.135, min: 52, max: 74 },
  smallSize: { share: 0.11, min: 46, max: 60 },
  gap: { share: 0.022, min: 8, max: 16 },
  margin: { share: 0.03, min: 12, max: 26 },
  /** Step 3c, Thumbs controls: the classic layout with a smaller Fire button (auto-splat does most of the firing). */
  thumbsFireSize: { share: 0.19, min: 70, max: 100 },
  /** Step 3c, Tilt controls: a smaller, reduced button set (no stick, so the thumbs only look and press). */
  tiltFireSize: { share: 0.17, min: 64, max: 88 },
  tiltButtonSize: { share: 0.12, min: 46, max: 62 },
  tiltSmallSize: { share: 0.1, min: 44, max: 54 },
  /** Two taps on an empty spot within this long (s) and this close (px) re-centre the tilt. */
  doubleTapTime: 0.3,
  doubleTapDistance: 40,
  /** A tap is a touch that lasted at most this long (s) and moved at most `doubleTapDistance` px. */
  tapTime: 0.25,
} as const;

/**
 * Step 3c tilt to move (`src/input/tiltMath.ts`, `tiltInput.ts`): the angle the phone is held at, compared with the
 * neutral angle taken when tilt starts (and on Re-centre or a double tap), steers like the joystick. Angles in degrees.
 */
export const TILT = {
  /** Tilts smaller than this count as no tilt (a resting hand never creeps). */
  deadZone: 4,
  /** Full walking speed at this tilt. */
  maxTilt: 20,
  /** Tipped forward this far runs (sprint; only when mostly forward, like the stick: TOUCH.sprintForward). */
  sprintAt: 27,
  /** Low-pass time constant (s) for the gravity direction: smooths hand shake without feeling laggy. */
  smoothing: 0.06,
  /** After the screen rotates, the stick rests this long (s), then the new holding angle becomes neutral. */
  rotateSettle: 0.5,
  /** Gravity's part in the screen's plane (0..1) needed at the neutral moment to check which way the device reports tilt (`holdingCorrection`): about 24° from flat. */
  correctionLean: 0.4,
  /** No orientation reading this long (s) after tilt starts: fall back to Thumbs with a note. */
  noDataAfter: 2.5,
  /** Readings further apart than this (s) restart the smoothing instead of blending across the gap. */
  maxGap: 0.5,
  /**
   * Rolling a leaning phone sideways also moves gravity a little "backwards" (a second-order effect: about 5° at a
   * 35° roll held at 50°): the forward tilt is reduced by this share of the sideways tilt, so a strafe stays a strafe.
   */
  crossTalk: 0.3,
} as const;

/**
 * Step 3c auto-splat (`src/input/autoSplat.ts`, touch only, on by default in Tilt and Thumbs): while the crosshair is
 * on a visible other-team player or paint-bot in reach of the blaster in hand, the trigger is held for you.
 */
export const AUTO_SPLAT = {
  /** Extra angle (radians) round a target's body that still counts as on it (about 2.3°). */
  cone: 0.04,
  /** Body radius (m) used for the on-target test and the aim point's height share of the body. */
  bodyRadius: 0.42,
  aimHeight: 0.6,
  /** Fires only within this share of the blaster's reach (paint drops and slows near its end). */
  reachShare: 0.85,
  /** Never further than this (m), whatever the blaster. */
  maxRange: 32,
  /** Keeps holding this long (s) after the crosshair slips off (no stutter for spin-up blasters). */
  keepFor: 0.15,
  /** Long Drip: releases at this charge when on target; a charge held off target is let go after `lostGrace` s. */
  releaseAt: 0.98,
  lostGrace: 0.6,
  /** Look turns while the crosshair is on a target are scaled by this (light aim magnetism; 1 = none). */
  magnetSlow: 0.65,
} as const;

export type QualityTier = 'high' | 'medium' | 'low';
export type EffectsLevel = 'full' | 'light' | 'basic' | 'none';

export interface QualitySettings {
  /** Highest device pixel ratio drawn. */
  maxDpr: number;
  effects: EffectsLevel;
  shadowMapSize: number;
  /** Share of scatter and grass instances, and of weather particles. */
  decorDensity: number;
  weather: number;
  /** Physics ragdolls at once. */
  ragdolls: number;
}

/**
 * Step 3a quality tiers (`src/input/quality.ts` picks one). `high` is the desktop look; `medium` is the phone and
 * tablet default; `low` is the lightest. `?quality=high|medium|low` overrides. Effects: `full` = ambient occlusion,
 * bloom, painterly, colour grading, vignette, SMAA; `light` = no ambient occlusion or painterly pass (the two
 * expensive ones); `basic` = colour grading (saturation, AgX tone mapping), vignette and SMAA only, so every tier
 * keeps the same colours and a step down never changes them; `none` = no effect chain at all (only `?lowfx`).
 * `?lowfx` keeps its old meaning (`lowfx` below: no effect chain, the renderer's own ACES tone mapping and
 * anti-aliasing, 2048 shadows, half scatter, grass and weather, no pixel ratio cap) and is never adapted.
 */
export const QUALITY = {
  tiers: {
    high: { maxDpr: 2, effects: 'full', shadowMapSize: 4096, decorDensity: 1, weather: 1, ragdolls: 4 },
    medium: { maxDpr: 1.5, effects: 'light', shadowMapSize: 2048, decorDensity: 0.6, weather: 0.6, ragdolls: 3 },
    low: { maxDpr: 1.25, effects: 'basic', shadowMapSize: 1024, decorDensity: 0.4, weather: 0.4, ragdolls: 2 },
  } satisfies Record<QualityTier, QualitySettings>,
  lowfx: { maxDpr: 2, effects: 'none', shadowMapSize: 2048, decorDensity: 0.5, weather: 0.5, ragdolls: 4 } satisfies QualitySettings,
  touchDefault: 'medium' as QualityTier,
  desktopDefault: 'high' as QualityTier,
  /**
   * Adaptive step-down (only when the tier was picked automatically on a touch device): only while a round is being
   * played (menus, pauses and loading never count, and a new map or round starts over), after `warmup` seconds, if
   * the average frame over `window` seconds stays above `stepDownMs`, drop one tier (and warm up again). Frames
   * longer than `ignoreAbove` (s) are a tab switch or a load hitch, not a slow device: skipped.
   */
  adapt: { warmup: 6, window: 4, stepDownMs: 30, ignoreAbove: 0.5 },
} as const;

/**
 * Detailed map props (map.detail, src/game/world/detail/) by quality tier: `steps`, nearest first, say how finely a
 * group of props is built (2 finest, 0 plain, -1 a bare shell) while the camera is within that many metres of it; the
 * last one is also how far props are drawn at all. Then the picture sheet's size (pixels) and whether the carousel
 * casts a shadow. `closeUp` shortens the first step (m) for busy groups that stand in the long views, by a word in
 * their name (not on high). `buildMs`: how long per frame the props
 * may take to appear: while a round waits for them, on the menus, and during a round.
 */
export const DETAIL = {
  tiers: {
    high: { steps: [{ level: 2, to: 14 }, { level: 1, to: 26 }, { level: 0, to: 60 }], atlas: 2048, shadows: true },
    medium: { steps: [{ level: 1, to: 5.5 }, { level: 0, to: 17 }, { level: -1, to: 34 }], atlas: 1024, shadows: false },
    low: { steps: [{ level: 0, to: 11 }, { level: -1, to: 28 }], atlas: 1024, shadows: false },
  },
  closeUp: { kiosk: 5, carousel: 2 },
  buildMs: { wait: 200, menu: 24, play: 7 },
  /** A round waits for the props' plain versions (sceneGate.ts), but never longer than this (s). */
  readyTimeout: 20,
} as const;

/**
 * Step 3b home Wi-Fi multiplayer (src/net/). One PC runs `npm run host` (a small relay at /net, scripts/host/); the
 * browser that presses "Host a game" runs the whole game (physics, bots, gear, paint hits, the match) and the other
 * devices join as guests. Guests move and fire on their own device straight away and tell the host; the host sends
 * everyone a snapshot of where everybody is and what happened.
 */
export const NET = {
  /** The relay's port (`npm run host`); below 49152 so Windows' dynamic port ranges never claim it. */
  port: 4173,
  /** Step 3c: the secure (https / wss) address `npm run host` serves too, for phones (tilt needs a secure page). */
  securePort: 4443,
  /** WebSocket path on the same port as the game. */
  path: '/net',
  /** Bumped when messages change shape: an old page and a new host refuse each other politely. */
  version: 6,
  /** Everyone in one game, the host included (two teams of four). */
  maxPlayers: 8,
  /** Longest name a player can pick (characters). */
  maxName: 14,
  /** Host → guests: snapshots of everyone (Hz); paint shots and events go out every `eventEvery` physics steps. */
  snapshotRate: 20,
  eventEvery: 2,
  /** Guest → host: its own pose (Hz). */
  poseRate: 30,
  /** Guests draw other players and bots this far behind the newest snapshot (s), so there is always a pair to blend. */
  interpDelay: 0.1,
  /** The host draws and moves guests this far behind their newest pose (s). */
  hostDelay: 0.05,
  /** Past the newest sample, keep moving along the last velocity for at most this long (s), then hold. */
  maxExtrapolate: 0.15,
  /** Two samples further apart than this (s) are a jump (respawn, a frozen tab): snap instead of sliding. */
  maxGap: 0.6,
  /** Samples kept per player or bot. */
  bufferSize: 32,
  /** Sanity limits on a guest's pose as the host applies it: fastest believable move (m/s; pounce, bounce pad, a
   *  stomp knock), and a jump further than `teleport` m is only believed after `teleportGrace` s of asking. */
  maxSpeed: 32,
  teleport: 6,
  teleportGrace: 0.75,
  /** Heartbeats: everyone sends something at least this often (s). A guest that goes quiet for `timeout` s, drops
   *  its connection or hides its page (iPhones freeze hidden pages) is "away": still and shielded in its place for
   *  `awayTimeout` s while its page reconnects by itself; after that a paint-bot plays the place until it is back. */
  heartbeat: 1,
  timeout: 8,
  awayTimeout: 60,
  /** Get-ready countdown once everyone has loaded the map (s); the host starts anyway after `loadTimeout` s. */
  countdown: 3,
  loadTimeout: 25,
  /** A guest whose connection dropped tries again after `reconnectFirst` s, each later try waiting twice as long but
   *  never more than `reconnectMaxEvery` s, until `awayTimeout` s after it was lost (its place is held that long),
   *  then shows "lost". */
  reconnectFirst: 0.5,
  reconnectMaxEvery: 3,
  /** The relay pings every socket this often (s) and drops one that misses two pongs. */
  serverPing: 5,
  /** The relay refuses frames bigger than this (bytes): events are split to stay under it. */
  maxFrame: 65536,
  /** The host's own socket: snapshots are skipped while more than this many bytes wait to go out (events never). */
  backlog: 256 * 1024,
  /** A guest's shot must start within this distance (m) of its body on the host (generous: the body is shown a
   *  moment behind the guest's own view). */
  fireReach: 4,
  /** A guest's shield or stomp request comes again no sooner than the skill's cooldown less this (s; the guest's own
   *  cooldown started at its press, and the network can bunch requests up). */
  skillSlack: 1,
  /** Lag compensation: a guest's shot is judged against where everyone was when that guest saw them, at most this
   *  far back (s); positions are kept for `historySize` physics steps (1.5 s: room for the smoke test, whose
   *  SwiftShader pages answer over a second late, to raise the cap). */
  maxRewind: 0.25,
  historySize: 90,
  /** Fire events arriving while paused count if fired before the pause, with this much clock slack (s). */
  pauseSlack: 0.05,
  /**
   * Online play (docs/ONLINE.md): the internet is slower and bumpier than home Wi-Fi, so everyone is drawn a little
   * further behind and shots are judged further back. The host's page says "still here" every `hostBeat` s, takes the
   * server for gone after `timeout` s of silence, and keeps trying to get back for `hostRetry` s (a little under the
   * server's `hostGrace` in online/onlineRoom.mjs, which holds the room that long). Guests send their pose less often:
   * the free server plan counts messages.
   */
  online: { interpDelay: 0.15, hostDelay: 0.1, maxRewind: 0.4, hostBeat: 2, hostRetry: 80, roomGone: 25, poseRate: 20 },
} as const;

/** Climbable nets and ladders (map.climbs, world/climb.ts): push towards one to go up, back to go down, jump to let go. */
export const CLIMB = {
  /** Up and down speed (m/s) and sideways speed on the net. */
  speed: 3.4,
  sideSpeed: 1.6,
  /** Grabbed when the body's side is within this of the net (m), and let go when further than `release`. */
  grab: 0.3,
  release: 0.75,
  /** Share of the stick / key push that must point at the net to grab it, and to keep going up or down. */
  grabPush: 0.5,
  /** ...within this angle of straight at it (its cosine: about 35 degrees), kept up for `grabTime` (s): tilting past isn't climbing. */
  grabAim: 0.82,
  grabTime: 0.08,
  /** The push counts from this far off (m): a runner covers the last bit in less time than that. */
  approach: 1.1,
  /** Jump is ignored this long after grabbing (s), so a running jump into the net doesn't throw you straight off. */
  grabHold: 0.3,
  keepPush: 0.3,
  /** The gap kept between the body and the net while hanging on it (m). */
  gap: 0.05,
  /** Over the top: a small hop up and in (m/s), so nobody catches on the edge. */
  topUp: 2.6,
  topIn: 3,
  /** Letting go with Jump: away and up (m/s), and how long before the same net can be grabbed again (s). */
  leapOut: 3.2,
  leapUp: 4,
  regrab: 0.45,
  /** What maps may ask for (m). */
  minHeight: 1,
  maxHeight: 14,
} as const;

/** Ball pits (map.ballPits, world/ballPit.ts): wading, hiding and the balls themselves. */
export const BALL_PIT = {
  /** Walking, running and crouching speed share in the balls, and how high a jump gets. */
  speedScale: 0.62,
  jumpScale: 0.5,
  /** In the balls: feet at least this far under the surface (m). Falling in is braked to `maxFall` (m/s). */
  wadeDepth: 0.35,
  maxFall: 5,
  /** Crouched with the feet at least this deep, you are out of sight for bots and auto-splat beyond `seeWithin` (m). */
  hideDepth: 1,
  seeWithin: 4,
  /** Firing gives you away for this long (s). */
  seenAfterShot: 2,
  /** The balls (drawn only): radius and spacing (m), how far bodies push them, how fast they settle back (1/s²). */
  ballRadius: 0.17,
  spacing: 0.3,
  push: 0.5,
  spring: 60,
  damping: 7,
  /** Secret trapdoor: seconds crouched, or standing still, on it before it opens, how long it stays open. */
  crouchTime: 0.45,
  standTime: 1.1,
  stillSpeed: 0.5,
  openTime: 1.2,
  /** An open lid draws whoever stands on it to its middle at this speed (m/s), clear of the rim. */
  drawIn: 2.6,
} as const;

/** The underground (map.underground): how the light dims for a camera down there, and the bots' way out. */
export const UNDERGROUND = {
  /** Share of the sky and photo light left below, and how quickly eyes adjust (1/s). */
  light: 0.8,
  adjust: 5,
  /** A paint-bot that ends up below ground (they never plan to) is put back on the nearest path after this long (s). */
  botRescue: 4,
  /** Capture the Flag: a carrier this long (s) in the tunnels or up in a nest (map.flagLimits) drops the flag; a warning
   *  comes `flagWarn` s before; `flagGrace` s outside starts the count over. A run through a tunnel takes about 8 s. */
  flagHide: 15,
  flagWarn: 5,
  flagGrace: 3,
} as const;

/** Playground things that move when painted or bumped (map.swingers, world/swingers.ts). Looks only, on each device. */
export const SWINGERS = {
  max: 80,
  gravity: 9.8,
  /** Turn a paintball gives (rad/s at 1 m from the pivot) and the share of a runner's speed passed on. */
  paint: 1.8,
  bump: 0.9,
  /** Below this speed and distance from rest a thing falls asleep (rad/s, rad). */
  sleepSpeed: 0.02,
  sleepAngle: 0.006,
  maxSpeed: 14,
} as const;

/** Sound (src/game/audio/). What each sound is and how loud it is relative to the others is in the tables there. */
export const SOUND = {
  /** Master volume for Full and Low (Off plays nothing). */
  volume: 1.6,
  lowVolume: 0.4,
  /** Sounds playing at once at most: computers, and phones and tablets. */
  voices: 30,
  touchVoices: 18,
  /** How fast sounds fade with distance (1: like a sound in the open; lower carries further). */
  rolloff: 0.55,
  /** Furthest a sound moves into one ear (0..1), and how much duller it is from right behind (share). */
  maxPan: 0.8,
  behindDull: 0.35,
  /** Air takes the highs: the cutoff (Hz) starts at `airCut` and falls by e every `airDistance` m, never below
   *  `airFloor`; above `airOpen` no filter is used at all. */
  airCut: 19000,
  airDistance: 21,
  airOpen: 13500,
  airFloor: 750,
  /** Quieter than this a sound is not played. */
  silence: 0.012,
  /** A kept-going sound (hose, spin, charge) fades out when nobody keeps it going for this long (s). */
  sustainHold: 0.16,
  /** A guest's own splat on somebody and the host's word on the same paint come within this long (s). */
  sameHit: 0.5,
  /** Someone hit again within this long (s) says nothing new. */
  hitVoiceGap: 0.75,
  /** A swing, bell or spring pushed again within this long (s) makes no new noise. */
  swingerGap: 0.45,
  /** Footsteps: metres per step standing still-ish, more per m/s of speed; and slower than `minSpeed` makes none. */
  stride: 0.95,
  stridePerSpeed: 0.155,
  minSpeed: 0.8,
  /** From this share of a full run on, steps are the hard, running kind. */
  runSpeed: 5,
  /** Falling faster than this (m/s) makes a landing; `hardLanding` is as loud as it gets. */
  landSpeed: 3.5,
  hardLanding: 16,
  /** Others' feet further away than this (m) are not worked out at all. */
  feetRange: 22,
  /** Someone else taking off faster than this (m/s) from a bounce pad was thrown by it. */
  padTakeoff: 9.5,
  /** ...if they were not rising at all within this long before (s): their speed arrives blended between poses. */
  padMemory: 0.2,
  /** Sounds being made at once in the background worker; without an answer for `workerPatience` s it is given up on. */
  workerJobs: 2,
  workerPatience: 8,
  /** The few sounds a round can't do without are made on the spot if the worker hasn't brought them this long after the
   *  first tap (s). */
  basicsWithin: 2,
  /** Looking after the output (engine.ts, `watch`), every `watchEvery` s while the page shows: a clock standing still
   *  this long and for this many looks running, or this many looks running in the middle of a sound with nothing coming out,
   *  means it is dead: a new one at the next tap, at most `rebuilds` times a visit. (Looks, not seconds: a slow page looks
   *  seldom, and what it missed proves nothing.) */
  watchEvery: 0.25,
  stallTime: 1.2,
  stallLooks: 5,
  silentLooks: 8,
  rebuilds: 6,
  /** Taps without the audio starting before it is made afresh, and at least this long (s). */
  deafTaps: 4,
  deafTime: 3,
  /** The Test sound button: seconds until the second sound, until the answer is shown, and until it gives up listening
   *  (it plays once more half way there). */
  testSecond: 0.55,
  testAnswer: 1.3,
  testGiveUp: 5,
} as const;

/** The mini-map in the corner (src/game/minimap/, src/ui/MiniMap.tsx). Heights in m above the level's floor. */
export const MINIMAP = {
  /** Metres from one side of the map to the other, and how often it is drawn (Hz). */
  span: 52,
  rate: 20,
  /** Going down, a level lasts this far under its start (m), so ramps don't flicker. */
  levelSlack: 0.8,
  /** What counts as underfoot, up to this far above the feet (m). */
  standSlack: 0.35,
  labelMax: 10,
  /** Floors this far under the level's own still belong to it (a stream bed, a ball pit). */
  sunk: 1.3,
  /** Up to `clutter` is floor or left out; up to `cover` is drawn thin; walls are cut between `clutter` and `head`. */
  clutter: 0.5,
  cover: 1.3,
  head: 1.8,
  /** Steeper ground than this (radians) is a wall, not a ramp; pieces smaller than this (m²) are left out. */
  steepest: 0.9,
  smallest: 0.12,
  /** Round things under this (m²) are posts and trunks: a quiet dot. Slopes rising less than `rampRise` m are just ground. */
  post: 1.2,
  /** Flat decor at least this big (m²) is drawn as ground: paths, courts, tiles. */
  carpet: 6,
  rampRise: 1.3,
  /** Higher steps are drawn lighter (per m). */
  heightTint: 0.1,
  /** Dark rim round the play area (m), and what dims the level below. */
  margin: 3,
  dim: 'rgba(27, 20, 48, 0.72)',
  /** Dots (px at a 150 px map): on the player's level, on another one, and at the rim. */
  dot: 5,
  dotFar: 3.4,
  dotRim: 3.4,
  triangle: 8.5,
  /** A dot's middle stays this far inside the edge (px at 150), with an arrow this far; and the map's rounded corners (px). */
  rim: 6.5,
  rimArrow: 13,
  corner: 16,
  /** On small maps dots and the triangle shrink no further than this (1 = a 150 px map): own-level dots stay 9 px wide. */
  minMark: 0.82,
  /**
   * Touch screens (px): share of the short side (upright, sideways) and its limits; the strip for the level's name; the width
   * of the cards on the left of an upright phone; half the scoreboard's width on a sideways one (above and below 780 px wide).
   */
  touch: { share: 0.32, lowShare: 0.4, min: 80, max: 160, gap: 6, caption: 14, cards: 244, board: { wide: 162, narrow: 118 } },
} as const;
