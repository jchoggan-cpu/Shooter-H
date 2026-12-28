# Shooter-H: Splat Squad

A family-friendly first-person paintball game running in the browser, in a hand-painted art style: Team Splat
(Pink against Teal with paint-bots) or Practice (balloons and practice buddies).

Play with friends anywhere: the game runs online with private rooms and invite links; see
[`docs/ONLINE.md`](docs/ONLINE.md).

## Run it

New to this? Follow the step-by-step Windows guide in [`docs/GETTING_STARTED.md`](docs/GETTING_STARTED.md).

You need Node.js 22 (22.21 or newer) or 24 (24.5 or newer). CI tests 22.22.0 and 24.19.0.

```
npm ci
npm run dev
```

Open http://localhost:5173, pick a mode, a character (seven to choose from, each with its own size, speed, jump,
sturdiness, paint tank and skill) and a map (Team Splat also has team size, bot level and how many splats paint you
out) and press Play to capture the mouse. WASD moves, the mouse looks, Space jumps,
holding Shift while moving forward sprints, and holding C crouches. Click to shoot paint (hold to keep shooting) and
press R to refill the paint tank. Every 8th ball of the Paint Popper is a sparkly Lucky Glob. Glowing pads hold toy gear (a pump spreader, the spinning Buzz Blaster, a hose
sprayer, a charge-up long-range dripper, water balloons, sneaky splat mines and a pop-up paint shield): walk over one
to pick it up; switch blasters with 1 / 2 or the mouse wheel (Q for the last one), use a balloon, mine or shield with G
or right click, and press F to swap for the item underfoot. Gear falls to the floor when its holder is painted out.
Press E for your character's skill (the badge above the paint meter shows when
it is ready) and V to switch between first and third person. Press Esc to release the mouse (in Team Splat this pauses the round). (Crouch is not on
Ctrl because Ctrl+W closes the browser tab and the game cannot stop it.)
Add `?debug` to the URL to see physics collider outlines, or `?map=station` (also `downtown`, `village`,
`training`) to jump straight to a map, `?character=pip` (also `whiskers`, `bigBonk`, `glub`, `zappy`, `bloop`,
`waddles`) to pick a character, or `?lineup` to see the whole roster side by side on the start screen (`?lineup=bots` for the bots, `?lineup=gear`
for the gear).

`npm run check` runs the asset checks, typecheck, tests and production build (the same thing CI runs).
If the game runs slowly, add `?lowfx` to the address to turn off the heavier visual effects (`?nopaint` turns off
only the hand-painted look, to compare).
Add `?stats` for an FPS and draw-call overlay, or `?spawn=<n>` to start at the n-th spawn point (0-based).

See `docs/ARCHITECTURE.md` for the design and phase plan.
