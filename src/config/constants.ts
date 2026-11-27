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
  /** Paintballs in flight at once (fixed pool; 6/s × 3 s needs 18). */
  maxInFlight: 48,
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
  /** Overall size of the blaster model (1 = as modelled, about 40 cm long). */
  scale: 0.8,
  /** Where the paint leaves the barrel, relative to the blaster's origin (unscaled model units). */
  muzzle: [0, 0.02, -0.36] as [number, number, number],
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
