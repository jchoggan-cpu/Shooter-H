#!/usr/bin/env node
/**
 * Team Splat smoke test, run by hand (not in CI): drives a real round in headless Chromium through the dev-only
 * `?testhooks` hooks and checks the main journey end to end.
 *
 *   1. npm run dev                                  (leave it running)
 *   2. node scripts/smoke/team-splat.mjs [options]  (in a second terminal)
 *
 * Options: --map village (or downtown, station, training) --seconds 60 (game time to play) --level buddy
 *          --size 4 --url http://localhost:5173 --shots <folder> (save screenshots there)
 *          --character whiskers (picked on the start screen: whiskers, bigBonk, pip, glub, zappy, bloop, waddles)
 *          --scale 1 (device pixel ratio for screenshots, e.g. 2)
 *
 * Playwright is not a project dependency (nothing in the game needs it). Install it anywhere and point NODE_PATH
 * at that node_modules folder, e.g. `NODE_PATH=$(npm root -g) node scripts/smoke/team-splat.mjs`; it also needs a
 * Chromium build (`npx playwright install chromium`, once). It renders with SwiftShader, so game time runs at
 * roughly half speed on a slow machine.
 *
 * Checks (exit code 1 if any fails): the page loads with no console errors (the two known upstream deprecation
 * warnings are allowed); the round starts; bots walk and fire paint; Esc-pause freezes the clock, the bots, the
 * player and a paint refill in progress, and Resume carries on; the player can be painted out (painted-out screen)
 * and comes back; the round ends with the results screen.
 * Step 2.5 checks: the character is picked on the start screen (its card, then the store and the player agree);
 * bots look different and animate (walk / jog weights) and pausing freezes their animation; the third-person
 * camera shows the player's character; E uses the skill (cooldown starts, the HUD badge shows it; Big Bonk's stomp
 * knocks nearby bots); a splat makes a bot flinch (hit weight, sway, paint blob); painting a bot out starts a
 * ragdoll that stays above the floor, tumbles, gets up and is cleaned up (no ragdoll slots left in use).
 * Screenshots of those moments are taken with the match held still (`__match.freeze` / `advance`). It prints the score, paint-outs, each bot's stuck
 * count, path-plan failures and rescues, the nav grid build time and the bot step timings.
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const map = args.map ?? 'village';
const seconds = Number(args.seconds ?? 60);
const level = args.level ?? 'buddy';
const size = Number(args.size ?? 4);
const base = args.url ?? 'http://localhost:5173';
const shots = args.shots ?? null;
const character = args.character ?? 'whiskers';
const scale = Number(args.scale ?? 1);
/** More pixels render slower in SwiftShader: give waits on game time that much longer. */
const slow = scale * scale;

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  console.error('Playwright not found. Install it (npm i -g playwright) and run with NODE_PATH=$(npm root -g).');
  process.exit(2);
}

const KNOWN = [/THREE\.Clock: This module has been deprecated/, /using deprecated parameters for the initialization function/];
const NOISE = [/GPU stall/i, /GL Driver/i];
const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}`);
  if (!ok) failures.push(what);
};

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: scale });
const problems = [];
page.on('console', (m) => {
  if (m.type() !== 'error' && m.type() !== 'warning') return;
  const text = m.text();
  if (KNOWN.some((r) => r.test(text)) || NOISE.some((r) => r.test(text))) return;
  problems.push(`${m.type()}: ${text.slice(0, 300)}`);
});
page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
const shot = async (name) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: join(shots, `${name}.png`), timeout: 180000 });
};
const state = () => page.evaluate(() => window.__match.state());
const bots = () => page.evaluate(() => window.__match.bots());
/** Held still: run `sec` more seconds of game time, then hold again (so screenshots catch an exact moment). */
const advance = async (sec) => {
  await page.evaluate((s) => window.__match.advance(s), sec);
  await page.waitForFunction(() => !window.__match.advancing(), null, { timeout: 240000 * slow, polling: 30 });
  await page.waitForTimeout(600);
};
const bot = async (i) => (await bots()).find((x) => x.index === i);

/** Step 2.5: characters, bot bodies, animation, skills, hit reactions and ragdolls. */
async function stepTwoFive() {
  const all = await bots();
  const looks = new Set(all.map((x) => `${x.size}/${x.look.hat}/${x.look.antenna}/${x.look.backpack}`));
  check(looks.size >= Math.min(3, all.length), `bots look different (${looks.size} looks: ${[...looks].join(', ')})`);
  const stepping = all.filter((x) => x.anim.loco.walk + x.anim.loco.jog + x.anim.loco.sprint > 0.3).length;
  check(stepping >= 1, `bots animate their walk (${stepping} of ${all.length} stepping)`);

  // Pausing freezes the animation too.
  await page.evaluate(() => window.__match.pause());
  await page.waitForTimeout(1500); // a SwiftShader frame can take half a second: let the paused frame land
  const p1 = (await bots()).map((x) => `${x.anim.phase}/${x.anim.sway}`).join('|');
  await page.waitForTimeout(1500);
  const p2 = (await bots()).map((x) => `${x.anim.phase}/${x.anim.sway}`).join('|');
  check(p1 === p2, 'pause freezes bot animation');
  await page.evaluate(() => window.__match.resume());

  // Hold the match still from here, third person, next to the nearest bot of the other team.
  await page.evaluate(() => {
    window.__match.freeze(true);
    window.__player.thirdPerson(true);
  });
  await advance(0.3);
  check((await page.evaluate(() => window.__player.character())).visible, 'third person shows the player\'s character');
  const me = await page.evaluate(() => window.__player.state());
  const enemies = (await bots()).filter((x) => x.team === 'teal' && x.status !== 'out');
  enemies.sort((u, v) => Math.hypot(u.feet[0] - me.feet[0], u.feet[2] - me.feet[2]) - Math.hypot(v.feet[0] - me.feet[0], v.feet[2] - me.feet[2]));
  const target = enemies[0];
  const [x, y, z] = target.feet;
  await page.evaluate(([x, y, z]) => {
    window.__player.teleport(x + 1.2, y + 0.02, z + 3.6);
    window.__player.look(Math.atan2(1.2, 3.6), -0.1);
  }, [x, y, z]);
  await advance(0.4);
  await shot('05-third-person');

  // A splat: the bot flinches (hit weight and sway) and wears a paint blob.
  const before = await bot(target.index);
  await page.evaluate((i) => window.__match.splat(i, 0), target.index);
  await advance(0.12);
  const hit = await bot(target.index);
  await shot('06-hit-reaction');
  const sway = Math.hypot(...hit.anim.sway);
  check(hit.hitReactions === before.hitReactions + 1 && (hit.anim.hit > 0 || sway > 0.02) && hit.anim.blobs >= 1, `a splat makes a bot flinch (hit ${hit.anim.hit}, sway ${sway.toFixed(2)}, blobs ${hit.anim.blobs})`);

  // Painted out: a ragdoll tumble, then the get-up, then cleaned up.
  await advance(0.5);
  await page.evaluate((i) => {
    const n = 5;
    for (let k = 0; k < n; k++) window.__match.splat(i, 0);
  }, target.index);
  await advance(0.5);
  const r1 = await bot(target.index);
  const slots = await page.evaluate(() => window.__match.ragdolls());
  await shot('07-ragdoll');
  check(r1.status === 'out' && r1.ragdoll && slots.active >= 1, `painting a bot out starts a ragdoll (${slots.active} of ${slots.cap} slots in use)`);
  await advance(1.0);
  const r2 = await bot(target.index);
  await shot('08-ragdoll-tumble');
  check(r2.ragdollHipsY === null || r2.ragdollHipsY > y - 0.3, `the ragdoll stays above the floor (hips at ${r2.ragdollHipsY} m, floor ${y.toFixed(2)} m)`);
  await advance(0.9);
  const r3 = await bot(target.index);
  await shot('09-get-up');
  check(!r3.ragdoll && r3.anim.tumble.phase !== 'tumble', `the tumble turns into the get-up (${r3.anim.tumble.phase})`);
  await advance(1.5);
  const slotsAfter = await page.evaluate(() => window.__match.ragdolls());
  // Others may be tumbling right now (the bots paint each other out too): only those may hold a slot.
  const outNow = (await bots()).filter((b) => b.ragdoll).length + ((await state()).player.status === 'out' ? 1 : 0);
  check(!(await bot(target.index)).ragdoll && slotsAfter.active <= outNow, `ragdolls are cleaned up (${slotsAfter.active} in use by ${outNow} tumbling, ${slotsAfter.started} started, ${slotsAfter.refused} fell back to the flop)`);

  // The skill (E), next to another bot of the other team.
  const near = (await bots()).filter((x) => x.team === 'teal' && x.status !== 'out' && x.index !== target.index)[0] ?? (await bot(target.index));
  await page.evaluate(([x, y, z]) => {
    window.__player.teleport(x + 1.4, y + 0.02, z + 1.8);
    window.__player.look(Math.atan2(1.4, 1.8), -0.12);
  }, near.feet);
  await advance(0.3);
  const knocksBefore = (await bots()).reduce((n, b) => n + b.knocks, 0);
  await page.evaluate(() => window.__player.skill());
  await advance(0.2);
  await shot('10-skill');
  const ch = await page.evaluate(() => window.__player.character());
  check(ch.uses === 1 && ch.cooldown > 0, `E uses ${ch.skill} (cooldown ${ch.cooldown.toFixed(1)} s)`);
  const badge = await page.evaluate(() => document.querySelector('.skill-badge')?.textContent ?? '');
  check(/\d+s/.test(badge), `the HUD skill badge shows the cooldown (${badge})`);
  if (ch.skill === 'stomp') {
    const knocks = (await bots()).reduce((n, b) => n + b.knocks, 0);
    check(knocks > knocksBefore, `the stomp knocks bots off balance (${knocks - knocksBefore} knocked)`);
  }
  await advance(0.3);
  await shot('11-skill-after');

  // Back to normal play.
  await page.evaluate(() => {
    window.__player.thirdPerson(false);
    window.__match.freeze(false);
  });
}

const waitGame = (t) => page.waitForFunction((t) => window.__match.state().elapsed >= t, t, { timeout: Math.max(120000, t * 4000) * slow, polling: 250 });

try {
  await page.goto(`${base}/?testhooks&map=${map}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__match && window.__player && window.__paint, null, { timeout: 60000 });
  await page.waitForTimeout(3000);
  await shot('01-start-screen');

  // Pick the character on the start screen (its card), then check the store and the player agree.
  await page.evaluate((id) => document.querySelector(`[data-character=${id}]`)?.click(), character);
  await page.waitForFunction((id) => window.__player?.character?.().id === id, character, { timeout: 60000 });
  check(true, `picked ${character} on the start screen`);
  await page.waitForTimeout(2500);
  await shot('01b-picker');

  await page.evaluate((o) => window.__match.start(o), { teamSize: size, level, handicap: 3 });
  await page.waitForFunction(() => window.__match.state().running, null, { timeout: 60000 });
  const s0 = await state();
  check(s0.phase === 'playing' && s0.roster.length === size * 2, `round started on ${map}: ${size} vs ${size}, ${level}`);
  const start = await bots();

  // Play.
  const half = seconds / 2;
  await waitGame(half);
  await shot('02-mid-match');

  // Pause: start a refill (fire a few, then R), hold W, pause at once, and check nothing moves for 2 s.
  await page.evaluate(() => window.__paint.fire(4));
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    window.__paint.reload();
    window.__player.keys({ forward: true });
  });
  await page.waitForTimeout(150);
  await page.evaluate(() => window.__match.pause());
  await page.waitForTimeout(300);
  const snap = () =>
    page.evaluate(() => ({
      s: window.__match.state(),
      b: window.__match.bots().map((x) => x.feet.join(',')),
      p: window.__player.state().feet.join(','),
      t: window.__paint.state(),
    }));
  const a = await snap();
  await page.waitForTimeout(2000);
  const b = await snap();
  check(a.s.timeLeft === b.s.timeLeft && !b.s.running, `pause freezes the clock (${a.s.timeLeft.toFixed(2)} s left)`);
  check(a.b.join('|') === b.b.join('|'), 'pause freezes every bot');
  check(a.p === b.p, 'pause freezes the player (W held)');
  check(a.t.refilling === b.t.refilling && a.t.shots === b.t.shots, `pause freezes the paint tank (refilling ${a.t.refilling}, ${a.t.shots} shots)`);
  await page.evaluate(() => {
    window.__player.keys({});
    window.__match.resume();
  });
  await page.waitForTimeout(1500);
  const c = await state();
  check(c.running && c.timeLeft < b.s.timeLeft, 'resume carries on');

  await stepTwoFive();

  // Painted out (once the spawn shield is gone), then back in.
  await page.waitForFunction(() => {
    const p = window.__match.state().player;
    return p.status === 'ready' && p.shield <= 0;
  }, null, { timeout: 120000 * slow });
  const enemy = (await state()).roster.find((r) => r.team === 'teal').index;
  await page.evaluate((e) => {
    const n = window.__match.state().player.hitsToOut;
    for (let i = 0; i < n; i++) window.__match.splat(0, e);
  }, enemy);
  check((await state()).player.status === 'out', 'the player can be painted out');
  await shot('03-painted-out');
  await page.waitForFunction(() => window.__match.state().player.status === 'ready', null, { timeout: 120000 * slow });
  check(true, 'the player comes back after the countdown');

  // Rest of the round.
  await waitGame(seconds);
  const end = await bots();
  const s1 = await state();
  const moved = end.map((x, i) => Math.hypot(x.feet[0] - start[i].feet[0], x.feet[2] - start[i].feet[2]));
  check(moved.filter((d) => d > 3).length >= Math.ceil(end.length * 0.75), `bots walk (moved: ${moved.map((d) => d.toFixed(0)).join(', ')} m)`);
  check(s1.shots.slice(1).reduce((x, y) => x + y, 0) > 0, `bots fire paint (shots: ${s1.shots.slice(1).join(', ')})`);
  console.log(`      score pink ${s1.scores.pink} - teal ${s1.scores.teal} after ${s1.elapsed.toFixed(0)} s of game time`);
  console.log(`      stuck per bot: ${end.map((x) => x.stuck).join(', ')}; plan failures: ${end.map((x) => x.planFails).join(', ')}; rescues: ${end.map((x) => x.rescues).join(', ')}`);
  console.log(`      nav grid: ${s1.navNodes} reachable nodes in ${s1.navMs} ms; bot step ${s1.botStepMs} ms average, ${s1.botStepMaxMs} ms worst (sight ${s1.sightMaxMs}, plan ${s1.planMaxMs})`);

  // End of the round.
  await page.evaluate(() => window.__match.setTimeLeft(1));
  await page.waitForFunction(() => window.__match.state().phase === 'over', null, { timeout: 60000 });
  await page.waitForSelector('.overlay.end', { timeout: 30000 });
  check(true, 'the round ends with the results screen');
  await page.waitForTimeout(500);
  await shot('04-end-screen');
} catch (e) {
  check(false, `ran to the end (${e.message.split('\n')[0]})`);
}

check(problems.length === 0, `console clean apart from the two known warnings${problems.length ? `:\n  ${problems.slice(0, 10).join('\n  ')}` : ''}`);
await browser.close();
console.log(failures.length ? `\n${failures.length} check(s) failed.` : '\nAll checks passed.');
process.exit(failures.length ? 1 : 0);
