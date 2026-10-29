# Shooter-H

1st-person shooter game in the style of Fortnite or Counter-Strike, running in the browser.

## Run it

New to this? Follow the step-by-step Windows guide in [`docs/GETTING_STARTED.md`](docs/GETTING_STARTED.md).

You need Node.js 22 (22.21 or newer) or 24 (24.5 or newer). CI tests 22.22.0 and 24.19.0.

```
npm ci
npm run dev
```

Open http://localhost:5173, pick a map and press Play to capture the mouse. WASD moves, the mouse looks, Space jumps,
holding Shift while moving forward sprints, and holding C crouches. Press Esc to release the mouse. (Crouch is not on
Ctrl because Ctrl+W closes the browser tab and the game cannot stop it.)
Add `?debug` to the URL to see physics collider outlines, or `?map=station` (also `downtown`, `village`,
`training`) to jump straight to a map.

`npm run check` runs the asset checks, typecheck, tests and production build (the same thing CI runs).
If the game runs slowly, add `?lowfx` to the address to turn off the heavier visual effects.
Add `?stats` for an FPS and draw-call overlay, or `?spawn=<n>` to start at the n-th spawn point (0-based).

See `docs/ARCHITECTURE.md` for the design and phase plan.
