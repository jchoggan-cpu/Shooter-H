#!/usr/bin/env node
/**
 * Online play smoke test, run by hand (not in CI): the real Cloudflare worker (online/worker.ts) in Cloudflare's own
 * local runtime (`wrangler dev`), with real pages in headless Chromium, through a small proxy that adds internet lag.
 *
 *   NODE_PATH=$(npm root -g) node scripts/smoke/online.mjs [--lag 40] [--jitter 20] [--shots <folder>] [--map training]
 *
 * Two games at once: room 1 (a desktop host, a guest on an emulated iPhone 13 who opens the invite link) and room 2 (a
 * desktop host and guest, who types the code). Checks: codes differ, each lobby holds only its own people, a wrong
 * code says so, a rude name is replaced; room 1 plays a round where host and guest see each other move; the host's
 * connection breaks (both pages pause and wait, then carry on in the same places); the guest's breaks and comes back;
 * the server restarts mid-round and both find each other again; the host leaving ends room 1 and not room 2. Builds
 * dist-testhooks/ first (`--no-build` skips it). `--lag` is the one-way delay in ms, `--jitter` up to how much more.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createServer, connect } from 'node:net';
import { createRequire } from 'node:module';

const args = {};
process.argv.slice(2).forEach((a, i, all) => a.startsWith('--') && (args[a.slice(2)] = all[i + 1]?.startsWith('--') === false ? all[i + 1] : true));
const lag = Number(args.lag ?? 40);
const jitter = Number(args.jitter ?? 20);
const map = args.map ?? 'training';
const shots = typeof args.shots === 'string' ? args.shots : null;
if (shots) mkdirSync(shots, { recursive: true });
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const INNER = 8787;
const OUTER = 8790;
const base = `http://localhost:${OUTER}`;

let bad = 0;
const check = (ok, what) => {
  if (!ok) bad++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${what}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!args['no-build']) {
  const r = spawnSync('npx', ['vite', 'build'], { env: { ...process.env, SPLAT_TESTHOOKS: '1' }, stdio: ['ignore', 'ignore', 'inherit'] });
  if (r.status) process.exit(1);
}
let server;
async function startServer() {
  server = spawn('npx', ['wrangler', 'dev', '--port', String(INNER), '--ip', '127.0.0.1', '--assets', 'dist-testhooks', '--show-interactive-dev-session=false', '--var', 'X:1'], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  server.stdout.on('data', (d) => (out += d));
  server.stderr.on('data', (d) => (out += d));
  for (let i = 0; i < 120; i++) {
    if (await fetch(`http://127.0.0.1:${INNER}/net-info`).then((r) => r.ok, () => false)) return;
    await sleep(500);
  }
  throw new Error(`wrangler dev did not start:\n${out}`);
}
const stopServer = async () => {
  const gone = new Promise((r) => server.once('exit', r));
  try {
    process.kill(-server.pid, 'SIGKILL');
  } catch {
    // gone already
  }
  await Promise.race([gone, sleep(5000)]);
};

// The internet: every chunk waits `lag` ms plus a little, in order (like TCP), both ways.
// `swallow()`: every connection open now goes dead without a word (Wi-Fi out of range); new ones work.
let era = 0;
const swallow = () => era++;
const proxy = createServer((a) => {
  const mine = era;
  const b = connect(INNER, '127.0.0.1');
  const pipe = (from, to) => {
    let due = 0;
    const queue = [];
    const pump = () => {
      while (queue.length && queue[0].due <= Date.now()) {
        const { d } = queue.shift();
        if (!to.destroyed && mine === era) to.write(d);
      }
      if (queue.length) setTimeout(pump, Math.max(1, queue[0].due - Date.now()));
    };
    from.on('data', (d) => {
      due = Math.max(due, Date.now() + lag + Math.random() * jitter);
      queue.push({ due, d });
      if (queue.length === 1) setTimeout(pump, Math.max(1, due - Date.now()));
    });
    from.on('close', () => setTimeout(() => to.destroy(), lag + jitter + 50));
    from.on('error', () => to.destroy());
  };
  pipe(a, b);
  pipe(b, a);
});
await new Promise((r) => proxy.listen(OUTER, r));
await startServer();

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
async function page(name, path, phone = false) {
  const ctx = await browser.newContext(phone ? { ...devices['iPhone 13'] } : { viewport: { width: 800, height: 450 } });
  const p = await ctx.newPage();
  // Four games drawn in software at once: a click can take a good while to be answered.
  p.setDefaultTimeout(120000);
  p.on('pageerror', (e) => errors.push(`${name}: ${e}`));
  await p.addInitScript((n) => localStorage.setItem('splat-squad:name', n), name);
  await p.goto(`${base}${path}`);
  await p.waitForFunction(() => window.__net, null, { timeout: 120000 });
  p.who = name;
  return p;
}
const see = (p) => p.evaluate(() => window.__net.inspect());
const until = async (p, fn, what, ms = 60000, arg) => {
  const ok = await p.waitForFunction(fn, arg, { timeout: ms, polling: 200 }).then(() => true, () => false);
  check(ok, what);
  if (!ok) console.log(p.who, JSON.stringify(await see(p)).slice(0, 700));
  return ok;
};
const shot = (p, name) => (shots ? p.screenshot({ path: `${shots}/${name}.png`, timeout: 120000 }).catch(() => {}) : null);
const names = (i) => (i.lobby?.players ?? []).map((q) => q.name).sort().join(', ');
const Q = '?testhooks&quality=low';

try {
  console.log(`Lag ${lag}-${lag + jitter} ms each way.`);
  // --- lobbies
  const h1 = await page('Hana', `/${Q}&map=${map}`);
  const h2 = await page('Remy', `/${Q}&map=${map}`);
  await until(h1, () => document.body.innerText.includes('invite link'), 'the start screen offers online play');
  await shot(h1, 'start');
  await h1.click('[data-net=host]');
  await h2.click('[data-net=host]');
  await until(h1, () => window.__net.inspect().status === 'open', 'host 1 has a room');
  await until(h2, () => window.__net.inspect().status === 'open', 'host 2 has a room at the same time');
  const code1 = (await h1.textContent('[data-testid=room-code]')).trim();
  const code2 = (await h2.textContent('[data-testid=room-code]')).trim();
  check(/^\w{3} \w{3}$/.test(code1) && code1 !== code2, `two different codes (${code1}, ${code2})`);
  await shot(h1, 'host-lobby');
  const g1 = await page('Gus', `/${Q}&controls=classic&room=${code1.replace(' ', '')}`, true);
  check((await g1.inputValue('[data-testid=room-code-input]')) === code1, 'the invite link opens the join form with the code filled in');
  await shot(g1, 'join-phone');
  await g1.tap('button.play');
  const g2 = await page('sh1thead', `/${Q}`);
  await g2.click('[data-net=join]');
  await g2.fill('[data-testid=room-code-input]', 'CCC CCC');
  await g2.click('button.play');
  await until(g2, () => document.body.innerText.includes('No game is open with that code'), 'a wrong code gets a clear answer');
  await g2.fill('[data-testid=room-code-input]', code2.toLowerCase());
  await g2.click('button.play');
  await until(h1, () => window.__net.inspect().lobby?.players.length === 2, 'the phone is in room 1');
  await until(h2, () => window.__net.inspect().lobby?.players.length === 2, 'the typed code is in room 2') || console.log('       that page:', await g2.evaluate(() => JSON.stringify([window.__net.inspect().status, window.__net.inspect().error, window.__net.inspect().room, document.querySelector('[data-testid=room-code-input]')?.value])));
  await until(g1, () => window.__net.inspect().lobby?.players.length === 2, 'the phone sees the lobby');
  check(names(await see(h1)) === 'Gus, Hana', `room 1 holds only its people (${names(await see(h1))})`);
  check(names(await see(h2)) === 'Player, Remy', `room 2 too, and the rude name shows as Player (${names(await see(h2))})`);
  await shot(g1, 'guest-lobby-phone');

  // --- a round in room 1
  await h1.evaluate(() => window.__net.options({ teamSize: 2, level: 'rookie' }));
  await h1.click('.start-footer button.play');
  for (const p of [h1, g1]) await until(p, () => window.__match?.state().phase === 'playing', `${p.who} is in the round`, 120000);
  for (const p of [h1, g1]) await p.evaluate(() => window.__player.fakeLock());
  await until(g1, () => window.__match.state().running, 'the round starts for the guest', 120000);
  await until(h1, () => window.__match.state().running, 'and for the host', 120000);
  await h1.evaluate(() => (window.__match.holdBots(true), window.__match.setTimeLeft(290), window.__match.protect(true)));
  const me = await g1.evaluate(() => window.__match.state().me);
  const apart = async () => {
    const a = await g1.evaluate((i) => window.__match.state().people[i].feet, me);
    const b = await h1.evaluate((i) => window.__match.state().people[i].feet, me);
    return Math.hypot(a[0] - b[0], a[2] - b[2]);
  };
  const walk = async (what) => {
    const from = await h1.evaluate((i) => window.__match.state().people[i].feet, me);
    await g1.evaluate(() => (window.__player.look(window.__player.state().yaw + 2.2), window.__player.keys({ forward: true })));
    await sleep(6000);
    await g1.evaluate(() => window.__player.keys({}));
    await sleep(5000);
    const to = await h1.evaluate((i) => window.__match.state().people[i].feet, me);
    const moved = Math.hypot(to[0] - from[0], to[2] - from[2]);
    check(moved > 0.5 && (await apart()) < 1, `${what} (moved ${moved.toFixed(1)} m on the host's screen, ${(await apart()).toFixed(2)} m apart after)`);
  };
  await walk('the host sees the guest walk');
  await shot(g1, 'round-phone');
  const rtt = (await see(g1)).rtt;
  console.log(`       round trip ${rtt} ms (slow software drawing included), guest sends ${(await see(g1)).sentPerSecond} B/s, gets ${(await see(g1)).receivedPerSecond} B/s`);
  check((await see(h2)).lobby.phase === 'lobby', 'room 2 is still in its lobby');

  // --- the host's connection breaks
  await h1.evaluate(() => window.__net.drop());
  await until(g1, () => window.__net.inspect().hostLost, "the host's connection breaks: the guest is told to hang on", 20000);
  await until(h1, () => !window.__net.inspect().hostLost && window.__net.inspect().status === 'open', 'the host gets its room back by itself', 60000);
  await until(g1, () => !window.__net.inspect().hostLost && document.querySelector('[data-net=paused]'), 'the guest is still in and sees the pause', 30000);
  await g1.evaluate(() => (window.__net.resume(), window.__player.fakeLock()));
  await until(h1, () => window.__match.state().running, 'the guest resumes for everyone', 30000);
  await h1.evaluate(() => window.__player.fakeLock());
  await walk('and still walks on the host after that');

  // --- the guest's breaks
  await g1.evaluate(() => window.__net.drop());
  await until(h1, () => window.__net.inspect().lobby.players.some((p) => p.away), 'the guest drops: its place waits', 30000);
  await until(h1, () => window.__net.inspect().lobby.players.length === 2 && window.__net.inspect().lobby.players.every((p) => p.connected && !p.away), 'and it is back in the same place', 60000);
  check((await g1.evaluate(() => window.__match.state().me)) === me, 'same place number');

  // --- the server restarts (an update going live)
  await stopServer();
  await until(h1, () => window.__net.inspect().hostLost, 'the server restarts: the host waits', 40000);
  await startServer();
  await until(h1, () => window.__net.inspect().status === 'open' && !window.__net.inspect().hostLost, 'the host opens the same room again', 80000);
  await until(h1, () => window.__net.inspect().lobby.players.filter((p) => p.connected && !p.away).length === 2, 'the guest finds it again', 60000);
  check((await see(h1)).room === code1.replace(' ', ''), 'same code');
  await until(g1, () => document.querySelector('[data-net=paused]'), 'the guest sees the pause', 30000);
  await g1.evaluate(() => (window.__net.resume(), window.__player.fakeLock()));
  await until(h1, () => window.__match.state().running, 'and the round goes on', 30000);
  await h1.evaluate(() => window.__player.fakeLock());
  await walk('with the guest walking');
  await until(h2, () => window.__net.inspect().lobby?.players.filter((p) => p.connected).length === 2, 'room 2 is together again too', 60000);

  // --- the connection dies silently just as something important is sent
  await h1.evaluate(() => (window.__match.setTimeLeft(0.5), 0));
  swallow();
  await until(h1, () => window.__match.state().phase === 'over', 'time is up on the host while every connection is dead', 30000);
  await until(g1, () => window.__match?.state().phase === 'over', 'the guest still gets the results, after reconnecting', 90000);
  await until(h1, () => window.__net.inspect().status === 'open' && window.__net.inspect().lobby.players.filter((p) => p.connected && !p.away).length === 2, 'both are connected again', 60000);
  await g1.evaluate(() => window.__net.again());
  await until(g1, () => window.__net.inspect().lobby?.phase === 'lobby', 'Play again from the guest: back in the lobby', 30000);
  swallow();
  await h1.evaluate(() => window.__net.play());
  await until(g1, () => window.__match?.state().phase === 'playing', 'the host pressed Play into a dead connection: the guest still gets into the round', 120000);
  await until(h1, () => window.__net.inspect().status === 'open' && window.__match.state().running, 'and the round starts', 120000);

  // --- leaving
  await h1.evaluate(() => window.__net.leave());
  await until(g1, () => document.querySelector('[data-net=host-left]'), 'the host stops: the guest is told', 20000);
  await shot(g1, 'host-left');
  await g1.tap('button.play');
  await until(g1, () => !location.search.includes('room=') && document.querySelector('[data-net=host]'), 'back to the start screen, the used invite gone from the address', 20000);
  check((await see(h2)).status === 'open' && (await see(h2)).lobby.players.length === 2, 'room 2 did not notice');

  // --- the door
  const status = (path, headers = {}) => fetch(`http://127.0.0.1:${INNER}${path}`, { headers }).then((r) => r.status);
  check((await status('/net?room=CFH479')) === 426, 'the relay is for WebSockets only');
  check((await fetch(`${base}/`).then((r) => r.headers.get('content-security-policy'))) === "frame-ancestors 'none'", 'the safety headers are served');
} catch (e) {
  check(false, String(e));
}
check(errors.length === 0, `no page errors ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
proxy.close();
await stopServer();
console.log(bad ? `${bad} FAILED` : 'All online checks passed.');
process.exit(bad ? 1 : 0);
