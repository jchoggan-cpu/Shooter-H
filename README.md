# Shooter-H

1st-person shooter game in the style of Fortnite or Counter-Strike, running in the browser.

## Run it

New to this? Follow the step-by-step Windows guide in [`docs/GETTING_STARTED.md`](docs/GETTING_STARTED.md).

You need Node.js 22.22.0 (see `.nvmrc`).

```
npm ci
npm run dev
```

Open http://localhost:5173, pick a map, press Play to capture the mouse, and look around. Press Esc to release the mouse.
Add `?debug` to the URL to see physics collider outlines, or `?map=station` (also `downtown`, `village`,
`training`) to jump straight to a map.

`npm run check` runs the typecheck, tests and production build (the same thing CI runs).

See `docs/ARCHITECTURE.md` for the design and phase plan.
