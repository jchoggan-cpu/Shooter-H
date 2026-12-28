# Splat Squad online

Anyone with the link can play in a browser, and host or join games with friends on other networks. No accounts, no
installs. It runs on Cloudflare: the built game is served as plain files, and a small program (`online/worker.ts`)
passes messages between the players of a room. Nothing is stored: no names, no addresses, no scores.

## Setting it up (once, about ten minutes)

You need a free Cloudflare account and the GitHub repository.

1. Sign up at https://dash.cloudflare.com/sign-up and confirm your email.
2. In the dashboard open **Workers & Pages**, choose **Create application**, then **GitHub**, sign in to GitHub when
   asked and allow Cloudflare to see **Shooter-H** (only that repository is needed).
3. Pick **Shooter-H** and fill in:
   - Project name: `splat-squad` (it must match `name` in `wrangler.jsonc`)
   - Production branch: `main`
   - Build command: `npm run check`
   - Deploy command: `npx wrangler deploy`
4. Choose **Save and Deploy** and wait a few minutes. The page then shows the game's address, like
   `https://splat-squad.<your-name>.workers.dev`. That is the link to share.
5. Check it: open the link on a phone with Wi-Fi off and on a computer, host on the computer, join on the phone.

Your own address (say `playsplatsquad.com`) can be added later: the project's **Settings, Domains & Routes, Add**.

## Updating the game

Merge to `main`. Cloudflare runs all the checks and, only if they pass, puts the new version live by itself. If a check
fails, the old version stays up. A game being played when an update lands carries on after a short pause; people who then
open the page get the new version and can't join a room hosted on the old one (both are told to reload). So update when
nobody is playing, if you can. To go back: the project's **Deployments** list, pick an older one, **Rollback**.

## What it costs

Serving the game is free and unlimited. Passing messages counts against the free plan's 100,000 requests a day (20
messages count as one): by our estimate about 2.5 hours a day of full 8-player games, or 8 of 2-player games, all rooms
together. Playing alone against paint-bots uses none. When a day's amount is used up, hosting and joining stop working
until midnight UTC (6 or 7 pm in Texas); nothing is charged. The paid plan ($5 a month) raises this a great deal; its
settings have a spending limit. Prices: https://developers.cloudflare.com/durable-objects/platform/pricing/

## How it works

- `npm run online` builds the game and runs all this on your own computer at http://localhost:8787.
- `/net-info` tells the page it is the internet version; `/net?room=CODE` is the connection into a room. Each code is its
  own Durable Object (`Room`), so rooms never touch. The rules of a room are in `online/onlineRoom.mjs` (pure, tested),
  built on the home relay's `scripts/host/room.mjs`; codes are in `src/net/roomCode.ts`.
- The host's browser is still the referee, exactly as on home Wi-Fi: when the host closes the page, the game ends for
  everyone. If only the host's connection breaks, the round pauses, the room waits 90 s, and the host's page takes it back
  with a secret key only it has. A guest that drops gets its own place back, as at home.
- One build per room (`__SPLAT_BUILD__`), so maps and rules always match.
- Limits against misuse: the page must come from the same address, 60 connections a minute from one internet address,
  10 guests a room, message sizes and rates, 45 minutes for a room nobody joins, 8 hours for any room.

## Children

There is no chat and no public list of rooms: only people with the link or code get in. Nicknames are the only thing
people type; the form asks for a nickname, not a full name, and rude ones show as "Player" (`src/net/rudeNames.ts`; a
filter with holes). Search engines are asked not to list the site. If it is ever promoted to the public, and to children
under 13 in particular, look into the children's privacy rules (COPPA in the US) first.
