# Splat Squad promo

`splat-squad-promo.mp4`: 30 s, 1920x1080, 30 fps, with gameplay from all six maps. The soundtrack (music and narration)
and the opening card come from the first promo, commit 75d6b7c.

To film again (`source/`; it never touches the real game):

1. Make a separate worktree of the game, `git apply promo/source/filming-hooks.patch` there, and run `npx vite --port 5174`.
2. In a scratch folder with the scripts and `npm i @fontsource/luckiest-guy@6.0.0`:
   `node film.cjs final.cjs fin 1920 1 <shot names>` films each shot frame by frame (all names: `L` in `final.cjs`;
   `film.cjs final.cjs test 480 9 <shot>` is a quick preview). Needs Playwright and ffmpeg. About 50 minutes without a GPU.
3. `SOUNDTRACK=<current promo.mp4> node edit.cjs` adds captions and joins the shots to the soundtrack. Then shrink it
   (about 11 Mbit/s); GitHub refuses files over 100 MB.

Known gap: `film.cjs` cues are tuned by eye in previews; after a map changes, look at every shot again.

`splat-squad-promo-web.mp4` is the same video under 20 MB, for sharing by link.
