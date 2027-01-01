#!/usr/bin/env node
/**
 * Step 3b home Wi-Fi smoke test, run by hand (not in CI): one host and two guests in ONE headless Chromium (three
 * separate browser contexts, like three devices), through the real `npm run host` server and relay. The script starts
 * `node scripts/host/host.mjs --testhooks` itself (what `npm run host -- --testhooks` runs): that builds a copy WITH
 * the `?testhooks` hooks (`__net`, `__match`, `__player`, `__paint`, `__gear`) into dist-testhooks/ and serves it; a
 * normal `npm run host` build never has them. It stops the server at the end.
 *
 *   NODE_PATH=$(npm root -g) node scripts/smoke/multiplayer.mjs [options]
 *
 * Options: --port 4173 (the host server's port)  --url <base> (use a server that is already running instead, e.g.
 *          http://localhost:5173 for `npm run dev`)  --map training  --level rookie  --shots <folder>  --scale 1
 *          --guest-quality low (the iPhone guest's ?quality)  --only flag (just the lobby, the Capture the Flag round
 *          and "The host left")  --only ffa (just the lobby, the Free-for-All round and "The host left")
 *          --only hide (just the lobby, the Hide-and-Seek round with chosen times, and "The host left")
 *          --only map (just the lobby, a short round for the mini-map, and "The host left"; also part of --only hide)
 *          --secure (Step 3c: the guests open the secure address https://localhost:<secure port> and play over wss;
 *          the host stays on http; --secure-port 4443). Guest B plays with ?controls=classic either way, so its
 *          checks are the Step 3b ones (auto-splat would fire at people on its own).
 *
 * The host is a desktop window, guest A a desktop window (playing Bloop, whose skill is the bounce pad), guest B an
 * emulated iPhone 13 (touch, iOS user agent, a coarse pointer; Chromium, not WebKit).
 *
 * Round 1 (the host plays too): the lobby (address, QR code, names, automatic teams); the synced countdown; everyone
 * sees everyone; guest B's paint splats a MOVING bot as the host judges it (lag compensation) and paints it out; guest
 * A's bounce pad shows on the host and on guest B; the host paints guest A out and A comes back; gear a guest walks
 * over; guest A's connection drops: the host keeps the place away (still and shielded), A reconnects by itself into
 * the same place without reloading and carries on; pause by a guest, resume by the other; the host's window hidden
 * ("Waiting for the host's screen", nobody may resume) and back; results on all three; Play again from a guest.
 * Round 2 (host only: "Play on this computer too" off): guest B renamed "Casey" (the host's name) keeps it; the host
 * takes no place and watches; guest A closes its page and a paint-bot takes its place after the (shortened) away
 * timeout; A opens the page again and its device token puts it back in the same place; results, back to the lobby.
 * Round 3, Capture the Flag (still host only, the paint-bots held still): the host picks the mode in the lobby, both guests see it there and on
 * their get-ready card and HUD; guest A grabs the other team's flag (teleported onto it by the hooks; the host judges
 * the grab from A's poses): the host and guest B see A carrying it on its back, A sees its banner and walks slower;
 * A teleported home while carrying drops it on the host (no free capture), then, handed the flag on its own pad by
 * the host's hook, captures (score 1 on all three); A grabs it again and is painted out (the host's hook): the
 * flag drops and everyone sees it where the host dropped it; A grabs it again and its page goes away: the flag drops too; results
 * show Capture the Flag on all three. Round 4, Free-for-All (the host plays again, the paint-bot held still): the host
 * picks the mode and 4 players (no team columns), the guests see it; everyone has their own colour, the same on every
 * device; paint-outs (the host's hooks) score for the painter and the points reach every device (leaderboard, the
 * guest's own pill, feed); guest B pauses and every "Paused by" card shows the Free-for-All scores; guest A's
 * connection drops and it comes back to its place with its point and colour;
 * results rank everyone on all three. Round 5, Hide-and-Seek: the host picks the mode and its times, the guests see them
 * in the lobby and on the get-ready card; the host seeks first (its screen covered, held on the host), the guests hide
 * (no paint, and the host refuses a fire message sent past the page's own rules); phase, roles and counts are the same everywhere; guest A is found and seeks (its
 * paint now counts), keeps that role after a dropped connection and after opening the page again; the results show who
 * stayed hidden on all three; in a second round a covered guest seeker is held by the host, and the host ends it from its pause card. Closing the host shows "The
 * host left". It prints the bandwidth, the round trip and the host's shot checks (localhost only: no real Wi-Fi).
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const port = Number(args.port ?? 4173);
const base = (args.url ?? `http://localhost:${port}`).replace(/\/$/, '');
const map = args.map ?? 'training';
const level = args.level ?? 'rookie';
const shots = args.shots ?? null;
const scale = Number(args.scale ?? 1);
const guestQuality = args['guest-quality'] ?? 'low';
/** `--only flag`: the lobby and the Capture the Flag round only; `--only ffa`: the lobby and the Free-for-All round only. */
const only = args.only ?? null;
const secure = 'secure' in args;
const securePort = Number(args['secure-port'] ?? 4443);
const guestBase = secure ? `https://localhost:${securePort}` : base;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

let playwright;
try {
  playwright = createRequire(import.meta.url)('playwright');
} catch {
  console.error('Playwright not found. Install it (npm i -g playwright) and run with NODE_PATH=$(npm root -g).');
  process.exit(2);
}
const { chromium, devices } = playwright;

const KNOWN = [/THREE\.Clock: This module has been deprecated/, /using deprecated parameters for the initialization function/];
const NOISE = [/GPU stall/i, /GL Driver/i, /WebSocket connection to .* failed/i, /ERR_CONNECTION_REFUSED/];
const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}`);
  if (!ok) failures.push(what);
  return ok;
};
const note = (line) => console.log(`      ${line}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------------------------------------------
// The real host server (`npm run host -- --testhooks`), unless --url names one already running
// ---------------------------------------------------------------------------------------------------------------
let server = null;
const serverLog = [];
if (!args.url) {
  server = spawn(process.execPath, [join(root, 'scripts/host/host.mjs'), '--testhooks', '--port', String(port), '--https-port', String(securePort)], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  process.on('exit', () => server?.kill('SIGINT'));
  const ready = await new Promise((res) => {
    let out = '';
    const timer = setTimeout(() => res(false), 20 * 60000);
    const read = (chunk) => {
      const text = chunk.toString();
      out += text;
      for (const line of text.split('\n')) if (line.trim()) serverLog.push(line);
      if (/is ready to play together/.test(out)) {
        clearTimeout(timer);
        res(true);
      }
    };
    server.stdout.on('data', read);
    server.stderr.on('data', read);
    server.on('exit', (code) => {
      clearTimeout(timer);
      res(false);
      if (!/is ready/.test(out)) console.error(`host server exited (${code}):\n${out.slice(-3000)}`);
    });
  });
  if (!check(ready, `npm run host -- --testhooks builds and serves on port ${port}`)) process.exit(1);
  await sleep(500);
  note(serverLog.filter((l) => /http:\/\//.test(l)).slice(0, 4).join(' | '));
}

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const problems = [];

/** A device: its own context (storage, so its own reconnect token), a page with test hooks, a remembered name. */
async function device(label, name, ctxOpts, query, character = null) {
  const ctx = await browser.newContext({ ...ctxOpts, ignoreHTTPSErrors: true });
  // Remembers whether the get-ready countdown ever showed (it lasts 3 s, between two polls of a slow page).
  await ctx.addInitScript(() => {
    window.__sawCountdown = [];
    new MutationObserver(() => {
      const el = document.querySelector('.countdown, .countdown-inline');
      const t = el?.textContent ?? '';
      if (/\d/.test(t) && !window.__sawCountdown.includes(t)) window.__sawCountdown.push(t);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  await ctx.addInitScript(
    ([n, c]) => {
      try {
        if (!localStorage.getItem('splat-squad:name')) localStorage.setItem('splat-squad:name', n);
        if (c && !localStorage.getItem('splat-squad:character')) localStorage.setItem('splat-squad:character', c);
      } catch {
        // ignore
      }
    },
    [name, character],
  );
  // SwiftShader pages with three games running answer slowly: generous waits for clicks and evaluations.
  ctx.setDefaultTimeout(240000);
  const d = { label, name, ctx, page: null, query };
  d.open = async (extra = '') => {
    const page = await ctx.newPage();
    page.on('console', (m) => {
      if (m.type() !== 'error' && m.type() !== 'warning') return;
      const text = m.text();
      if (KNOWN.some((r) => r.test(text)) || NOISE.some((r) => r.test(text))) return;
      problems.push(`${label} ${m.type()}: ${text.slice(0, 300)}`);
    });
    page.on('pageerror', (e) => problems.push(`${label} page error: ${e.message}`));
    await page.goto(`${label === 'host' ? base : guestBase}/?testhooks${query}${extra}`, { waitUntil: 'load', timeout: 180000 });
    d.page = page;
    return page;
  };
  return d;
}

const desktop = { viewport: { width: 800, height: 450 }, deviceScaleFactor: scale };
const host = await device('host', 'Casey', desktop, '');
const guestA = await device('guest A', 'Robin', desktop, '', 'bloop');
const guestB = await device('guest B (iPhone)', 'Sunny', { ...devices['iPhone 13'], deviceScaleFactor: scale }, `&quality=${guestQuality}&controls=classic`);
const all = [host, guestA, guestB];
const guests = [guestA, guestB];

const ev = (d, fn, arg) => d.page.evaluate(fn, arg);
const until = (d, fn, arg, timeout = 60000) =>
  d.page
    .waitForFunction(fn, arg, { timeout, polling: 200 })
    .then(() => true)
    .catch(() => false);
const shot = async (d, name) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await d.page.screenshot({ path: join(shots, `${name}.png`), timeout: 180000 }).catch((e) => note(`screenshot ${name} failed: ${e.message.split('\n')[0]}`));
};
const netOf = (d) => ev(d, () => window.__net.inspect());
const stateOf = (d) => ev(d, () => window.__match?.state());
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
/** After a failed check: how the host sees a guest's place (poses taken / refused, spawn epochs, both positions). */
const diag = async (g, index) => {
  const n = await netOf(host);
  const drive = n.drives.find((d) => d.index === index);
  const hs = (await stateOf(host)).people[index];
  const gs = await stateOf(g);
  note(`host drive ${JSON.stringify(drive)}; shot checks ${JSON.stringify(n.fire)}; host has ${hs.feet.map((x) => x.toFixed(1))} ${hs.status}; ${g.label} at ${gs.player.feet.map((x) => x.toFixed(1))} ${gs.player.status}, epoch ${(await netOf(g)).myEpoch}`);
};
/** Waits until the host has guest place `index` within `within` m of where the guest itself stands. */
const hostSeesGuest = async (g, index, within = 1.5, timeout = 30000) => {
  const t0 = Date.now();
  let off = 99;
  while (Date.now() - t0 < timeout) {
    const mine = (await stateOf(g)).player.feet;
    const seen = (await stateOf(host)).people[index].feet;
    off = flat(mine, seen);
    if (off < within) return off;
    await sleep(700);
  }
  return off;
};
/**
 * Walks `d`'s player forward for `ms`, turning a quarter turn and trying again when a wall stops it. Returns the
 * distance walked (as `d` has it, after a moment to settle).
 */
const walk = async (d, ms = 2000) => {
  let best = 0;
  for (let k = 0; k < 4; k++) {
    const f0 = (await stateOf(d)).player.feet;
    await ev(d, ([k]) => {
      window.__player.look(window.__walkYaw0 === undefined ? (window.__walkYaw0 = 0) : window.__walkYaw0 + (k * Math.PI) / 2, 0);
      window.__player.keys({ forward: true });
    }, [k + (d.walks = (d.walks ?? 0) + 1)]);
    await sleep(ms);
    await ev(d, () => window.__player.keys({}));
    await sleep(600);
    best = flat((await stateOf(d)).player.feet, f0);
    if (best > 1) return best;
  }
  return best;
};
/**
 * Follows participant `i` as this page draws it, every frame for `ms`: stands `behind` m behind it along the way it
 * walks (so it walks roughly straight away from the shot), aims the ball's flight ahead, and fires up to `n` shots
 * while it walks at 1-5 m/s, only on frames where guest and camera did not just jump (the camera turns a frame late
 * at SwiftShader frame rates). Returns the drawn speed at each shot.
 */
const followAndFire = (d, i, ms, n, behind = 4) =>
  ev(
    d,
    ([i, ms, n, behind]) =>
      new Promise((done) => {
        const t0 = performance.now();
        let last = null;
        let lastT = 0;
        let vx = 0;
        let vz = 0;
        let lastYaw = 0;
        const speeds = [];
        const step = () => {
          const t = performance.now();
          const s = window.__match.state();
          const p = s.people[i].feet;
          if (last) {
            const dt = (t - lastT) / 1000;
            if (dt > 0.001) {
              vx = vx * 0.3 + ((p[0] - last[0]) / dt) * 0.7;
              vz = vz * 0.3 + ((p[2] - last[2]) / dt) * 0.7;
            }
          }
          last = p;
          lastT = t;
          const speed = Math.hypot(vx, vz);
          if (speed > 1 && speed < 5 && s.people[i].status === 'ready') {
            // Stand behind it; move only when it has walked away from that spot (a jump turns the camera a lot).
            const x = Math.max(-17, Math.min(17, p[0] - (vx / speed) * behind));
            const z = Math.max(-17, Math.min(17, p[2] - (vz / speed) * behind));
            const me = s.player.feet;
            const moved = Math.hypot(me[0] - x, me[2] - z) > 1.6;
            if (moved) window.__player.teleport(x, p[1] + 0.05, z);
            const cam = window.__player.state().camera;
            const lead = Math.hypot(p[0] - cam[0], p[2] - cam[2]) / 45;
            const dx = p[0] + vx * lead - cam[0];
            const dy = p[1] + 1.0 - cam[1];
            const dz = p[2] + vz * lead - cam[2];
            const yaw = Math.atan2(-dx, -dz);
            window.__player.look(yaw, Math.atan2(dy, Math.hypot(dx, dz)));
            // Fire only when the camera has nearly caught up: no jump this frame and hardly any turn.
            const turn = Math.abs(Math.atan2(Math.sin(yaw - lastYaw), Math.cos(yaw - lastYaw)));
            if (!moved && turn < 0.25 && speeds.length < n && t - t0 > 1000) {
              window.__paint.fire(1);
              speeds.push(+speed.toFixed(2));
            }
            lastYaw = yaw;
          }
          if (t - t0 < ms) requestAnimationFrame(step);
          else done(speeds);
        };
        requestAnimationFrame(step);
      }),
    [i, ms, n, behind],
  );
/** Refills `d`'s paint tank when it is low (R), and waits for it. */
const refill = async (d, below = 8) => {
  if ((await ev(d, () => window.__paint.state().shots)) >= below) return;
  await ev(d, () => window.__paint.reload());
  await until(d, () => !window.__paint.state().refilling, null, 20000);
};
/** Aims `d`'s player at world point `p` (feet + height) and fires `n`. */
const aimAndFire = async (d, p, n) =>
  ev(
    d,
    ([p, n]) => {
      const cam = window.__player.state().camera;
      const dx = p[0] - cam[0];
      const dy = p[1] - cam[1];
      const dz = p[2] - cam[2];
      window.__player.look(Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)));
      window.__paint.fire(n);
    },
    [p, n],
  );
/** Turns `d`'s camera to world point `p` without firing. */
const lookAt = (d, p) => aimAndFire(d, p, 0);
const clampSpot = (x, z) => {
  let cx = Math.max(-16, Math.min(16, x));
  const cz = Math.max(-16, Math.min(16, z));
  if (Math.abs(cx) < 3.5 && Math.abs(cz) < 3.5) cx = cx < 0 ? -5 : 5;
  return [cx, cz];
};
/** Starts a round from the host's lobby and waits until it runs everywhere. */
const startRound = async (label, devs) => {
  const hostWatches = (await netOf(host)).lobby.players.find((p) => p.host)?.plays === false;
  await host.page.locator('.overlay.lobby .start-footer .play').click();
  for (const d of devs) {
    const watcher = d === host && hostWatches;
    check(
      await until(d, ([w]) => window.__match?.state().phase === 'playing' && (w ? window.__match.state().spectator === true : window.__net.inspect().me >= 0), [watcher], 180000),
      `${d.label}: ${label} loads`,
    );
  }
  // Everyone "captures the controls" (pointer lock never works headless; the hook fakes it).
  for (const d of devs) await ev(d, () => window.__match.resume());
  for (const d of devs) check(await until(d, () => window.__match.state().running, null, 120000), `${d.label}: ${label} runs after the countdown`);
};

/** Capture the Flag: participant `index`'s team, and the other team's. */
const teams = (state, index) => {
  const own = state.roster[index].team;
  return { own, enemy: own === 'pink' ? 'teal' : 'pink' };
};
const flagsOf = (d) => ev(d, () => window.__match.flags());

/**
 * Round 3: Capture the Flag on home Wi-Fi, the host only running the game (a spectator round in flag mode). Guest A
 * grabs, captures, grabs again and is painted out; everyone follows it from the host's snapshots.
 */
async function flagRound() {
  // Host only (round 2 left it so; with --only flag it is unticked here).
  if ((await netOf(host)).lobby.players.find((p) => p.host)?.plays !== false) {
    await host.page.locator('[data-net=host-plays]').click();
    await until(host, () => window.__net.inspect().lobby.players.find((p) => p.host)?.plays === false, null, 20000);
  }
  // The host picks Capture the Flag; it is remembered on the host's computer and shows in the guests' lobbies.
  await host.page.locator('[data-lobby-mode=flag]').click();
  check(await until(host, () => window.__net.inspect().lobby.options.mode === 'flag' && localStorage.getItem('splat-squad:matchMode') === 'flag', null, 20000), 'the host picks Capture the Flag in the lobby (and it is remembered)');
  for (const g of guests) check(await until(g, () => /Capture the Flag/.test(document.querySelector('[data-testid=guest-options] .lobby-mode')?.textContent ?? '') && !!document.querySelector('.overlay.lobby .flag-help'), null, 20000), `${g.label} sees Capture the Flag in its lobby`);
  await shot(host, '20-flag-host-lobby');
  await shot(guestB, '21-flag-guest-lobby-iphone');
  // Remembers the game mode each guest's get-ready card showed (it is up for a moment only), or, on a page that
  // still has the controls from the round before (no card, the HUD with the countdown over it), whether that HUD was
  // flag mode. Installed only now (the pages stay loaded into the round): watching every DOM change from the start
  // slowed rounds 1 and 2 enough at SwiftShader speeds to break the moving-bot hit check there.
  for (const g of guests)
    await ev(g, () => {
      window.__sawModes = [];
      window.__sawModesObs?.disconnect();
      window.__sawModesObs = new MutationObserver(() => {
        let t = document.querySelector('[data-net=ready] .round-mode')?.textContent ?? '';
        if (!t && /\d/.test(document.querySelector('.countdown')?.textContent ?? '') && document.querySelector('.team-hud.flag-mode')) t = 'HUD: Capture the Flag';
        if (t && !window.__sawModes.includes(t)) window.__sawModes.push(t);
      });
      window.__sawModesObs.observe(document, { subtree: true, childList: true, characterData: true });
    });

  await startRound('the Capture the Flag round', all);
  await ev(host, () => window.__match.setTimeLeft(1500));
  // The paint-bots stand still and hold their fire on the host (`__match.holdBots`): at SwiftShader speeds the checks
  // below take minutes, long enough for bots to grab, capture and even win the round meanwhile.
  await ev(host, () => window.__match.holdBots(true));
  for (const d of all) {
    const st = await stateOf(d);
    check(st.matchMode === 'flag' && !!(await flagsOf(d)) && (await ev(d, () => !!document.querySelector('.team-hud.flag-mode'))), `${d.label}: the round is Capture the Flag (match, HUD)`);
  }
  for (const g of guests) {
    const seen = await ev(g, () => { window.__sawModesObs?.disconnect(); return window.__sawModes; });
    check(seen.some((t) => /Capture the Flag/.test(t)), `${g.label}'s get-ready card (or its HUD under the countdown) said Capture the Flag (${seen.join(' / ') || 'nothing seen'})`);
  }
  for (const d of all) check(await until(d, () => { const f = window.__match.flags(); return f.pink.status === 'home' && f.teal.status === 'home'; }, null, 20000), `${d.label}: both flags start at home`);
  const s3 = await stateOf(host);
  note(`roster: ${s3.roster.map((r) => `${r.index} ${r.name} ${r.team}`).join(' · ')}`);
  check(s3.spectator === true, 'the host only runs the game (a spectator round in flag mode)');
  const meA = (await netOf(guestA)).me;
  const meB = (await netOf(guestB)).me;
  const nameA = s3.roster[meA].name;
  const { own, enemy } = teams(s3, meA);
  const bTeam = s3.roster[meB].team;
  note(`guest A (${nameA}) is ${own}, guest B is ${bTeam}`);
  await shot(guestB, '22-flag-round-iphone');

  /** Guest A walks (teleports) onto the other team's flag wherever it is, until the host says A carries it. */
  const grab = async () => {
    for (let k = 0; k < 6; k++) {
      await until(host, ([i]) => window.__match.state().people[i].status === 'ready', [meA], 30000);
      await until(guestA, () => window.__match.state().player.status === 'ready', null, 20000);
      const f = (await flagsOf(host))[enemy];
      await ev(guestA, ([x, y, z]) => window.__player.teleport(x, y + 0.1, z), f.at);
      if (await until(host, ([t, i]) => { const x = window.__match.flags()[t]; return x.status === 'carried' && x.carrier === i; }, [enemy, meA], 20000)) return true;
      await diag(guestA, meA);
    }
    return false;
  };

  // Guest A grabs the flag: the host judges it from A's poses; everyone sees A carrying it.
  check(await grab(), `the host sees guest A grab the ${enemy} flag (judged from A's poses)`);
  for (const d of [host, guestB]) {
    const ok = await until(d, ([t, i]) => { const f = window.__match.flags(); return f[t].status === 'carried' && f[t].carrier === i && f.onBack[t]; }, [enemy, meA], 20000);
    if (!check(ok, `${d.label} sees guest A carrying the flag on its back`)) note(JSON.stringify(await flagsOf(d)));
  }
  check(await until(guestB, ([n, t]) => window.__match.state().feed.some((l) => l === `${n} grab ${t}`), [nameA, enemy], 15000), `guest B's feed says ${nameA} grabbed the ${enemy} flag`);
  {
    const ok = await until(guestA, ([t]) => { const f = window.__match.flags(); return f.carrying === t && f.hud.carrying && Math.abs(f.speedScale - 0.9) < 1e-6 && !!document.querySelector('.flag-banner'); }, [enemy], 20000);
    if (!check(ok, 'guest A sees itself as the carrier (banner, HUD, slower walk)')) note(JSON.stringify(await flagsOf(guestA)));
  }
  // Pictures: guest B close by, looking at A; the host's camera following A.
  {
    const a = (await stateOf(guestB)).people[meA].feet;
    // 4 m from A towards the middle of the map (the bases are at its ends).
    await ev(guestB, ([x, y, z]) => window.__player.teleport(x + 2, y + 0.1, z - Math.sign(z || 1) * 4), a);
    await sleep(1500);
    const now = (await stateOf(guestB)).people[meA].feet;
    await lookAt(guestB, [now[0], now[1] + 1.0, now[2]]);
    await sleep(1000);
    await shot(guestB, '23-flag-guest-sees-carrier-iphone');
    await shot(guestA, '24-flag-carrier-banner');
    for (let k = 0; k < 8; k++) {
      const who = await host.page.locator('.watch-who').textContent().catch(() => '');
      if (who?.includes(nameA)) break;
      await host.page.locator('[data-net=watching] button').nth(1).click().catch(() => {});
      await sleep(400);
    }
    await sleep(1500);
    await shot(host, '25-flag-host-watches-carrier');
  }

  // No free ride: A teleports home while carrying, and the host drops the flag where A was (A's poses jumped).
  // Then the host's hook hands A the flag on its own pad (walking it across the map would take minutes in
  // SwiftShader) and A captures: score 1 everywhere, the flag back on its pad.
  {
    let captured = false;
    for (let k = 0; k < 4 && !captured; k++) {
      const home = (await flagsOf(guestA))[own].home;
      await ev(guestA, ([x, y, z]) => window.__player.teleport(x, y + 0.1, z), home);
      const there = await until(host, ([i, h]) => { const p = window.__match.state().people[i].feet; return Math.hypot(p[0] - h[0], p[2] - h[2]) < 1.5; }, [meA, home], 20000);
      if (k === 0) {
        const f = (await flagsOf(host))[enemy];
        const sc = (await stateOf(host)).scores[own];
        check(there && f.status === 'dropped' && sc === 0, `guest A teleported home while carrying: the host drops the flag where A was, no capture (${f.status}, ${own} ${sc})`);
      }
      await ev(host, ([t, i]) => window.__match.giveFlag(t, i), [enemy, meA]);
      captured = await until(host, ([t]) => window.__match.state().scores[t] >= 1, [own], 20000);
    }
    check(captured, `guest A captures the flag at its own base (host: ${JSON.stringify((await stateOf(host)).scores)})`);
    for (const d of all) {
      const ok = await until(d, ([t]) => window.__match.state().scores[t] === 1 && document.querySelector(`.scoreboard .score.${t} strong`)?.textContent === '1', [own], 20000);
      if (!check(ok, `${d.label} shows ${own} 1 capture (score and HUD)`))
        note(`${d.label}: ${await ev(d, ([t]) => JSON.stringify({ scores: window.__match.state().scores, hud: document.querySelector(`.scoreboard .score.${t} strong`)?.textContent }), [own])}`);
    }
    check(await until(guestB, ([n, t]) => window.__match.state().feed.some((l) => l === `${n} capture ${t}`) && window.__match.flags()[t].status === 'home', [nameA, enemy], 15000), `guest B's feed says ${nameA} captured, and the flag is home again`);
    await shot(guestA, '26-flag-captured');
  }

  // A grabs it again and is painted out: the flag drops where A was, and everyone sees it lying there with its timer.
  // Each device notes the first drop it sees from before the grab (it lasts only until someone touches it or its
  // timer runs out), and the guests' must match the host's.
  {
    const fl = await flagsOf(guestA);
    // Guest B waits off to one side of the middle: it never touches either flag.
    const [bx, bz] = clampSpot((fl.pink.home[0] + fl.teal.home[0]) / 2 + 6, (fl.pink.home[2] + fl.teal.home[2]) / 2 + 6);
    await ev(guestB, ([x, z]) => window.__player.teleport(x, 0.1, z), [bx, bz]);
    for (const d of all)
      await ev(d, ([t]) => {
        window.__sawDrop = null;
        clearInterval(window.__dropWatch);
        window.__dropWatch = setInterval(() => {
          const f = window.__match.flags();
          if (!window.__sawDrop && f[t].status === 'dropped' && f[t].returnIn > 0 && f.hud[t].status === 'dropped' && !f.onBack[t]) window.__sawDrop = { at: f[t].at, returnIn: f[t].returnIn };
        }, 40);
      }, [enemy]);
    check(await grab(), 'guest A grabs the flag again');
    const otherSide = s3.roster.findIndex((r) => r.team !== own);
    let out = false;
    for (let k = 0; k < 40 && !out; k++) {
      out = (await stateOf(host)).people[meA].status === 'out';
      if (!out && (await ev(host, ([t, i]) => window.__match.flags()[t].carrier === i, [enemy, meA]))) await ev(host, ([v, b]) => window.__match.splat(v, b), [meA, otherSide]);
      if (!out) await sleep(150);
    }
    check(out, 'guest A (the carrier) is painted out (the host\'s hook)');
    const hostDrop = (await until(host, () => !!window.__sawDrop, null, 10000)) ? await ev(host, () => window.__sawDrop) : null;
    check(!!hostDrop, `the ${enemy} flag drops on the host${hostDrop ? ` (at ${hostDrop.at.join(', ')})` : ''}`);
    const spot = hostDrop?.at ?? (await flagsOf(host))[enemy].at;
    // A picture of it lying there with its return ring, from about 5 m away (guest B never touches it).
    await ev(guestB, ([x, y, z]) => window.__player.teleport(x + 2, y + 0.1, z - Math.sign(z || 1) * 4.5), spot);
    await sleep(1200);
    await lookAt(guestB, [spot[0], spot[1] + 0.3, spot[2]]);
    await sleep(1000);
    await shot(guestB, '27-flag-dropped-iphone');
    await shot(guestA, '28-flag-dropped-carrier-out');
    for (const d of guests) {
      const ok = await until(d, () => !!window.__sawDrop, null, 20000);
      const seen = await ev(d, () => window.__sawDrop);
      const off = seen ? flat(seen.at, spot) : 99;
      if (!check(ok && off < 0.1, `${d.label} sees the flag dropped where it fell, with its return timer (${off.toFixed(2)} m off, ${seen?.returnIn ?? '-'} s left)`)) note(JSON.stringify(await flagsOf(d)));
    }
    for (const d of all) await ev(d, () => clearInterval(window.__dropWatch));
    const back = (await stateOf(host)).feed.filter((l) => / (return|home|grab) /.test(l));
    note(`the host's flag feed now: ${back.join('; ')}`);
  }

  // A guest whose page goes away while carrying drops the flag too (the host's away check), and comes back.
  {
    if (check(await grab(), 'guest A grabs the flag once more')) {
      await ev(guestA, () => window.__net.away(true));
      const dropped = await until(host, ([t, i]) => { const f = window.__match.flags()[t]; return f.carrier !== i && f.status !== 'carried'; }, [enemy, meA], 20000);
      const f = (await flagsOf(host))[enemy];
      check(dropped && (await netOf(host)).drives.find((d) => d.index === meA)?.away === true, `guest A going away (page hidden) drops the flag on the host (now ${f.status})`);
      check(await until(guestB, ([t, i]) => window.__match.flags()[t].carrier !== i, [enemy, meA], 20000), 'guest B no longer sees guest A carrying it');
      await ev(guestA, () => window.__net.away(false));
      check(await until(host, ([i]) => window.__net.inspect().drives.find((d) => d.index === i)?.away === false, [meA], 20000), 'guest A is back from away');
    }
  }

  // Results: Capture the Flag on all three, with the flag awards and the guest's own flag numbers.
  {
    await ev(host, () => window.__match.setTimeLeft(1));
    for (const d of all) {
      const ok = await until(d, () => document.querySelector('.overlay.end .round-mode')?.textContent === 'Capture the Flag' && /Flag Hero/.test(document.querySelector('.overlay.end .awards')?.textContent ?? ''), null, 60000);
      check(ok, `${d.label}: the results show Capture the Flag and its awards`);
    }
    check(await until(guestA, () => /1 capture/.test(document.querySelector('.overlay.end .flag-mine')?.textContent ?? ''), null, 10000), "guest A's results show its own capture");
    await shot(guestA, '29-flag-results');
    await shot(guestB, '30-flag-results-iphone');
  }
}

/** Host-side: `by` paints `victim` out (hook splats, once the spawn shield is gone); true when the host says out. */
const paintOutOnHost = async (victim, by) => {
  await until(host, ([v]) => { const p = window.__match.state().people[v]; return p.status === 'ready' && p.shield <= 0; }, [victim], 60000);
  return until(
    host,
    ([v, b]) => {
      if (window.__match.state().people[v].status !== 'out') window.__match.splat(v, b);
      return window.__match.state().people[v].status === 'out';
    },
    [victim, by],
    20000,
  );
};

/**
 * Round 4, Free-for-All on home Wi-Fi, the host playing too: the host picks the mode (no team columns in the lobby),
 * the guests see it; four places (three people, one paint-bot held still), every one with its own colour, the same on
 * every device; paint-outs score for the painter and the points reach every device (leaderboard, the guest's own
 * pill); a guest whose connection drops comes back to the same place with its points and colour; results rank
 * everyone on all three.
 */
async function ffaRound() {
  if ((await netOf(host)).lobby.players.find((p) => p.host)?.plays === false) {
    await host.page.locator('[data-net=host-plays]').click();
    await until(host, () => window.__net.inspect().lobby.players.find((p) => p.host)?.plays !== false, null, 20000);
  }
  await host.page.locator('[data-lobby-mode=ffa]').click();
  await ev(host, () => window.__net.options({ ffaSize: 4 }));
  check(await until(host, () => window.__net.inspect().lobby.options.mode === 'ffa' && window.__net.inspect().lobby.options.ffaSize === 4 && localStorage.getItem('splat-squad:matchMode') === 'ffa', null, 20000), 'the host picks Free-for-All for 4 players in the lobby (and it is remembered)');
  check(await until(host, () => !!document.querySelector('[data-testid=lobby-ffa]') && !document.querySelector('.lobby-teams') && ![...document.querySelectorAll('.lobby-buttons button')].some((b) => /Balance/.test(b.textContent)), null, 10000), 'the host lobby lists everyone without team columns');
  for (const g of guests) check(await until(g, () => /Free-for-All/.test(document.querySelector('[data-testid=guest-options] .lobby-mode')?.textContent ?? '') && !!document.querySelector('.overlay.lobby .ffa-help'), null, 20000), `${g.label} sees Free-for-All in its lobby`);
  await shot(host, '40-ffa-host-lobby');
  await shot(guestB, '41-ffa-guest-lobby-iphone');

  await startRound('the Free-for-All round', all);
  await ev(host, () => window.__match.setTimeLeft(1500));
  await ev(host, () => window.__match.holdBots(true));
  const s = await stateOf(host);
  note(`roster: ${s.roster.map((r) => `${r.index} ${r.name}`).join(' · ')}`);
  check(s.roster.length === 4 && s.people.filter((p) => p.human).length === 3 && s.spectator === false, 'four places: the host, two guests and one paint-bot');
  const hostF = await ev(host, () => window.__match.ffa());
  check(!!hostF && new Set(hostF.colors).size === 4, `everyone has their own colour (${hostF?.colors.join(' ')})`);
  for (const d of all) {
    const f = await ev(d, () => window.__match.ffa());
    const st = await stateOf(d);
    check(st.matchMode === 'ffa' && f && f.colors.join() === hostF.colors.join() && (await ev(d, () => !!document.querySelector('.team-hud.ffa-mode'))), `${d.label}: the round is Free-for-All with the same colours (HUD too)`);
  }
  const meH = (await netOf(host)).me;
  const meA = (await netOf(guestA)).me;
  const meB = (await netOf(guestB)).me;
  const bot = s.people.findIndex((p) => !p.human);
  await sleep(1500);
  await shot(guestB, '42-ffa-round-iphone');
  await shot(guestA, '43-ffa-round-guest');

  // The host paints guest A out: one point for the host, seen everywhere.
  check(await paintOutOnHost(meA, meH), 'the host paints guest A out');
  for (const d of all) {
    const ok = await until(d, ([h]) => window.__match.ffa().points[h] === 1 && window.__match.ffa().board.find((r) => r.index === h)?.place === 1, [meH], 20000);
    check(ok, `${d.label} sees the host's point on its leaderboard`);
  }
  // Guest B paints out the paint-bot (judged by the host: here the host's hook lands it): guest B's own pill says so.
  check(await paintOutOnHost(bot, meB), 'guest B paints the paint-bot out (on the host)');
  check(await until(guestB, ([b]) => window.__match.ffa().points[b] === 1 && /1 pt/.test(document.querySelector('.ffa-pill.mine')?.textContent ?? ''), [meB], 20000), `guest B's own pill shows its point (${await ev(guestB, () => document.querySelector('.ffa-pill.mine')?.textContent ?? '')})`);
  check(await until(guestA, ([h, b]) => window.__match.state().feed.filter((l) => / painted out /.test(l)).length >= 2 && window.__match.ffa().points[h] === 1 && window.__match.ffa().points[b] === 1, [meH, meB], 20000), "guest A's feed and points follow");
  await shot(guestB, '44-ffa-scored-iphone');

  // Guest A paints out guest B, then its connection drops: it comes back to the same place with its point and colour.
  check(await paintOutOnHost(meB, meA), 'guest A paints guest B out');
  check(await until(guestA, ([a]) => window.__match.ffa().points[a] === 1, [meA], 20000), 'guest A sees its own point');
  const colorA = hostF.colors[meA];
  const idA = (await netOf(guestA)).myId;
  await ev(guestA, () => window.__net.drop());
  check(await until(guestA, ([id]) => window.__net.inspect().status === 'open' && window.__net.inspect().myId !== id && window.__match?.state().phase === 'playing', [idA], 60000), 'guest A reconnects (a new relay id) after its connection drops');
  check((await netOf(guestA)).me === meA, 'into the same place');
  check(await until(guestA, ([a, c]) => window.__match.ffa().points[a] === 1 && window.__match.ffa().colors[a] === c, [meA, colorA], 20000), 'with its point and colour');

  // Guest B pauses: every pause card shows the Free-for-All board (your place, the leader), never Pink against Teal.
  await ev(guestB, () => window.__match.pause());
  for (const d of [host, guestA]) {
    const ok = await until(d, () => { const c = document.querySelector('[data-net=paused] [data-testid=ffa-pause]'); return !!c && !/Pink \d|Teal$/.test(document.querySelector('[data-net=paused] .pause-score')?.textContent ?? ''); }, null, 15000);
    check(ok, `${d.label}: the "Paused by" card shows the Free-for-All scores (${await ev(d, () => document.querySelector('[data-net=paused] .pause-score')?.textContent ?? 'none')})`);
  }
  check(/You: 1st · 1 pt|You: \d\w\w · 1 pt/.test(await ev(guestA, () => document.querySelector('[data-net=paused] .pause-score')?.textContent ?? '')), "guest A's pause card shows its own place and point");
  await shot(guestA, '44b-ffa-paused-guest');
  await ev(guestA, () => {
    window.__net.resume();
    window.__match.resume();
  });
  for (const d of all) {
    if (d !== guestA) await ev(d, () => window.__match.resume());
    check(await until(d, () => window.__match.state().running === true, null, 15000), `${d.label}: the Free-for-All round carries on after Resume`);
  }

  // Results: everyone ranked on all three.
  await ev(host, () => window.__match.setTimeLeft(1));
  for (const d of all) {
    const ok = await until(d, () => document.querySelector('.overlay.end .round-mode')?.textContent === 'Free-for-All' && !!document.querySelector('[data-testid=ffa-ranking]') && /Most Paint-Outs/.test(document.querySelector('.overlay.end .awards')?.textContent ?? ''), null, 60000);
    check(ok, `${d.label}: the results rank everyone in Free-for-All, with its awards`);
  }
  check(await until(guestB, () => /\(you\)/.test(document.querySelector('[data-testid=ffa-ranking]')?.textContent ?? ''), null, 10000), "guest B's results mark its own place");
  await shot(host, '45-ffa-results-host');
  await shot(guestB, '46-ffa-results-iphone');
  await ev(host, () => window.__match.holdBots(false));
}

/** Round 5, Hide-and-Seek on home Wi-Fi, with chosen times: the host seeks first. */
/** What a device's mini-map shows: whom, the choice in force, and how far its dots are from where that device has people (m). */
const miniMapOf = (d) =>
  ev(d, () => {
    const m = window.__match.miniMap();
    const s = window.__match.state();
    const off = m.dots.filter((q) => !q.pinned).map((q) => Math.hypot(q.x / m.pxPerM + m.x - s.people[q.index].feet[0], q.y / m.pxPerM + m.z - s.people[q.index].feet[2]));
    return { ...m, who: m.dots.map((q) => q.index).sort((a, b) => a - b), off: Math.max(0, ...off), me: s.me, teams: s.roster.map((r) => r.team) };
  });
/** `--only map`: the host's mini-map choice reaches everyone, is the same for all, and survives a reopened page. */
async function mapRound() {
  const pick = (key, i) => host.page.locator(`[data-mini=${key}] button`).nth(i).click();
  const words = (d, re) => until(d, ([r]) => new RegExp(r).test(document.querySelector('[data-testid=guest-mini-map]')?.textContent ?? ''), [re.source], 20000);
  // Each guest's own saved pick is the opposite: it must not count.
  for (const g of guests) await ev(g, () => localStorage.setItem('splat-squad:miniMap', JSON.stringify({ on: false, mates: false, foes: false })));
  for (const g of guests) check(await words(g, /your team shows/), `${g.label}: the lobby says the map shows your team (the default)`);
  await pick('on', 1);
  for (const g of guests) check(await words(g, /Mini-map off/), `${g.label}: then that it is off`);
  await pick('on', 0);
  await pick('foes', 0);
  for (const g of guests) check(await words(g, /both teams show/), `${g.label}: then that both teams show`);
  await shot(host, '60-map-host-lobby');
  await shot(guestB, '61-map-guest-lobby-iphone');
  await startRound('the mini-map round', all);
  await ev(host, () => window.__match.holdBots(true));
  await sleep(3000);
  for (const d of all) {
    check(await until(d, () => window.__match.miniMap().shown && window.__match.miniMap().round.foes, null, 30000), `${d.label} has a mini-map with the host's choice`);
    const m = await miniMapOf(d);
    const near = m.teams.map((_, i) => i).filter((i) => i !== m.me && m.who.includes(i));
    check(near.length > 0 && m.off < 1, `${d.label}: dots for ${near.join()} within ${m.off.toFixed(2)} m of where it has them`);
    check(m.color === (m.teams[m.me] === 'pink' ? '#ff2d95' : '#14e0c8') && m.dots.every((q) => q.color === (m.teams[q.index] === 'pink' ? '#ff2d95' : '#14e0c8')), `${d.label}: everyone in their team's colour`);
  }
  await shot(host, '62-map-host');
  await shot(guestB, '63-map-guest-iphone');
  // Opponents near the host's own player: its map shows them; with the choice off (the next round) it must not.
  await guestA.page.close();
  await guestA.open('&join');
  await until(guestA, () => !!document.querySelector('.overlay.lobby input'));
  await guestA.page.locator('.overlay.lobby .play').click();
  check(await until(guestA, () => window.__match?.state?.().phase === 'playing', null, 180000), 'guest A opens the page again');
  await ev(guestA, () => window.__match.resume());
  check(await until(guestA, () => { const m = window.__match.miniMap(); return m.shown && m.round.on && m.round.foes; }, null, 60000), "and still has the host's choice");
  await host.page.locator('[data-testid=end-round]').count();
  await ev(host, () => window.__match.setTimeLeft(1));
  for (const d of all) await until(d, () => !!document.querySelector('.overlay.end'), null, 60000);
  await guestB.page.locator('.end-buttons .play').tap();
  await until(host, () => !!document.querySelector('.overlay.lobby [data-mini=foes]'), null, 90000);
  await pick('foes', 1);
  await startRound('the second mini-map round', all);
  await sleep(3000);
  for (const d of all) {
    const m = await miniMapOf(d);
    check(m.shown && m.who.every((i) => m.teams[i] === m.teams[m.me]), `${d.label}: opponents off: only its own team (${m.who.join() || 'nobody in reach'})`);
  }
}

async function hideRound() {
  const hideOf = (d) => ev(d, () => window.__match.hide());
  await host.page.locator('[data-lobby-mode=hide]').click();
  await ev(host, () => window.__net.options({ ffaSize: 4 }));
  await until(host, () => !!document.querySelector('[data-setting=hide]'), null, 20000);
  // 30 s -> 45 s to hide, 3 -> 5 min to seek, by the lobby's own buttons.
  await host.page.locator('[data-setting=hide] button').last().click();
  await host.page.locator('[data-setting=time] button').last().click();
  check(await until(host, () => { const o = window.__net.inspect().lobby.options; return o.mode === 'hide' && o.settings.hide === 45 && o.settings.time === 300; }, null, 20000), 'the host picks Hide-and-Seek, 45 s to hide and 5 min to seek');
  for (const g of guests)
    check(await until(g, () => /45 s to hide · 5 min to seek · 1 seeker/.test(document.querySelector('[data-testid=guest-settings]')?.textContent ?? '') && !!document.querySelector('.hide-help'), null, 20000), `${g.label} sees the mode and its times in the lobby`);
  await host.page.locator('[data-testid=round-choices]').scrollIntoViewIfNeeded();
  await shot(host, '50-hide-host-lobby');
  await guestB.page.locator('[data-testid=guest-settings]').scrollIntoViewIfNeeded();
  await shot(guestB, '51-hide-guest-lobby-iphone');

  await ev(host, () => window.__net.options({ miniMap: { on: true, mates: true, foes: true } }));
  await startRound('the Hide-and-Seek round', all);
  const meH = (await netOf(host)).me;
  const meA = (await netOf(guestA)).me;
  const h0 = await hideOf(host);
  check(h0.phase === 'hide' && h0.starters.join() === String(meH) && h0.timeLeft <= 45, `the host seeks first, everyone else hides (${h0.timeLeft} s left)`);
  check(await until(host, () => !!document.querySelector('[data-testid=seeker-cover]'), null, 20000), "the seeker's screen is covered");
  check(await ev(host, () => !document.querySelector('.mini-map-card')), 'and has no mini-map over it');
  for (const g of guests) check(await until(g, () => document.querySelector('[data-role=hider]') && !document.querySelector('[data-testid=seeker-cover]') && !document.querySelector('.crosshair'), null, 20000), `${g.label} hides: no cover, no crosshair`);
  check((await ev(guestB, () => !document.querySelector('[data-touch=fire]') && !!document.querySelector('[data-touch=jump]'))), 'the iPhone hider has no Splat! button');
  await shot(host, '52-hide-cover');
  await shot(guestB, '53-hide-hider-iphone');
  await ev(host, () => window.__match.holdBots(true));
  const gap = Math.abs((await hideOf(host)).timeLeft - (await hideOf(guestA)).timeLeft);
  check(gap < 6, `the guests' clock follows (${gap.toFixed(1)} s apart, slow pages included)`);
  await ev(host, () => window.__match.setTimeLeft(2));
  for (const d of all) check(await until(d, () => window.__match.hide().phase === 'seek' && !document.querySelector('[data-testid=seeker-cover]'), null, 60000), `${d.label}: the seeking begins`);
  await ev(host, () => window.__match.setTimeLeft(290));

  for (const d of all) check(await until(d, () => window.__match.miniMap().shown && window.__match.miniMap().dots.length === 0, null, 30000), `${d.label}: a mini-map with nobody on it, though everything was picked`);

  // The host finds guest A.
  check(await paintOutOnHost(meA, meH), 'the host finds guest A');
  for (const d of all) check(await until(d, ([a]) => { const h = window.__match.hide(); return h.seekers.includes(a) && h.hud.hidden === 2 && h.tags[a] && /found/.test(document.querySelector('.splat-feed')?.textContent ?? ''); }, [meA], 20000), `${d.label}: guest A seeks now, 2 still hidden`);
  check(await until(guestA, () => window.__match.hide().hud.role === 'seeker' && document.querySelector('[data-role=seeker]') && document.querySelector('.tank'), null, 30000), 'guest A has the seeker HUD, with paint');
  await shot(guestA, '54-hide-found-guest');
  await until(guestA, () => window.__match.state().player.status === 'ready', null, 60000);
  const shotsOk = async () => (await netOf(host)).fire.ok;
  const ok0 = await shotsOk();
  await ev(guestA, () => window.__paint.fire(2));
  check(await until(host, ([n]) => window.__net.inspect().fire.ok > n, [ok0], 30000), "guest A's paint counts on the host");
  const ok1 = await shotsOk();
  await ev(guestB, () => window.__paint.fire(2));
  await sleep(3000);
  check((await shotsOk()) === ok1 && (await ev(guestB, () => window.__paint.state().shotsFired)) === 0, 'guest B, still hiding, has none');

  // The page above holds its fire by itself; a fire message sent anyway is refused by the host.
  const role0 = (await netOf(host)).fire.role;
  await ev(guestB, () => {
    const [x, y, z] = window.__player.state().feet; const p = { x, y, z };
    window.__net.rawFire([p.x, p.y + 1.2, p.z], [0, 0, -1]);
  });
  check(await until(host, ([n]) => window.__net.inspect().fire.role > n, [role0], 30000), "a raw fire message from guest B (hiding) reaches the host and is refused");
  check((await shotsOk()) === ok1, 'and no paint of it flies there');

  // A dropped connection, then a closed page: the same place and the same role.
  const idA = (await netOf(guestA)).myId;
  await ev(guestA, () => window.__net.drop());
  check(await until(guestA, ([id]) => window.__net.inspect().status === 'open' && window.__net.inspect().myId !== id && window.__match?.hide()?.hud.role === 'seeker', [idA], 60000), 'guest A drops, reconnects and still seeks');
  await guestA.page.close();
  await guestA.open('&join');
  await until(guestA, () => !!document.querySelector('.overlay.lobby input'));
  await guestA.page.locator('.overlay.lobby .play').click();
  check(await until(guestA, ([a]) => { const h = window.__match?.hide?.(); return h && h.phase === 'seek' && h.seekers.includes(a) && window.__net.inspect().me === a && h.hud.role === 'seeker'; }, [meA], 180000), 'guest A opens the page again and is a seeker in its place at once');
  check((await ev(guestA, () => window.__match.settings()?.round.time)) === 300, "with the round's own settings");
  check(await ev(guestA, () => !document.querySelector('[data-testid=seeker-cover]')), 'and no cover');
  await ev(guestA, () => window.__match.resume());

  await ev(host, () => window.__match.setTimeLeft(1));
  for (const d of all) check(await until(d, () => document.querySelector('.overlay.end .round-mode')?.textContent === 'Hide-and-Seek' && /The hiders win!/.test(document.querySelector('.overlay.end').textContent) && /Still hidden: .*Sunny/.test(document.querySelector('[data-testid=still-hidden]')?.textContent ?? ''), null, 60000), `${d.label}: the hiders win, Sunny still hidden`);
  check(await until(guestB, () => /You: hidden for \d+:\d\d/.test(document.querySelector('.overlay.end').textContent), null, 10000), "guest B's results say how long it stayed hidden");
  await shot(host, '55-hide-results-host');
  await shot(guestB, '56-hide-results-iphone');
  await ev(host, () => window.__match.holdBots(false));

  // Play again: the same settings, somebody else's turn.
  await guestB.page.locator('.end-buttons .play').tap();
  await until(host, () => !!document.querySelector('.overlay.lobby'), null, 90000);
  check((await netOf(host)).lobby.options.settings.hide === 45, 'back in the lobby the settings are kept');
  await startRound('the second Hide-and-Seek round', all);
  const h2 = await hideOf(host);
  check(!h2.starters.includes(meH) && h2.starters.length === 1, `somebody else seeks this time (${h2.starters.join()})`);

  // A guest seeks: whatever its page says while its eyes are covered, the host keeps it where it waits.
  const who = h2.starters[0] === (await netOf(guestA)).me ? guestA : h2.starters[0] === (await netOf(guestB)).me ? guestB : null;
  if (check(!!who, 'a guest is the seeker')) {
    const i = h2.starters[0];
    const onHost = () => ev(host, ([k]) => { const b = window.__match.bots().find((x) => x.index === k); return b.feet; }, [i]);
    const flat = (p) => (Array.isArray(p) ? { x: p[0], z: p[2] } : p);
    const from = flat(await onHost());
    await ev(who, () => { const [x, y, z] = window.__player.state().feet; window.__player.teleport(x + 4, y + 0.2, z - 4); });
    await sleep(4000);
    const held = flat(await onHost());
    check(Math.hypot(held.x - from.x, held.z - from.z) < 0.1, `the host keeps the covered ${who.label} where it waits`);
    await ev(host, () => window.__match.setTimeLeft(1));
    check(await until(who, ([x, z]) => { const f = window.__player.state().feet; return window.__match.hide().phase === 'seek' && Math.hypot(f[0] - x, f[2] - z) < 1; }, [from.x, from.z], 60000), `${who.label} starts seeking from there`);
  }

  // The host ends the round from a pause card: results for everyone.
  await ev(guestB, () => window.__net.pause());
  check(await until(guestB, () => /to hide · 5 min to seek/.test(document.querySelector('[data-net=paused] .round-line')?.textContent ?? '') && !document.querySelector('[data-testid=end-round]'), null, 30000), "guest B's pause card shows the round's settings and no End round");
  check(await until(host, () => !!document.querySelector('[data-net=paused] [data-testid=end-round]'), null, 30000), "the host's has End round");
  await shot(host, '57-hide-pause-host');
  await shot(guestB, '58-hide-pause-iphone');
  await host.page.locator('[data-testid=end-round]').click();
  await host.page.locator('[data-testid=end-round]').click();
  for (const d of all) check(await until(d, () => /The host ended the round/.test(document.querySelector('.overlay.end .end-reason')?.textContent ?? ''), null, 60000), `${d.label}: the results, "The host ended the round"`);
}

try {
  // -------------------------------------------------------------------------------------------------------------
  // Lobby
  // -------------------------------------------------------------------------------------------------------------
  await host.open();
  await host.page.locator('[data-net=host]').click();
  check(await until(host, () => window.__net?.inspect().role === 'host' && !!window.__net.inspect().lobby), 'host: "Host a game" opens the lobby as the host');
  check(await until(host, () => !!document.querySelector('.join-address') && !!document.querySelector('svg.qr path')), 'host lobby shows the address to type and a QR code');
  const addressShown = await host.page.locator('.join-address').textContent().catch(() => '');
  note(`address shown: ${addressShown}`);
  if (secure) check(/^https:\/\//.test(addressShown ?? '') && !!(await host.page.$('[data-testid=secure-hint]')), `the lobby shows the secure address for the phones, with the warning explained (${addressShown})`);
  check(await until(host, () => !!document.querySelector('[data-net=host-plays]')?.checked), '"Play on this computer too" is on by default');
  await ev(host, (m) => window.__net.options({ mapId: m.map, level: m.level, teamSize: 2 }), { map, level });

  for (const g of guests) {
    await g.open('&join');
    check(await until(g, () => !!document.querySelector('.overlay.lobby input')), `${g.label}: ?join opens the join form`);
    // The iPhone taps (touch events), the desktop clicks.
    if (g === guestB) await g.page.locator('.overlay.lobby .play').tap();
    else await g.page.locator('.overlay.lobby .play').click();
    check(await until(g, () => window.__net?.inspect().role === 'guest' && !!window.__net.inspect().lobby), `${g.label}: joined and sees the lobby`);
    if (secure) check((await ev(g, () => location.protocol)) === 'https:', `${g.label}: on the secure page (so its relay socket is wss)`);
  }
  check(await until(host, () => window.__net.inspect().lobby?.players.length === 3), 'host lobby lists the three people');
  const lobby = (await netOf(host)).lobby;
  const names = lobby.players.map((p) => `${p.name} (${p.team})`).join(', ');
  check(['Casey', 'Robin', 'Sunny'].every((n) => lobby.players.some((p) => p.name === n)), `names remembered and shown: ${names}`);
  const teamOf = (n) => lobby.players.find((p) => p.name === n)?.team;
  check(teamOf('Casey') === 'pink' && teamOf('Robin') === 'teal' && teamOf('Sunny') === 'pink', 'teams picked automatically (Casey and Sunny Pink, Robin Teal)');
  check(await until(guestA, () => document.querySelectorAll('.lobby-player').length === 3), 'guest lobby shows everyone too');
  const tokenA = await ev(guestA, () => window.__net.token());
  check(/^[A-Za-z0-9_-]{8,64}$/.test(tokenA) && tokenA !== (await ev(guestB, () => window.__net.token())), 'each device has its own reconnect token');
  // Sunny (guest B) trades paint with a bot for a while below: Kid mode (4 splats to paint her out).
  await host.page.locator('[aria-label="Splats to paint Sunny out"] button', { hasText: '4' }).click();
  check(await until(host, () => window.__net.inspect().lobby.players.find((p) => p.name === 'Sunny')?.handicap === 4, null, 10000), 'the host sets a handicap per person (Sunny: 4 splats)');
  await shot(host, '01-host-lobby');
  await shot(guestB, '02-guest-lobby-iphone');

  if (!only) {
  // -------------------------------------------------------------------------------------------------------------
  // Round 1
  // -------------------------------------------------------------------------------------------------------------
  await startRound('the round', all);
  // Plenty of round clock: the checks below take a while at SwiftShader frame rates (the results come at the end).
  await ev(host, () => window.__match.setTimeLeft(1500));
  for (const d of all) {
    const seen = await ev(d, () => window.__sawCountdown);
    check(seen.length > 0, `${d.label} showed the get-ready countdown (${seen.join(' / ')})`);
  }

  const s0 = await stateOf(host);
  const slot = Object.fromEntries(s0.roster.map((r) => [r.name, r.index]));
  note(`roster: ${s0.roster.map((r) => `${r.index} ${r.name} ${r.team}`).join(' · ')}`);
  check(s0.roster.length === 4 && s0.people.filter((p) => p.human).length === 3, '2 vs 2: three people and one paint-bot');
  const botIndex = s0.people.findIndex((p) => !p.human);
  const meA = (await netOf(guestA)).me;
  const meB = (await netOf(guestB)).me;
  check(meA === slot.Robin && meB === slot.Sunny, `each guest plays its own place (Robin ${meA}, Sunny ${meB})`);
  const sA = await stateOf(guestA);
  check(sA.roster.map((r) => r.name).join() === s0.roster.map((r) => r.name).join() && sA.authority === false, 'guests have the same roster (and do not decide)');

  await sleep(2000);
  await shot(guestA, '03-guest-desktop-round');
  await shot(guestB, '04-guest-iphone-round');
  await shot(host, '05-host-round');

  // Everyone sees everyone: the host walks; both guests see it move to where the host is. (The host's own player is
  // kept from being painted out meanwhile, and the host's match is held still before comparing: pages here answer
  // a second or more apart, so comparing a moving player across them would measure the test, not the game.)
  await ev(host, () => window.__match.protect(true));
  const hostFeet0 = (await stateOf(host)).player.feet;
  await ev(host, () => window.__player.keys({ forward: true }));
  await sleep(2500);
  await ev(host, () => {
    window.__player.keys({});
    window.__match.freeze(true);
  });
  await sleep(2500);
  const hostFeet1 = (await stateOf(host)).player.feet;
  const moved = flat(hostFeet1, hostFeet0);
  for (const g of guests) {
    const seen = (await stateOf(g)).people[slot.Casey].feet;
    const off = flat(seen, hostFeet1);
    check(moved > 1 && off < 1, `${g.label} sees the host where it walked (host moved ${moved.toFixed(1)} m, seen ${off.toFixed(2)} m off)`);
  }
  // The bot, held still on the host, is where the host has it on both guests.
  {
    const botHost = (await stateOf(host)).people[botIndex].feet;
    for (const g of guests) {
      const off = flat((await stateOf(g)).people[botIndex].feet, botHost);
      check(off < 1, `${g.label} sees the paint-bot where the host has it (${off.toFixed(2)} m off)`);
    }
  }
  // Guest poses keep arriving while the host's match is held still (it applies them even then).
  {
    const walked = await walk(guestA);
    const off = await hostSeesGuest(guestA, slot.Robin, 1, 15000);
    check(walked > 1 && off < 1, `the host, held still, still follows guest A walking (walked ${walked.toFixed(1)} m, ${off.toFixed(2)} m off)`);
  }
  await ev(host, () => window.__match.freeze(false));
  // ...and a guest walking shows on the host and the other guest.
  const aMoved = await walk(guestA, 2500);
  await sleep(3000);
  const aFeet1 = (await stateOf(guestA)).player.feet;
  for (const d of [host, guestB]) {
    const off = flat((await stateOf(d)).people[slot.Robin].feet, aFeet1);
    check(aMoved > 1 && off < 1, `${d.label} sees guest A where it walked (moved ${aMoved.toFixed(1)} m, ${off.toFixed(2)} m off)`);
  }
  // The bot moves on every screen.
  const botSeen0 = (await stateOf(guestB)).people[botIndex].feet;
  await sleep(3000);
  const botSeen1 = (await stateOf(guestB)).people[botIndex].feet;
  check(flat(botSeen1, botSeen0) > 0.3, 'guest B sees the paint-bot move');

  // Bandwidth and round trip, measured over this stretch of play.
  const traffic = { host: await netOf(host), a: await netOf(guestA), b: await netOf(guestB) };
  note(`host sends ${traffic.host.sentPerSecond} B/s to the relay (broadcasts once; the relay copies to each guest), receives ${traffic.host.receivedPerSecond} B/s`);
  note(`guest A receives ${traffic.a.receivedPerSecond} B/s, sends ${traffic.a.sentPerSecond} B/s, round trip ${traffic.a.rtt} ms`);
  note(`guest B receives ${traffic.b.receivedPerSecond} B/s, sends ${traffic.b.sentPerSecond} B/s, round trip ${traffic.b.rtt} ms`);
  check(traffic.a.receivedPerSecond > 500 && traffic.a.receivedPerSecond < 20000, 'a guest receives a sane amount (0.5-20 kB/s)');

  // Guest B's paint splats the bot while it walks; the host judges the hit where guest B saw the bot (lag
  // compensation), and counts it.
  {
    const statsBefore = (await stateOf(host)).stats[slot.Sunny];
    const fireBefore = (await netOf(host)).fire;
    const landedNow = async () => (await stateOf(host)).stats[slot.Sunny].splatsLanded - statsBefore.splatsLanded;
    let movingHits = 0;
    let fastest = 0;
    // 1. While it walks: guest B follows the bot as it draws it, 2.5 m behind (the bot walks roughly away from the
    //    shot) and fires, leading it a little. The host judges the hit where guest B
    //    saw the bot. Pages here answer about a second late (SwiftShader frames), far over the 250 ms a real game
    //    rewinds, so the cap is raised to 1.4 s for this check and the next (`__net.maxRewind`; the history holds 1.5 s).
    const cap = await ev(host, () => window.__net.maxRewind(1.4));
    // The host's own player can be painted out meanwhile: a bot trading paint with a player nobody can paint out
    // would stand still for good.
    await ev(host, () => window.__match.protect(false));
    let t0 = Date.now();
    let tries = 0;
    const log = [];
    while (Date.now() - t0 < 300000 && movingHits === 0) {
      tries++;
      if ((await stateOf(guestB)).player.status !== 'ready') {
        await until(guestB, () => window.__match.state().player.status === 'ready', null, 20000);
        continue;
      }
      await refill(guestB);
      const before = await landedNow();
      const speeds = await followAndFire(guestB, botIndex, 4500, 6, 2.5);
      await sleep(1500);
      const got = (await landedNow()) - before;
      log.push(`${got}@${speeds.join('/')}`);
      if (got > 0 && speeds.length && Math.min(...speeds) > 1) {
        movingHits += got;
        fastest = Math.max(...speeds);
      }
    }
    const fireMid = (await netOf(host)).fire;
    note(`moving-bot shots: ${tries} tries, rewind cap ${cap} s, last rewind wanted ${fireMid.lastWantMs} ms, used ${fireMid.lastRewindMs} ms; hits@drawn speeds per try: ${log.join(' ')}`);
    // 2. Then paint it out: stand 7 m from it, wherever it is.
    let outs = 0;
    t0 = Date.now();
    let k = 0;
    while (Date.now() - t0 < 180000) {
      const bot = (await stateOf(guestB)).people[botIndex];
      if (bot.status === 'ready') {
        if (k++ % 4 === 0) {
          const me = (await stateOf(guestB)).player.feet;
          const dx = me[0] - bot.feet[0];
          const dz = me[2] - bot.feet[2];
          const l = Math.hypot(dx, dz) || 1;
          const [x, z] = clampSpot(bot.feet[0] + (dx / l) * 7, bot.feet[2] + (dz / l) * 7);
          await ev(guestB, ([x, z]) => window.__player.teleport(x, 0.1, z), [x, z]);
          await hostSeesGuest(guestB, slot.Sunny, 1.5, 15000);
        }
        // Aim where this device draws the bot now (others are drawn a little in the past: what is judged).
        await refill(guestB, 4);
        const now = (await stateOf(guestB)).people[botIndex];
        await aimAndFire(guestB, [now.feet[0], now.feet[1] + 1.0, now.feet[2]], 3);
      }
      await sleep(500);
      outs = (await stateOf(host)).stats[slot.Sunny].paintOuts - statsBefore.paintOuts;
      if (outs >= 1) break;
    }
    const landed = await landedNow();
    await ev(host, () => window.__net.maxRewind(0.25));
    const fire = (await netOf(host)).fire;
    note(`host shot checks for this stretch: ${Object.entries(fire).filter(([key]) => !key.startsWith('last')).map(([key, v]) => `${key} ${v - (fireBefore[key] ?? 0)}`).join(', ')}`);
    if (!check(landed > 0, `guest B's paint splats the bot on the host (${landed} splats landed)`)) await diag(guestB, slot.Sunny);
    check(movingHits > 0, `a guest's paint splats the bot while it walks, judged where the guest saw it (${movingHits} hits, the bot drawn moving at up to ${fastest.toFixed(1)} m/s)`);
    check(fire.ok > fireBefore.ok && fire.reach - fireBefore.reach <= Math.max(2, (fire.ok - fireBefore.ok) / 4), 'the host takes the guest\'s shots (few or no refusals for reach)');
    const hs = await stateOf(host);
    const gs = await stateOf(guestA);
    check(outs >= 1, `guest B paints the bot out and the host counts it (score Pink ${hs.scores.pink} - Teal ${hs.scores.teal})`);
    check(gs.scores.pink === hs.scores.pink && gs.scores.teal === hs.scores.teal, `the other guest shows the same score (${gs.scores.pink}-${gs.scores.teal})`);
    await shot(guestB, '06-guest-splats-bot');
  }

  await ev(host, () => window.__match.protect(true));

  // Guest A (Bloop) puts down a bounce pad: the host and guest B draw it.
  {
    // (Up to three goes: guest A must be in play on the host too, and its skill ready.)
    const padSeen = (d) => until(d, ([i]) => window.__match.state().skillShows.some((k) => k.kind === 'pad' && k.index === i), [meA], 12000);
    let pressed = 0;
    for (let k = 0; k < 3; k++) {
      await until(host, ([i]) => window.__match.state().people[i].status === 'ready', [meA], 30000);
      await ev(guestA, () => window.__match.resume());
      await until(guestA, () => window.__match.state().running && window.__match.state().player.status === 'ready' && window.__player.character().cooldown <= 0, null, 30000);
      await ev(guestA, () => window.__player.skill());
      pressed++;
      if (await padSeen(host)) break;
      note(`no pad on the host after press ${pressed} (guest A running: ${(await stateOf(guestA)).running}): host pad acts ${JSON.stringify((await netOf(host)).fire)}; guest A ${JSON.stringify(await ev(guestA, () => { const c = window.__player.character(); delete c.anim; return c; }))}`);
      await diag(guestA, meA);
    }
    if (!check(await padSeen(host), `host sees guest A's bounce pad (its skill effect; ${pressed} press${pressed > 1 ? 'es' : ''})`)) {
      await diag(guestA, meA);
      note(`guest A skill ${JSON.stringify(await ev(guestA, () => { const c = window.__player.character(); delete c.anim; return c; }))}; host shows ${JSON.stringify((await stateOf(host)).skillShows)}`);
    }
    check(await padSeen(guestB), "guest B sees guest A's bounce pad");
    await shot(guestB, '07-guest-sees-bounce-pad');
  }

  // The host's paint paints guest A out; guest A sees itself painted out, then comes back.
  {
    await ev(guestA, () => window.__player.teleport(16, 0.1, 0, 0));
    await ev(host, () => window.__player.teleport(16, 0.1, 9, 0));
    await sleep(2500);
    let out = false;
    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      const target = (await stateOf(host)).people[slot.Robin];
      if (target.status === 'out') {
        out = true;
        break;
      }
      // Keep guest A standing there (it has no keys held) and fire at its chest.
      await refill(host, 4);
      await aimAndFire(host, [target.feet[0], target.feet[1] + 0.8, target.feet[2]], 3);
      await sleep(600);
    }
    check(out, 'the host paints guest A out (host side)');
    const sawOut = await until(guestA, () => window.__match.state().player.status === 'out', null, 10000);
    check(sawOut, 'guest A sees itself painted out');
    await shot(guestA, '08-guest-painted-out');
    check(await until(guestA, () => window.__match.state().player.status === 'ready', null, 30000), 'guest A comes back into play');
    const offBack = await hostSeesGuest(guestA, slot.Robin, 1.5, 15000);
    if (!check(offBack < 1.5, `the host sees guest A back where it came in (${offBack.toFixed(2)} m off)`)) await diag(guestA, slot.Robin);
  }

  // Gear: guest A walks onto an item; the host's gear says A has it, and A's own HUD too.
  {
    const items = (await ev(host, () => window.__gear.state())).items;
    const it = items.find((i) => i.status === 'resting' && ['bloopPump', 'rapidSplatter', 'hoseSprayer', 'longDrip'].includes(i.gear));
    if (check(!!it, `an item is resting on a spot (${it?.gear})`)) {
      await ev(guestA, ([x, y, z]) => window.__player.teleport(x, y + 0.1, z), it.at);
      const got = await until(host, ([i, g]) => window.__gear.state().people[i].main?.id === g, [slot.Robin, it.gear], 20000);
      if (!check(got, `the host sees guest A pick up the ${it.gear}`)) await diag(guestA, slot.Robin);
      check(await until(guestA, ([i, g]) => window.__gear.state().people[i].main?.id === g, [meA, it.gear], 10000), "guest A's own inventory shows it");
      check(await until(guestB, ([n]) => window.__gear.state().items[n]?.status === 'held', [items.indexOf(it)], 10000), 'guest B sees the item gone from its spot');
      await shot(guestA, '09-guest-gear');
    }
  }

  // Guest A's connection drops (as if the Wi-Fi went): the host keeps its place away (still and shielded), the page
  // reconnects by itself with its device token and carries on in the same place, without loading the round again.
  {
    const before = await netOf(guestA);
    const elapsedBefore = (await stateOf(guestA)).elapsed;
    await ev(
      host,
      ([i]) => {
        window.__sawAway = null;
        window.__awayWatch = setInterval(() => {
          const d = window.__net.inspect().drives.find((x) => x.index === i);
          const p = window.__match.state().people[i];
          if (d?.away && !window.__sawAway) window.__sawAway = { shield: p.shield, connected: d.connected, driven: window.__match.bots().find((b) => b.index === i)?.driven };
        }, 50);
      },
      [meA],
    );
    await ev(guestA, () => window.__net.drop());
    check(await until(host, () => !!window.__sawAway, null, 30000), 'the host notices guest A\'s connection dropped and keeps its place away');
    const away = await ev(host, () => window.__sawAway);
    check(!!away && away.shield > 0 && away.driven !== false, `the place waits still and shielded, not handed to a bot (${JSON.stringify(away)})`);
    await ev(host, () => clearInterval(window.__awayWatch));
    check(await until(guestA, () => window.__net.inspect().status === 'open' && window.__net.inspect().myEpoch !== undefined, null, 60000), 'guest A reconnects by itself');
    const after = await netOf(guestA);
    check(after.me === before.me && after.myId !== before.myId, `same place on a new connection (place ${before.me} → ${after.me}, relay id ${before.myId} → ${after.myId})`);
    check(
      await until(host, ([i, c]) => {
        const d = window.__net.inspect().drives.find((x) => x.index === i);
        return d?.connected && !d.away && d.client === c;
      }, [meA, after.myId], 60000),
      'the host hands the place back to guest A',
    );
    const st = await stateOf(guestA);
    check(st.phase === 'playing' && st.elapsed >= elapsedBefore, `guest A carried on in the same round without loading it again (elapsed ${elapsedBefore.toFixed(1)} → ${st.elapsed.toFixed(1)} s)`);
    await ev(guestA, () => window.__match.resume());
    await until(guestA, () => window.__match.state().running, null, 30000);
    const walked = await walk(guestA);
    const off = await hostSeesGuest(guestA, meA, 1.5, 30000);
    if (!check(walked > 1 && off < 1.5, `after reconnecting the host sees guest A where it walks (moved ${walked.toFixed(1)} m, ${off.toFixed(2)} m off)`)) await diag(guestA, meA);
  }

  // Pause by a guest: everyone stops; the other guest resumes.
  {
    await ev(guestB, () => window.__match.pause());
    check(await until(host, () => window.__match.state().running === false && !!document.querySelector('[data-net=paused]'), null, 10000), 'guest B pausing pauses the host');
    const card = await host.page.locator('.paused-by').textContent().catch(() => '');
    check(/Paused by Sunny/.test(card ?? ''), `host shows "${card}"`);
    check(await until(guestA, () => window.__match.state().running === false, null, 10000), 'guest A is paused too');
    const t1 = (await stateOf(host)).timeLeft;
    const botA = (await stateOf(host)).people[botIndex].feet.join();
    await sleep(2500);
    const t2 = (await stateOf(host)).timeLeft;
    check(t1 === t2 && (await stateOf(host)).people[botIndex].feet.join() === botA, 'while paused the clock and the bot stand still on the host');
    await shot(guestA, '10-paused-by-guest');
    await ev(guestA, () => {
      window.__net.resume();
      window.__match.resume();
    });
    for (const d of all) {
      if (d === guestB) await ev(d, () => window.__match.resume());
      check(await until(d, () => window.__match.state().running === true, null, 15000), `${d.label}: guest A's Resume carries on`);
    }
  }

  // The host's window hidden (its browser stops the game): everyone waits for the host's screen, nobody may resume.
  {
    await ev(host, () => window.__net.hostScreen(true));
    for (const g of guests) check(await until(g, () => !!document.querySelector('[data-net=host-hidden]') && window.__match.state().running === false, null, 15000), `${g.label} shows "Waiting for the host's screen"`);
    await shot(guestB, '11-waiting-for-host-screen');
    await ev(guestA, () => {
      window.__net.resume();
      window.__match.resume();
    });
    await sleep(2500);
    check((await stateOf(host)).running === false && (await stateOf(guestA)).running === false, 'a guest cannot resume while the host\'s window is hidden');
    await ev(host, () => window.__net.hostScreen(false));
    check(await until(guestA, () => !document.querySelector('[data-net=host-hidden]'), null, 15000), 'the waiting card goes when the host\'s window is back');
    await ev(guestA, () => {
      window.__net.resume();
      window.__match.resume();
    });
    for (const d of all) {
      await ev(d, () => window.__match.resume());
      check(await until(d, () => window.__match.state().running === true, null, 20000), `${d.label}: carries on once the host's window is back`);
    }
  }

  // Results on all three, then Play again from a guest takes everyone back to the lobby.
  {
    await ev(host, () => window.__match.setTimeLeft(1));
    for (const d of all) check(await until(d, () => !!document.querySelector('.overlay.end'), null, 60000), `${d.label}: the results screen shows`);
    await shot(guestB, '12-results-iphone');
    await guestA.page.locator('.end-buttons .play').click();
    for (const d of all) check(await until(d, () => !!document.querySelector('.overlay.lobby'), null, 30000), `${d.label}: Play again (from guest A) is back in the lobby`);
    check((await netOf(host)).lobby.players.length === 3, 'the same three people are in the lobby');
  }

  // -------------------------------------------------------------------------------------------------------------
  // Round 2: host only (the PC watches); a guest named like the host keeps that name
  // -------------------------------------------------------------------------------------------------------------
  {
    await host.page.locator('[data-net=host-plays]').click();
    check(await until(host, () => window.__net.inspect().lobby.players.find((p) => p.host)?.plays === false), 'unticking "Play on this computer too" takes the host off the teams');
    const input = guestB.page.locator('.overlay.lobby .name-field input');
    await input.fill('Casey');
    await input.blur();
    check(
      await until(host, () => window.__net.inspect().lobby.players.some((p) => !p.host && p.name === 'Casey'), null, 20000),
      `guest B renamed "Casey" keeps the name while the host doesn't play (${(await netOf(host)).lobby.players.map((p) => p.name).join(', ')})`,
    );
    await shot(host, '13-host-only-lobby');
    await startRound('round 2 (host only)', all);
    const s2 = await stateOf(host);
    note(`roster: ${s2.roster.map((r) => `${r.index} ${r.name} ${r.team}`).join(' · ')}`);
    check(s2.spectator === true && s2.me === -1 && s2.people.filter((p) => p.human).length === 2, `the host takes no place (${s2.people.filter((p) => p.human).length} people and ${s2.people.filter((p) => !p.human).length} paint-bots)`);
    check(s2.roster.some((r) => r.name === 'Casey') && (await netOf(guestB)).me === s2.roster.find((r) => r.name === 'Casey').index, 'guest B plays as "Casey"');
    check(await until(host, () => !!document.querySelector('[data-net=watching]'), null, 15000), 'the host shows the watching bar');
    await host.page.locator('[data-net=watching] button').nth(1).click().catch(() => {});
    await sleep(2500);
    await shot(host, '14-host-watching');

    // Guest A closes its page: its place waits (away) for the away timeout (shortened here), then a paint-bot plays.
    await ev(host, () => window.__net.awayTimeout(4));
    const placeBefore = (await netOf(guestA)).me;
    await guestA.page.close();
    check(await until(host, ([i]) => window.__net.inspect().drives.find((d) => d.index === i)?.connected === false, [placeBefore], 40000), 'host lets guest A\'s place go after the away timeout');
    check(await until(host, ([i]) => window.__match.bots().find((b) => b.index === i)?.driven === false, [placeBefore], 10000), "a paint-bot plays guest A's place meanwhile");
    const botFeet0 = (await stateOf(host)).people[placeBefore].feet;
    await sleep(4000);
    const botFeet1 = (await stateOf(host)).people[placeBefore].feet;
    note(`the stand-in moved ${flat(botFeet1, botFeet0).toFixed(1)} m`);
    await guestA.open('&join');
    await guestA.page.locator('.overlay.lobby .play').click();
    if (!check(await until(guestA, () => window.__match?.state().phase === 'playing' && window.__net.inspect().me >= 0, null, 180000), 'guest A opens the page again and its device token takes it straight into the round')) {
      const n = await netOf(guestA);
      note(`guest A: role ${n.role}, status ${n.status}, myId ${n.myId}, me ${n.me}, error ${n.error}, phase ${(await stateOf(guestA))?.phase}, lobby ${JSON.stringify(n.lobby?.players.map((p) => [p.id, p.name, p.slot, p.connected, p.away]))}`);
      const h = await netOf(host);
      note(`host: lobby ${JSON.stringify(h.lobby?.players.map((p) => [p.id, p.name, p.slot, p.connected, p.away]))}, drives ${JSON.stringify(h.drives)}`);
      await shot(guestA, '15-rejoin-failed');
    }
    const placeAfter = (await netOf(guestA)).me;
    check(placeAfter === placeBefore, `into the same place (${placeBefore} → ${placeAfter})`);
    check(await until(host, ([i]) => window.__match.bots().find((b) => b.index === i)?.driven === true, [placeBefore], 90000), 'the host hands the place back to guest A');
    await ev(guestA, () => window.__match.resume());
    // The guest takes over at the host's spot once the hand-back reaches it (a slow page can take a few seconds).
    const off = await hostSeesGuest(guestA, placeBefore, 1.5, 30000);
    if (!check(off < 1.5, `guest A carries on where the bot left it (${off.toFixed(2)} m)`)) await diag(guestA, placeBefore);
    await shot(guestA, '15-rejoined');
    // Results, then back to the lobby for the Capture the Flag round.
    await ev(host, () => window.__match.setTimeLeft(1));
    for (const d of all) check(await until(d, () => !!document.querySelector('.overlay.end'), null, 60000), `${d.label}: round 2's results show`);
    await guestB.page.locator('.end-buttons .play').tap();
    for (const d of all)
      if (!check(await until(d, () => !!document.querySelector('.overlay.lobby'), null, 90000), `${d.label}: back in the lobby after round 2`))
        note(`${d.label} shows: ${await ev(d, () => JSON.stringify({ overlay: [...document.querySelectorAll('.overlay')].map((e) => e.className), phase: window.__match?.state?.().phase, net: window.__net.inspect().status, lobby: window.__net.inspect().lobby?.phase }))}`);
  }
  }

  if (!only || only === 'flag') await flagRound();
  if (!only || only === 'ffa') {
    if (!only) {
      // Back to the lobby from the flag round's results.
      await guestB.page.locator('.end-buttons .play').tap();
      for (const d of all) check(await until(d, () => !!document.querySelector('.overlay.lobby'), null, 90000), `${d.label}: back in the lobby for Free-for-All`);
    }
    await ffaRound();
  }
  if (only === 'map') await mapRound();
  if (!only || only === 'hide') {
    if (!only) {
      await guestB.page.locator('.end-buttons .play').tap();
      for (const d of all) check(await until(d, () => !!document.querySelector('.overlay.lobby'), null, 90000), `${d.label}: back in the lobby for Hide-and-Seek`);
    }
    await hideRound();
  }

  // The host closes: guests see "The host left".
  {
    await host.page.close();
    for (const g of guests) check(await until(g, () => !!document.querySelector('[data-net=host-left]'), null, 30000), `${g.label} shows "The host left"`);
    await shot(guestB, '16-host-left-iphone');
    await guestB.page.locator('[data-net=host-left] .play').tap();
    if (!check(await until(guestB, () => !!document.querySelector('.overlay.title-page [data-net=host]'), null, 30000), 'its button goes back to the start screen'))
      note(`guest B shows: ${await ev(guestB, () => JSON.stringify({ overlay: [...document.querySelectorAll('.overlay, .hud')].map((e) => e.className), state: window.__match?.state?.(), net: window.__net.inspect().status, left: window.__net.inspect().left }))}`);
  }
} catch (e) {
  check(false, `the script ran to the end (${e.message.split('\n')[0]})`);
}

check(problems.length === 0, `clean consoles${problems.length ? `:\n        ${problems.slice(0, 12).join('\n        ')}` : ''}`);
const relayLines = serverLog.filter((l) => /^\[/.test(l));
if (relayLines.length) note(`host server log (last lines): ${relayLines.slice(-6).join(' | ')}`);
await browser.close();
if (server) server.kill('SIGINT');
console.log(failures.length ? `\n${failures.length} check(s) failed.` : '\nAll checks passed.');
process.exit(failures.length ? 1 : 0);
