#!/usr/bin/env node
/**
 * Team Splat smoke test, run by hand (not in CI): drives a real round in headless Chromium through the dev-only
 * `?testhooks` hooks and checks the main journey end to end.
 *
 *   1. npm run dev                                  (leave it running)
 *   2. node scripts/smoke/team-splat.mjs [options]  (in a second terminal)
 *
 * Options: --map village (or downtown, park, station, training) --seconds 60 (game time to play) --level buddy
 *          --size 4 --url http://localhost:5173 --shots <folder> (save screenshots there)
 *          --character whiskers (picked on the start screen: whiskers, bigBonk, pip, glub, zappy, bloop, waddles)
 *          --scale 1 (device pixel ratio for screenshots, e.g. 2)
 *          --mode flag (Capture the Flag instead of Team Splat; see "Capture the Flag checks" below)
 *          --mode ffa (Free-for-All; see "Free-for-All checks" below) --players 6 (Free-for-All, Hide-and-Seek: 4, 6 or 8)
 *          --mode hide (Hide-and-Seek) --mode settings (the round's length and target): short journeys of their own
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
 * Step 2.6 checks (gear): the map has its pickup spots with every item resting on one; walking over an item picks it
 * up (toast); the Paint Popper counts its balls for the Lucky Glob; each pickup blaster fires and uses its own paint, and runs dry back to the Paint Popper (the item comes
 * back later); a water balloon flies and splashes; a mine arms and pops on someone of the other team; a pop-up
 * shield stops paint and wears down; gear drops when its holder is painted out, lies there and goes back to a spot;
 * bots pick up and use gear during the round. With --shots it also saves the gear lineup (?lineup=gear).
 * Capture the Flag checks (--mode flag; they replace the Step 2.5 / 2.6 checks, which are Team Splat's): the round
 * starts in flag mode (state, flag chips, both flags at home, the clock, the mode on the pause screen); the player
 * walks into the enemy flag (teleported by the hooks) and carries it (banner, slower, the pointer says Home); a
 * carrier teleported home drops it where they were (no free capture); carrying it on the home pad (handed over there
 * by the hooks) captures (score 1, feed line); a carrier painted out drops the flag on the ground (return ring),
 * the other team's paint-out counted as a carrier stop; a bot carrying the player's flag is painted out and the
 * player walks into the dropped flag, which goes home (a return); a dropped flag goes home by itself when its
 * timer runs out (fast-forwarded); bots grab and carry a flag on their own during the round (a soft check: it
 * reports, but does not fail the run); bots take gear in a flag round too; the results screen shows Flag Hero and
 * Best Defender.
 * Free-for-All checks (--mode ffa; they replace the Step 2.5 / 2.6 checks too): the round starts in ffa mode with
 * --players people, every one with a different paint colour and their own side, nobody's spawn spot shared; the
 * HUD shows the mode line and the leaderboard pills and no flag chips; the pause screen names the mode; a bot
 * painting out another bot scores one point for that bot (feed line, leaderboard); the player painting out a bot
 * scores (points, the player's pill, the leaderboard order); bots take gear and paint each other out on their own
 * during the round (a bot's points above 0 is a soft check); the results screen shows the ranking (podium) with
 * colours, the mode and the Free-for-All awards (Most Paint-Outs, Best Dodger).
 * Hide-and-Seek checks (--mode hide, a journey of its own, two rounds): the mode card and its steppers; round 1 the player
 * seeks: the cover hides the map (behind the pause card too), no walking or looking, bots walk to separate spots and keep
 * still, then the cover goes; the small tank; a bot splatted is found, changes side and colour and searches; the hiders
 * win on time. Round 2 it is a bot's turn: the player hides (no crosshair, tank or paint, no names of hiders), the
 * seeker bots search for --seconds (soft: how many places they checked, whom they found), noises come, the player is found
 * and seeks, everyone found ends it with the seekers winning.
 * Settings checks (--mode settings): a Team Splat round with a target of 5 ends at 5; one with no target and 2 minutes goes
 * past 25 and ends on time; one with no time limit shows it; the picks are remembered after a reload.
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
const mode = ['flag', 'ffa', 'hide', 'settings'].includes(args.mode) ? args.mode : 'splat';
/** Free-for-All: how many people in the round (4, 6 or 8). */
const ffaSize = Number(args.players ?? 6);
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
/** A check that reports but never fails the run (things that depend on how the bots happen to play). */
const soft = (ok, what) => console.log(`${ok ? 'ok  ' : 'SOFT'}  ${what}`);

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
/** While frozen: queues n shots in the same moment the match starts running again (queued shots are dropped while it
 * holds still), then advances `sec`. */
const fireAdvance = async (n, sec) => {
  await page.evaluate(([n, s]) => {
    window.__match.advance(s);
    window.__paint.fire(n);
  }, [n, sec]);
  await page.waitForFunction(() => !window.__match.advancing(), null, { timeout: 240000 * slow, polling: 30 });
  await page.waitForTimeout(600);
};
/** While the match is held still: steps it on until the player is back in play (painted out or not yet in). */
const backInPlay = async () => {
  for (let k = 0; k < 40 && (await page.evaluate(() => window.__match.state().player.status)) !== 'ready'; k++) await advance(1);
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
  // Follow the tumble in small steps while it happens: the hips stay above the floor every time they are sampled, and
  // the tumble turns into the get-up (both must actually be seen, or the checks fail).
  let hipsSeen = 0;
  let lowest = Infinity;
  let sawGetUp = false;
  let tumbleShot = false;
  for (let k = 0; k < 40 && !sawGetUp; k++) {
    await advance(0.1);
    const r = await bot(target.index);
    if (r.ragdoll && r.ragdollHipsY !== null) {
      hipsSeen++;
      lowest = Math.min(lowest, r.ragdollHipsY);
      if (!tumbleShot && hipsSeen >= 4) {
        await shot('08-ragdoll-tumble');
        tumbleShot = true;
      }
    }
    if (r.anim.tumble.phase === 'getUp') {
      sawGetUp = true;
      await shot('09-get-up');
    }
  }
  check(hipsSeen >= 3 && lowest > y - 0.3, `the ragdoll stays above the floor while it tumbles (${hipsSeen} samples, lowest hips ${Number.isFinite(lowest) ? lowest.toFixed(2) : 'none'} m, floor ${y.toFixed(2)} m)`);
  check(sawGetUp, `the tumble turns into the get-up (${sawGetUp ? 'getUp seen' : 'never seen'})`);
  await advance(1.5);
  const slotsAfter = await page.evaluate(() => window.__match.ragdolls());
  // Others may be tumbling right now (the bots paint each other out too): only those may hold a slot.
  const outNow = (await bots()).filter((b) => b.ragdoll).length + ((await state()).player.status === 'out' ? 1 : 0);
  check(!(await bot(target.index)).ragdoll && slotsAfter.active <= outNow, `ragdolls are cleaned up (${slotsAfter.active} in use by ${outNow} tumbling, ${slotsAfter.started} started, ${slotsAfter.refused} fell back to the flop)`);

  // The skill (E), next to another bot of the other team; first back in play if the bots painted the player out.
  for (let k = 0; k < 12 && (await state()).player.status === 'out'; k++) await advance(1);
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

/** Step 2.6: pickups, every blaster, balloons, mines, shields, drops and respawns. */
async function stepTwoSix() {
  const g = (f, a) => page.evaluate(f, a);
  const gs = () => g(() => window.__gear.state());
  const spots = await g(() => window.__gear.spots());
  const s0 = await gs();
  check(spots.length >= 10 && s0.items.length >= 7, `the map has ${spots.length} pickup spots and ${s0.items.length} items`);
  // The bots' paint bounces off the player until the mine check: switched on first, so nobody can paint the player
  // out between seeing them back in play and holding the match still.
  await g(() => window.__match.protect(true));
  await page.waitForFunction(() => window.__match.state().player.status === 'ready', null, { timeout: 120000 * slow });
  await g(() => window.__match.freeze(true));
  check((await state()).player.status === 'ready', 'the player is in play for the gear checks');

  // Walk over an item: picked up, with a toast.
  // Read the items again now the match is held still: bots may have taken every one listed earlier.
  const items = (await gs()).items;
  const drip =
    items.find((it) => it.gear === 'longDrip' && it.status === 'resting') ??
    items.find((it) => it.status === 'resting' && it.gear !== 'waterBalloons') ??
    items.find((it) => it.status === 'resting');
  if (!drip) throw new Error(`no item resting on a spot for the pickup check (${items.map((it) => `${it.gear}:${it.status}`).join(', ')})`);
  await g(([x, y, z]) => {
    window.__player.teleport(x + 2.6, y + 0.02, z);
    window.__player.look(Math.PI / 2, -0.22);
  }, drip.at);
  await advance(0.4);
  await shot('20-pickup-spot');
  await g(([x, y, z]) => window.__player.teleport(x, y + 0.02, z), drip.at);
  await advance(0.4);
  const got = (await gs()).people[0];
  const toast = await g(() => document.querySelector('.gear-toast')?.textContent ?? '');
  check(got.main?.id === drip.gear || got.extra?.id === drip.gear, `walking over the ${drip.gear} picks it up (toast: "${toast}")`);

  // Every pickup blaster fires and uses its own paint; the starter view for comparison.
  await g(() => window.__gear.select('starter'));
  await advance(0.3);
  await g(() => window.__player.look(0.3, 0.02));
  await advance(0.3);
  await shot('21-starter-first-person');
  // The Paint Popper: every 8th ball is a Lucky Glob (the charm shows the next one).
  const pop0 = (await gs()).people[0].starterShots;
  await fireAdvance(10, 2.2);
  const pop1 = (await gs()).people[0];
  check(pop1.starterShots - pop0 >= 8, `the Paint Popper fires and counts its balls for the Lucky Glob (${pop1.starterShots - pop0} fired, lucky next: ${pop1.luckyNext})`);
  for (const id of ['bloopPump', 'rapidSplatter', 'hoseSprayer', 'longDrip']) {
    await g((id) => window.__gear.give(id), id);
    await advance(0.2);
    const before = (await gs()).people[0];
    const fired0 = (await g(() => window.__paint.state())).shotsFired;
    await fireAdvance(3, id === 'longDrip' ? 3.5 : 1.2);
    const after = (await gs()).people[0];
    const fired = (await g(() => window.__paint.state())).shotsFired - fired0;
    check(before.main?.id === id && fired > 0 && after.main?.paint < before.main?.paint, `${id} fires (${fired} shots, paint ${before.main?.paint} → ${after.main?.paint})`);
    if (id === 'hoseSprayer') {
      await fireAdvance(6, 0.12);
      await shot('22-hose-stream');
      await advance(0.6);
    }
  }
  // Running dry: back to the Paint Popper, and the item waits to come back. First away from the blasters the swaps
  // dropped at the player's feet (with an empty main slot they would be picked straight up again, rightly).
  const here = (await g(() => window.__player.state())).feet;
  const resting = (await gs()).items.filter((it) => it.status === 'resting');
  const free = (sp) => !resting.some((it) => Math.hypot(it.at[0] - sp.position[0], it.at[2] - sp.position[2]) < 0.5);
  const away = spots.find((sp) => Math.hypot(sp.position[0] - here[0], sp.position[2] - here[2]) > 6 && free(sp)) ?? spots[0];
  await g(([x, y, z]) => window.__player.teleport(x, y + 0.02, z), away.position);
  await advance(0.3);
  const dripId = (await gs()).people[0].main?.id;
  for (let k = 0; k < 12 && (await gs()).people[0].main?.id === dripId; k++) await fireAdvance(4, 2.5);
  const dry = await gs();
  const dryItem = dry.items.find((it) => it.gear === dripId);
  check(!dry.people[0].main && dry.people[0].active === 'starter' && dryItem?.status === 'waiting', `a blaster run dry goes back to the Paint Popper and its item waits to respawn (${dryItem?.status})`);

  // HUD and third person with gear.
  await g(() => {
    window.__gear.give('rapidSplatter');
    window.__gear.give('waterBalloons');
  });
  await advance(0.3);
  await shot('23-hud-with-gear');
  const card = await g(() => document.querySelector('.gear-card')?.textContent ?? '');
  check(/Buzz Blaster/.test(card) && /Water Balloons/.test(card), `the HUD gear card shows the gear (${card.replace(/\s+/g, ' ').trim()})`);
  await g(() => {
    window.__player.thirdPerson(true);
    window.__player.look(2.6, -0.12);
  });
  await advance(0.4);
  await shot('24-third-person-gear');
  await g(() => window.__player.thirdPerson(false));

  // A water balloon at the nearest enemy: in flight, then a splash.
  const me = await g(() => window.__player.state());
  const enemies = (await bots()).filter((x) => x.team === 'teal' && x.status !== 'out' && x.shield <= 0);
  enemies.sort((u, v) => Math.hypot(u.feet[0] - me.feet[0], u.feet[2] - me.feet[2]) - Math.hypot(v.feet[0] - me.feet[0], v.feet[2] - me.feet[2]));
  const foe = enemies[0];
  await g(([x, y, z]) => {
    window.__player.teleport(x + 6, y + 0.02, z + 0.5);
    window.__player.look(Math.atan2(6, 0.5), 0.05);
  }, foe.feet);
  await advance(0.3);
  const hits0 = (await bot(foe.index)).hits;
  const placed0 = (await g(() => window.__paint.state())).splatsPlaced;
  await g(() => window.__gear.use());
  await advance(0.25);
  await shot('25-balloon-in-flight');
  await advance(1.4);
  await shot('26-balloon-splash');
  const hits1 = (await bot(foe.index)).hits;
  const placed1 = (await g(() => window.__paint.state())).splatsPlaced;
  check(placed1 > placed0 || hits1 !== hits0, `a water balloon flies and splashes (splats ${placed0} → ${placed1}, ${foe.name} splats ${hits0} → ${hits1})`);

  // The other team's mine: arms, then pops on the player walking up to it.
  await backInPlay();
  const foe2 = (await bots()).find((x) => x.team === 'teal' && x.status !== 'out');
  await g((i) => window.__gear.give('splatMine', i), foe2.index);
  await g((i) => window.__gear.useFor(i, 0), foe2.index);
  const mine = (await gs()).mines.find((m) => m.team === 'teal');
  check(!!mine, `a bot drops a mine (${mine ? mine.status : 'none'})`);
  if (mine) {
    await g(([x, y, z]) => {
      window.__player.teleport(x + 4.2, y + 0.02, z + 0.3);
      window.__player.look(Math.atan2(4.2, 0.3), -0.35);
    }, mine.at);
    await advance(1.3);
    await shot('27-mine-armed');
    const armed = (await gs()).mines.find((m) => m.id === mine.id);
    await g(() => window.__match.protect(false));
    const hitsBefore = (await state()).player.hits;
    const outsBefore = (await state()).player.status;
    await g(([x, y, z]) => window.__player.teleport(x + 0.8, y + 0.02, z), mine.at);
    await advance(0.6);
    const after = await state();
    const gone = !(await gs()).mines.find((m) => m.id === mine.id);
    await g(() => window.__match.protect(true));
    check(armed?.status === 'armed' && gone && (after.player.hits > hitsBefore || after.player.status !== outsBefore || after.player.shield > 0), `the mine arms and pops on the player (splats ${hitsBefore} → ${after.player.hits}, ${after.player.status})`);
  }

  // A shield: an enemy opens one facing the player, paint stops on it and wears it down (the mine may have painted
  // the player out: the match is held still, so step it on until they are back).
  await backInPlay();
  const foe3 = (await bots()).find((x) => x.team === 'teal' && x.status !== 'out');
  // Try each side of the bot (something on the map may stand in the way on one side); the first side where paint
  // reaches the shield counts.
  let opened = false;
  let shieldNote = 'no side tried';
  let shieldWorn = false;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const at = (await bots()).find((x) => x.index === foe3.index).feet;
    await g(([x, y, z]) => window.__player.teleport(x, y + 0.02, z), [at[0] + dx * 4, at[1], at[2] + dz * 4]);
    await g((i) => window.__gear.give('popShield', i), foe3.index);
    // The bot faces the player: forward is (-sin yaw, -cos yaw) in the camera convention.
    await g(([i, yaw]) => window.__gear.useFor(i, yaw), [foe3.index, Math.atan2(-dx, -dz)]);
    const sh = (await gs()).shields.filter((x) => x.team === 'teal').at(-1);
    if (!sh) continue;
    opened = true;
    await g(([x, y, z]) => {
      window.__player.look(Math.atan2(window.__player.state().feet[0] - x, window.__player.state().feet[2] - z), 0.05);
    }, sh.at);
    await g(() => window.__gear.select('starter'));
    await advance(0.2);
    await fireAdvance(6, 1.0);
    const sh2 = (await gs()).shields.find((x) => x.id === sh.id);
    const last = (await g(() => window.__paint.state())).lastHit.kind;
    shieldNote = `health ${sh.health} → ${sh2 ? sh2.health : 'popped'}, last hit ${last}, side ${dx},${dz}`;
    if (!sh2 || sh2.health < sh.health) {
      shieldWorn = true;
      await shot('28-shield-painted');
      break;
    }
  }
  check(opened, 'a bot opens a pop-up shield');
  if (opened) check(shieldWorn, `paint stops on the shield and wears it down (${shieldNote})`);

  // Drops: a bot holding gear is painted out; it lies there, then goes back to a spot.
  const foe4 = (await bots()).find((x) => x.team === 'teal' && x.status !== 'out' && x.shield <= 0) ?? (await bots()).find((x) => x.team === 'teal');
  await g((i) => window.__gear.give('hoseSprayer', i), foe4.index);
  await g(([x, y, z]) => {
    window.__player.teleport(x + 3.2, y + 0.02, z + 1.5);
    window.__player.look(Math.atan2(3.2, 1.5), -0.3);
  }, foe4.feet);
  await advance(0.2);
  await g((i) => {
    for (let k = 0; k < 6; k++) window.__match.splat(i, 0);
  }, foe4.index);
  await advance(0.6);
  const dropped = (await gs()).items.find((it) => it.gear === 'hoseSprayer');
  await shot('29-dropped-item');
  check(dropped?.status === 'dropped' && Math.hypot(dropped.at[0] - foe4.feet[0], dropped.at[2] - foe4.feet[2]) < 3, `gear drops where its holder was painted out (${dropped?.status} at ${dropped?.at})`);
  // Move away so nobody grabs it, then wait for it to go back.
  await g(([x, y, z]) => window.__player.teleport(x, y + 0.02, z), me.feet);
  const t0 = (await state()).elapsed;
  await advance(21);
  const back = (await gs()).items.find((it) => it.id === dropped.id);
  check(back.status === 'resting' || back.status === 'held', `dropped gear goes back to a pickup spot after it lies there (${back.status} after ${((await state()).elapsed - t0).toFixed(0)} s)`);
  const waited = (await gs()).items.find((it) => it.gear === dripId);
  check(waited.status !== 'waiting', `the used-up ${dripId} has come back (${waited.status})`);
  await g(() => {
    window.__match.protect(false);
    window.__match.freeze(false);
  });
}

/** Capture the Flag (--mode flag): grab, carry, capture, drops, returns, auto-return. The match is held still. */
async function flagChecks() {
  const g = (f, a) => page.evaluate(f, a);
  const flags = () => g(() => window.__match.flags());
  const me = () => g(() => window.__player.state());
  /** Stand at (x, z) facing the point (tx, tz). */
  const standLooking = (x, y, z, tx, tz, pitch = -0.12) =>
    g(([x, y, z, tx, tz, pitch]) => {
      window.__player.teleport(x, y + 0.02, z);
      window.__player.look(Math.atan2(-(tx - x), -(tz - z)), pitch);
    }, [x, y, z, tx, tz, pitch]);
  const f0 = await flags();
  check(!!f0 && f0.pink.status === 'home' && f0.teal.status === 'home', `both flags start at home (pink ${f0?.pink.home.join(', ')}, teal ${f0?.teal.home.join(', ')})`);
  check((await g(() => document.querySelectorAll('.flag-chips .flag-chip').length)) === 2, 'the HUD shows two flag chips');
  await g(() => window.__match.pause());
  await page.waitForSelector('.overlay.pause', { timeout: 30000 });
  const pauseText = await g(() => document.querySelector('.overlay.pause')?.textContent ?? '');
  check(/Capture the Flag/.test(pauseText), 'the pause screen names the mode (Capture the Flag)');
  await shot('flag-00-pause');
  await g(() => window.__match.resume());
  await page.waitForTimeout(1000);

  await g(() => {
    window.__match.protect(true);
    window.__match.freeze(true);
  });
  for (let k = 0; k < 20 && (await state()).player.status !== 'ready'; k++) await advance(1);
  await g(() => {
    window.__match.sendHome('pink');
    window.__match.sendHome('teal');
  });
  const pinkHome = f0.pink.home;
  const tealHome = f0.teal.home;

  // A look at the enemy base from a few metres away: pad, flag, beam.
  await standLooking(tealHome[0] + 6, tealHome[1], tealHome[2] + 7, tealHome[0], tealHome[2]);
  await advance(0.3);
  await shot('flag-01-enemy-flag');

  // Grab: walk into the teal flag.
  await standLooking(tealHome[0], tealHome[1], tealHome[2], pinkHome[0], pinkHome[2]);
  await advance(0.3);
  const f1 = await flags();
  check(f1.teal.status === 'carried' && f1.teal.carrier === 0 && f1.carrying === 'teal', `walking into the teal flag grabs it (${f1.teal.status}, carrier ${f1.teal.carrier})`);
  check(f1.speedScale < 1, `the carrier is slower (speed x${f1.speedScale})`);
  const banner = await g(() => document.querySelector('.flag-banner')?.textContent ?? '');
  check(/You have the flag/.test(banner), `the carrier banner shows ("${banner}")`);
  const pointer = await g(() => {
    const el = document.querySelector('.flag-pointer');
    return el && getComputedStyle(el).display !== 'none' ? el.textContent : '';
  });
  check(/Home/.test(pointer ?? ''), `the pointer points home ("${pointer}")`);
  await g(() => window.__player.thirdPerson(true));
  await advance(0.3);
  await shot('flag-02-carrying-third-person');
  await g(() => window.__player.thirdPerson(false));

  // No free ride home: a carrier put somewhere else in one step (a teleport, like a fall out of the map) drops the
  // flag where they were.
  await standLooking(pinkHome[0] + 0.6, pinkHome[1], pinkHome[2], tealHome[0], tealHome[2]);
  await advance(0.3);
  const fj = await flags();
  const jumpGap = Math.hypot(fj.teal.at[0] - tealHome[0], fj.teal.at[2] - tealHome[2]);
  check(fj.teal.status === 'dropped' && fj.captures.pink === 0 && jumpGap < 3, `a carrier teleported home drops the flag where they were, no capture (${fj.teal.status} ${jumpGap.toFixed(1)} m from the teal pad, captures ${fj.captures.pink})`);
  // Capture: carrying it on the pink pad (pink's own flag is at home). The hooks hand the flag over where the player
  // now stands, as walking it across the map would take minutes in SwiftShader.
  await g(() => window.__match.giveFlag('teal', 0));
  await advance(0.3);
  const f2 = await flags();
  const s2 = await state();
  check(f2.captures.pink === 1 && s2.scores.pink === 1 && f2.teal.status === 'home', `carrying it home captures (captures ${f2.captures.pink}, score ${s2.scores.pink}, teal flag ${f2.teal.status})`);
  check(s2.feed.some((l) => / capture teal$/.test(l)), `the feed has the capture (${s2.feed.slice(-2).join('; ')})`);
  await shot('flag-03-captured');

  // A carrier painted out drops the flag: the player carries it in the middle of the map and is painted out.
  // The pickup spot nearest the middle of the map: open, walkable ground.
  const mid = await g(() => window.__gear.spots());
  const at = mid.sort((a, b) => Math.hypot(a.position[0], a.position[2]) - Math.hypot(b.position[0], b.position[2]))[0].position;
  await standLooking(at[0] + 2.5, at[1], at[2], at[0], at[2] - 10);
  await advance(0.2);
  await g(() => window.__match.giveFlag('teal', 0));
  await advance(0.3);
  const carrying = (await flags()).teal.carrier === 0;
  const tealBot = (await state()).roster.find((r) => r.team === 'teal').index;
  // Bots stand still and hold their fire until the auto-return check: while the player waits to come back, a teal bot
  // walking into its own dropped flag would send it home before the "stays on the ground" check.
  await g(() => window.__match.holdBots(true));
  await g(() => window.__match.protect(false));
  const where = (await me()).feet;
  const outResult = await g((e) => {
    const n = window.__match.state().player.hitsToOut;
    let r = '';
    for (let i = 0; i < n; i++) r = window.__match.splat(0, e);
    return r;
  }, tealBot);
  await g(() => window.__match.protect(true));
  const f3 = await flags();
  const dropGap = Math.hypot(f3.teal.at[0] - where[0], f3.teal.at[2] - where[2]);
  check(carrying && outResult === 'out' && f3.teal.status === 'dropped' && dropGap < 2 && f3.teal.returnIn > 15, `a carrier painted out drops the flag at their feet (${f3.teal.status} ${dropGap.toFixed(2)} m away, ${f3.teal.returnIn} s to go home; carrying ${carrying}, splat ${outResult})`);
  check(f3.stats[tealBot].carrierStops === 1, `the paint-out counts as a carrier stop for ${tealBot} (${f3.stats[tealBot].carrierStops})`);
  await backInPlay();
  // Look at the dropped flag from 4 m (not touching it: the player would pick it up again).
  const d = f3.teal.at;
  await standLooking(d[0] + 3, d[1], d[2] + 3, d[0], d[2], -0.3);
  await advance(0.3);
  await shot('flag-04-dropped');
  check((await flags()).teal.status === 'dropped', 'the dropped flag stays on the ground while nobody touches it');

  // Auto-return: its timer runs out (fast-forwarded) and it goes home by itself.
  await g(() => window.__match.setReturnIn('teal', 0.4));
  await advance(0.8);
  const f4 = await flags();
  check(f4.teal.status === 'home' && (await state()).feed.some((l) => / home teal$/.test(l)), `a dropped flag goes home by itself when its timer runs out (${f4.teal.status})`);
  await g(() => window.__match.holdBots(false));

  // Own team returns it: a teal bot carries the pink flag, is painted out, and the player walks into the pink flag.
  const victims = (await bots()).filter((b) => b.team === 'teal' && b.status === 'ready' && b.shield <= 0);
  const carrier = victims[0] ?? (await bots()).find((b) => b.team === 'teal');
  const gave = await g((i) => window.__match.giveFlag('pink', i), carrier.index);
  await advance(0.1);
  const res = await g((i) => {
    let r = '';
    for (let k = 0; k < 6 && r !== 'out'; k++) r = window.__match.splat(i, 0);
    return r;
  }, carrier.index);
  const f5 = await flags();
  check(gave && res === 'out' && f5.pink.status === 'dropped', `a bot carrying the pink flag drops it when painted out (${res}, ${f5.pink.status})`);
  const returnsBefore = f5.stats[0].returns;
  const p = f5.pink.at;
  await standLooking(p[0], p[1], p[2], pinkHome[0], pinkHome[2]);
  await advance(0.3);
  const f6 = await flags();
  check(f6.pink.status === 'home' && f6.stats[0].returns === returnsBefore + 1, `walking into your own dropped flag sends it home (${f6.pink.status}, returns ${f6.stats[0].returns})`);
  check((await state()).feed.some((l) => / return pink$/.test(l)), 'the feed has the return');

  await g(() => {
    window.__match.sendHome('pink');
    window.__match.sendHome('teal');
    window.__match.protect(false);
    window.__match.freeze(false);
  });
}

/** Capture the Flag: watches the bots until the match time `untilElapsed`; returns what they did with the flags. */
async function watchBotFlags(untilElapsed) {
  const seen = { grabs: 0, carriers: new Set(), carriedFar: 0, captures: 0, returns: 0, shot: false };
  const start = new Map();
  while ((await state()).elapsed < untilElapsed) {
    const f = await page.evaluate(() => window.__match.flags());
    const roster = (await state()).roster;
    for (const t of ['pink', 'teal']) {
      const x = f[t];
      if (x.status !== 'carried' || x.carrier === 0) continue;
      seen.carriers.add(x.carrier);
      const home = f[roster[x.carrier].team].home;
      const dist = Math.hypot(x.at[0] - home[0], x.at[2] - home[2]);
      const key = `${t}:${x.carrier}`;
      if (!start.has(key)) start.set(key, dist);
      seen.carriedFar = Math.max(seen.carriedFar, start.get(key) - dist);
      if (!seen.shot && shots) {
        // A look at a bot carrying a flag, held still for the screenshot.
        seen.shot = true;
        await page.evaluate(() => window.__match.freeze(true));
        const b = (await bots()).find((q) => q.index === x.carrier);
        if (b) {
          const [bx, by, bz] = b.feet;
          await page.evaluate(([bx, by, bz]) => {
            window.__player.teleport(bx + 3.2, by + 0.02, bz + 3.2);
            window.__player.look(Math.atan2(3.2, 3.2), -0.12);
          }, [bx, by, bz]);
          await advance(0.1);
          await shot('flag-06-bot-carrier');
        }
        await page.evaluate(() => window.__match.freeze(false));
      }
    }
    const botStats = f.stats.slice(1);
    seen.grabs = botStats.reduce((a, s) => a + s.grabs, 0);
    seen.captures = botStats.reduce((a, s) => a + s.captures, 0);
    seen.returns = botStats.reduce((a, s) => a + s.returns, 0);
    if ((await state()).over || (seen.grabs > 0 && seen.carriedFar > 8 && (seen.shot || !shots))) break;
    await page.waitForTimeout(1500);
  }
  return seen;
}

async function ffaChecks() {
  const f = await page.evaluate(() => window.__match.ffa());
  check(!!f && f.colors.length === ffaSize && new Set(f.colors).size === ffaSize, `everyone has their own paint colour (${f?.colors.join(' ')})`);
  check(!!f && new Set(f.sides).size === ffaSize && f.rivals.filter(Boolean).length === ffaSize - 1, 'everyone is on their own side: every other person is a rival');
  check(!!f && f.spawns.length >= 8, `the map has at least 8 Free-for-All spots (${f?.spawns.length})`);
  const hud = await page.evaluate(() => ({
    pills: document.querySelectorAll('[data-ffa-pill]').length,
    clock: document.querySelector('.team-hud')?.textContent ?? document.body.textContent,
    flagChips: document.querySelectorAll('.flag-chips').length,
  }));
  check(hud.pills >= 1 && /Free-for-All/.test(hud.clock) && /first to 10/.test(hud.clock) && hud.flagChips === 0, `the HUD shows the mode line and leaderboard pills, no flag chips (${hud.pills} pills)`);
  await shot('ffa-01-hud');

  // Pause screen names the mode.
  await page.evaluate(() => window.__match.pause());
  await page.waitForTimeout(600);
  const pauseText = await page.evaluate(() => document.querySelector('.overlay')?.textContent ?? '');
  check(/Free-for-All/.test(pauseText) && !!(await page.$('[data-testid=ffa-pause]')), 'the pause screen names Free-for-All and shows the scores');
  await shot('ffa-02-pause');
  await page.evaluate(() => window.__match.resume());
  await page.waitForTimeout(800);

  // A bot paints out another bot: one point for the bot that did it.
  await page.waitForFunction(() => window.__match.state().people.slice(1, 3).every((p) => p.status === 'ready' && p.shield <= 0), null, { timeout: 120000 * slow });
  const before = (await page.evaluate(() => window.__match.ffa())).points;
  const botOut = await page.evaluate(() => {
    const n = window.__match.state().player.hitsToOut;
    let r = '';
    for (let i = 0; i < n + 2 && window.__match.state().people[2].status !== 'out'; i++) r = window.__match.splat(2, 1);
    return { r, status: window.__match.state().people[2].status };
  });
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => window.__match.ffa());
  const s = await state();
  check(botOut.status === 'out' && after.points[1] === before[1] + 1, `a bot paints out another bot and scores (bot 1: ${before[1]} -> ${after.points[1]})`);
  check(s.feed.some((l) => / painted out /.test(l)), `the feed shows it (${s.feed.slice(-1)[0] ?? 'nothing'})`);

  // The player paints out a bot and scores.
  await page.waitForFunction(() => window.__match.state().people[3].status === 'ready' && window.__match.state().people[3].shield <= 0, null, { timeout: 120000 * slow });
  const mine = after.points[0];
  await page.evaluate(() => {
    const n = window.__match.state().player.hitsToOut;
    for (let i = 0; i < n + 2 && window.__match.state().people[3].status !== 'out'; i++) window.__match.splat(3, 0);
  });
  await page.waitForTimeout(600);
  const f2 = await page.evaluate(() => window.__match.ffa());
  check(f2.points[0] === mine + 1, `the player paints out a bot and scores (${mine} -> ${f2.points[0]})`);
  const myRow = f2.board.find((r) => r.index === f2.myIndex);
  check(!!myRow && myRow.points === f2.points[0] && f2.board.length === ffaSize, `the leaderboard follows the points (you: ${myRow?.place} place, ${myRow?.points} pts)`);
  const pillText = await page.evaluate(() => document.querySelector('[data-ffa-pill].mine, .ffa-pill.mine')?.textContent ?? '');
  check(new RegExp(`${f2.points[0]}`).test(pillText), `the player's pill shows the new score (${pillText.trim()})`);
  await shot('ffa-03-scored');
}

/** Hide-and-Seek (--mode hide). */
async function hideJourney() {
  const g = (f, a) => page.evaluate(f, a);
  const hide = () => g(() => window.__match.hide());
  const text = (sel) => g((sel) => document.querySelector(sel)?.textContent ?? '', sel);
  const begin = async (settings) => {
    const id = (await state()).elapsed ?? 0;
    await g((o) => window.__match.start(o), { ffaSize, level, matchMode: 'hide', settings });
    await page.waitForFunction((id) => window.__match.hide?.()?.phase === 'hide' && window.__match.state().running && (id === 0 || window.__match.state().elapsed < id), id, { timeout: 120000 * slow });
  };
  const seekPhase = async () => {
    await page.waitForFunction(() => window.__match.hide().phase === 'seek', null, { timeout: 240000 * slow });
    await page.waitForTimeout(500);
  };

  await g(() => document.querySelector('[data-mode=hide]').click());
  await page.waitForTimeout(400);
  const before = await text('[data-setting=time] output');
  await g(() => document.querySelector('[data-setting=time] button:last-child').click());
  await page.waitForTimeout(300);
  check(before === '3 min' && (await text('[data-setting=time] output')) === '5 min' && !!(await page.$('[data-setting=hide]')) && !!(await page.$('[data-setting=seekers]')), `the start screen has the Hide-and-Seek choices (${before} -> ${await text('[data-setting=time] output')})`);
  await g(() => document.querySelector('[data-testid=round-choices]').scrollIntoView({ block: 'center' }));
  await shot('hide-00-choices');

  // Round 1: the player seeks.
  await begin({ hide: 30, time: 120, seekers: 1 });
  let h = await hide();
  check(h.starters.length === 1 && h.starters[0] === 0 && h.sides.length === ffaSize, `the player seeks first (seekers ${h.starters.join(', ')} of ${h.sides.length})`);
  await page.waitForSelector('[data-testid=seeker-cover]', { timeout: 30000 });
  check((await g(() => document.querySelectorAll('.scoreboard, .crosshair').length)) === 0 && /You're seeking/.test(await text('.seeker-cover')), 'the cover shows with the countdown, and no HUD');
  await shot('hide-01-cover');
  const p0 = await g(() => window.__player.state());
  await g(() => {
    window.__player.keys({ forward: true });
    window.__player.look(1.2, 0.3);
    window.__paint.fire(3);
  });
  await waitGame((await state()).elapsed + 2);
  const p1 = await g(() => window.__player.state());
  const heldGap = Math.hypot(p1.feet[0] - p0.feet[0], p1.feet[2] - p0.feet[2]);
  const heldShots = (await g(() => window.__paint.state())).shotsFired;
  check(heldGap < 0.05 && Math.abs(p1.yaw - 1.2) > 0.01 && heldShots === 0, `a covered seeker cannot walk, look or fire (moved ${heldGap.toFixed(3)} m from ${p0.feet.map((x) => x.toFixed(2))}, yaw ${p0.yaw.toFixed(2)} -> ${p1.yaw.toFixed(2)}, ${heldShots} shots)`);
  await g(() => window.__player.keys({}));
  await g(() => window.__match.pause());
  await page.waitForSelector('.overlay.pause', { timeout: 30000 });
  check(!!(await page.$('[data-testid=seeker-cover]')) && /Hide-and-Seek/.test(await text('.overlay.pause')), 'pausing does not uncover their eyes');
  await shot('hide-02-cover-paused');
  await g(() => window.__match.resume());
  await seekPhase();
  check(!(await page.$('[data-testid=seeker-cover]')), 'the cover goes when the seeking begins');
  await shot('hide-03-seeking');
  await waitGame((await state()).elapsed + 8);
  const still = await bots();
  await waitGame((await state()).elapsed + 4);
  const later = await bots();
  const inSpot = still.filter((b, i) => Math.hypot(b.feet[0] - later[i].feet[0], b.feet[2] - later[i].feet[2]) < 0.3).length;
  check(inSpot >= Math.ceil(still.length * 0.6), `hider bots reached a spot and keep still (${inSpot} of ${still.length})`);
  let apart = Infinity;
  later.forEach((a, i) => later.slice(i + 1).forEach((b) => (apart = Math.min(apart, Math.hypot(a.feet[0] - b.feet[0], a.feet[1] - b.feet[1], a.feet[2] - b.feet[2])))));
  check(apart > 2, `no two hide in the same place (nearest pair ${apart.toFixed(1)} m)`);
  h = await hide();
  check(h.tags.every((t, i) => t === h.seekers.includes(i)), "only seekers' names are drawn");
  if (shots) {
    // A few hiding bots, seen from 3 m in front of them.
    await g(() => window.__match.freeze(true));
    for (const b of later.slice(0, 3)) {
      await g(([x, y, z, yaw]) => {
        window.__player.teleport(x - Math.sin(yaw) * 3, y + 0.05, z - Math.cos(yaw) * 3);
        window.__player.look(yaw + Math.PI, -0.15);
      }, [...b.feet, b.yaw]);
      await advance(0.05);
      await shot(`hide-04-hider-${b.index}`);
    }
    await g(() => window.__match.freeze(false));
  }
  // Eight shots, then a slow refill (at the sky: a hider may be right in front of the player now).
  await g(() => window.__player.look(0, 1.4));
  await page.waitForTimeout(800);
  await g(() => window.__paint.fire(12));
  await page.waitForFunction(() => window.__paint.state().refilling || window.__paint.state().shotsFired >= 9, null, { timeout: 120000 * slow });
  const tank = await g(() => window.__paint.state());
  check(tank.shotsFired === 8 && tank.refilling, `a seeker has 8 shots, then refills (${tank.shotsFired} fired)`);
  const target = (await hide()).tags.findIndex((t) => !t);
  const res = await g((i) => window.__match.splat(i, 0), target);
  await page.waitForTimeout(800);
  h = await hide();
  const s = await state();
  check(res === 'out' && h.seekers.includes(target) && h.sides[target] === h.sides[0] && h.colors[target] === h.colors[0] && h.finds[0] === 1, `one splat finds bot ${target}, who joins the seekers (${res})`);
  check(/found/.test(await text('.splat-feed')) && h.hud.hidden === ffaSize - 2 && s.feed.length === 1, `the feed says so and the count drops (${(await text('.splat-feed')).trim()}, ${h.hud.hidden} hidden)`);
  await shot('hide-05-found-a-bot');
  await waitGame((await state()).elapsed + 12);
  const helper = await bot(target);
  check(helper.status === 'ready' && ['search', 'approach', 'chase'].includes(helper.goal) && !helper.hiding.hidden, `the found bot searches too (${helper.goal})`);
  await g(() => window.__match.setTimeLeft(1));
  await page.waitForSelector('.overlay.end', { timeout: 120000 * slow });
  let end = await text('.overlay.end');
  check(/The hiders win!/.test(end) && /Still hidden/.test(end) && /Best Hider/.test(end) && /Best Seeker/.test(end) && !/kill|damage|\bdie\b|dead/i.test(end), 'time up with someone hidden: the hiders win, with awards in friendly words');
  await shot('hide-06-hiders-win');

  // Round 2: a bot's turn; the player hides.
  await begin({ hide: 15, time: 180, seekers: 1 });
  h = await hide();
  check(!h.starters.includes(0), `next round someone else seeks (${h.starters.join(', ')})`);
  check(!(await page.$('[data-testid=seeker-cover]')) && !(await page.$('.crosshair')) && !(await page.$('.tank')) && !!(await page.$('[data-role=hider]')), 'a hider sees the map, with no crosshair or paint');
  await shot('hide-07-hiding');
  const h0 = await g(() => window.__player.state());
  await g(() => {
    window.__player.keys({ forward: true });
    window.__paint.fire(2);
  });
  await waitGame((await state()).elapsed + 2);
  await g(() => window.__player.keys({}));
  const h1 = await g(() => window.__player.state());
  check(Math.hypot(h1.feet[0] - h0.feet[0], h1.feet[2] - h0.feet[2]) > 0.5 && (await g(() => window.__paint.state())).shotsFired === 0, 'a hider walks but has no paint');
  const seekerBot = h.starters[0];
  const wait0 = (await bot(seekerBot)).feet;
  await seekPhase();
  const wait1 = (await bot(seekerBot)).feet;
  check(Math.hypot(wait1[0] - wait0[0], wait1[2] - wait0[2]) < 1.5, 'the seeker bot waited at its start');
  await g(() => window.__match.protect(true));
  const from = (await state()).elapsed;
  const places = new Set();
  let walked = 0;
  let last = wait1;
  while ((await state()).elapsed < from + seconds && (await hide())?.hud.hidden > 2) {
    const b = await bot(seekerBot);
    if (b.hiding.place >= 0) places.add(b.hiding.place);
    walked += Math.hypot(b.feet[0] - last[0], b.feet[2] - last[2]);
    last = b.feet;
    await page.waitForTimeout(1000);
  }
  // Held from here: another find or two would end the round before the player's own part.
  await g(() => window.__match.holdBots(true));
  h = await hide();
  const all = await bots();
  check(walked > seconds * 0.5, `the seeker bot searches the map (${walked.toFixed(0)} m in ${((await state()).elapsed - from).toFixed(0)} s, ${places.size} places)`);
  soft(h.finds.reduce((a, b) => a + b, 0) > 0, `seeker bots find someone on their own (${h.finds.join(', ')}; still hidden ${h.hud.hidden})`);
  check(seconds < 45 || h.noises.some((n) => n > 0), `hiders make noises (${h.noises.join(', ')})`);
  console.log(`      stuck: ${all.map((b) => b.stuck).join(', ')}; plan failures: ${all.map((b) => b.planFails).join(', ')}; rescues: ${all.map((b) => b.rescues).join(', ')}; bot step ${(await state()).botStepMs} ms average, ${(await state()).botStepMaxMs} worst`);
  await shot('hide-08-hidden-player');
  await g(() => window.__match.protect(false));
  await page.waitForFunction(() => window.__match.state().player.shield <= 0, null, { timeout: 60000 * slow });
  await g((i) => window.__match.splat(0, i), h.seekers[0]);
  await page.waitForTimeout(700);
  check(/Found by/.test(await text('.found')) && (await hide()).hud.role === 'seeker', `the player is found (${(await text('.found')).trim()})`);
  await shot('hide-09-found');
  await page.waitForFunction(() => window.__match.state().player.status === 'ready', null, { timeout: 120000 * slow });
  await page.waitForTimeout(800);
  check(!!(await page.$('.tank')) && !!(await page.$('[data-role=seeker]')), 'and plays on as a seeker, with paint');
  await shot('hide-10-now-seeking');
  await g(() => window.__match.holdBots(false));
  // The last ones, near the end so the pings show.
  const hiderAt = (await bots()).find((b) => b.hiding.hidden)?.feet;
  if (hiderAt)
    await g(([x, , z]) => {
      const f = window.__player.state().feet;
      window.__player.look(Math.atan2(f[0] - x, f[2] - z), 0.05);
    }, hiderAt);
  await g(() => window.__match.setTimeLeft(29));
  await page.waitForFunction(() => window.__match.hide()?.pings > 0 || window.__match.state().phase === 'over', null, { timeout: 120000 * slow }).catch(() => {});
  soft((await hide())?.pings > 0, 'a late noise shows the seekers a ping');
  await shot('hide-11-ping');
  await page.waitForFunction(() => {
    const h = window.__match.hide();
    if (!h || window.__match.state().phase === 'over') return true;
    h.tags.forEach((t, i) => !t && window.__match.splat(i, h.seekers[0]));
    return false;
  }, null, { timeout: 120000 * slow, polling: 400 });
  await page.waitForSelector('.overlay.end', { timeout: 60000 });
  end = await text('.overlay.end');
  check(/The seekers win!/.test(end) && /Everyone was found!/.test(end), 'everyone found: the seekers win');
  await shot('hide-12-seekers-win');

  if (map === 'park') {
    // Down in a tunnel: heard and ringed through the ground, warned, and in the end given away.
    await begin({ hide: 15, time: 120, seekers: 1 });
    await begin({ hide: 15, time: 120, seekers: 1 });
    check((await hide()).hud.role === 'hider', "the player hides in the tunnels' round");
    await g(() => {
      window.__match.holdBots(true);
      window.__match.protect(true);
      window.__player.teleport(33, -4.1, 0);
      window.__match.setTimeLeft(1);
    });
    await seekPhase();
    const down = await page.waitForFunction(() => window.__match.hide().below[0] > 8 && window.__match.hide().pings > 0, null, { timeout: 120000 * slow, polling: 100 }).then(() => true, () => false);
    check(down && (await g(() => window.__player.state())).feet[1] < -3, `a hider in the tunnels rings through the ground early on (${(await hide()).below[0]} s down there)`);
    await shot('hide-13-tunnel');
    const jump = (s) => g((s) => window.__match.setTimeLeft(window.__match.state().timeLeft - s), s);
    await jump(24);
    check(await page.waitForFunction(() => /They can hear you/.test(document.querySelector('.role-banner')?.textContent ?? ''), null, { timeout: 60000 }).then(() => true, () => false), 'they are told to come up');
    await shot('hide-14-heard');
    await jump(20);
    check(await page.waitForFunction(() => window.__match.hide().hud.role === 'seeker', null, { timeout: 60000 }).then(() => true, () => false), 'and given away in the end: a seeker now');
  }
}

/** The round's length and target (--mode settings). */
async function settingsJourney() {
  const g = (f, a) => page.evaluate(f, a);
  const text = (sel) => g((sel) => document.querySelector(sel)?.textContent ?? '', sel);
  const step = async (id, dir, times) => {
    for (let i = 0; i < times; i++) {
      await g(([id, dir]) => document.querySelector(`[data-setting=${id}] button:${dir}-child`).click(), [id, dir]);
      await page.waitForTimeout(150);
    }
  };
  const start = async () => {
    await g(() => window.__match.start({ teamSize: 2, level: 'rookie' }));
    await page.waitForFunction(() => window.__match.state().running && window.__match.state().elapsed < 5, null, { timeout: 120000 * slow });
    await page.waitForTimeout(500);
    await g(() => window.__match.holdBots(true));
  };
  /** Paints teal bots out through the hooks until Pink has `n` points (or the round is over). */
  const scoreTo = (n) =>
    page.waitForFunction((n) => {
      const s = window.__match.state();
      if (s.phase === 'over' || s.scores.pink >= n) return true;
      const p = s.people.findIndex((x, i) => i >= 2 && x.status !== 'out' && x.shield <= 0);
      if (p >= 0) window.__match.splat(p, 0);
      return false;
    }, n, { timeout: 200000 * slow, polling: 100 });
  await g(() => document.querySelector('[data-mode=splat]').click());
  await page.waitForTimeout(300);
  check((await text('[data-setting=time] output')) === '5 min' && (await text('[data-setting=score] output')) === '25', "Team Splat starts from 5 min and 25");
  await step('score', 'first', 3);
  await step('time', 'first', 5);
  check((await text('[data-setting=time] output')) === '2 min' && (await text('[data-setting=score] output')) === '5', 'the steppers go down and stop at the end');
  await start();
  check(/first to 5/.test(await text('.scoreboard')) && (await state()).timeLeft < 120, `the HUD shows the target and clock (${await text('.scoreboard')})`);
  await scoreTo(4);
  const at4 = await state();
  check(at4.phase === 'playing' && at4.scores.pink === 4, `the round goes on at ${at4.scores.pink}`);
  await scoreTo(5);
  await page.waitForSelector('.overlay.end', { timeout: 60000 });
  check(/First to 5 paint-outs!/.test(await text('.overlay.end')) && /Pink team wins/.test(await text('.overlay.end')), 'the round ends at the chosen score');
  await shot('settings-01-score-end');
  await g(() => window.__match.pause());
  await g(() => [...document.querySelectorAll('.end-buttons button')].at(-1).click());
  await page.waitForSelector('[data-setting=score]', { timeout: 60000 });
  await step('score', 'last', 5);
  check((await text('[data-setting=score] output')) === 'No target' && /Most paint-outs after 2 min/.test(await text('.round-choices .hint')), `no target: ${await text('.round-choices .hint')}`);
  await start();
  check(/most wins/.test(await text('.scoreboard')) && (await g(() => window.__match.settings())).duration === 120, 'the HUD says the most wins');
  await scoreTo(6);
  const at6 = await state();
  check(at6.phase === 'playing' && at6.scores.pink === 6, `no target: the round goes on at ${at6.scores.pink}`);
  await g(() => window.__match.setTimeLeft(1));
  await page.waitForSelector('.overlay.end', { timeout: 60000 });
  check(/Time's up!/.test(await text('.overlay.end')), 'and ends when the time is up');
  await g(() => window.__match.pause());
  await g(() => [...document.querySelectorAll('.end-buttons button')].at(-1).click());
  await page.waitForSelector('[data-setting=time]', { timeout: 60000 });
  await step('time', 'last', 7);
  check((await text('[data-setting=time] output')) === 'No limit' && (await text('[data-setting=score] output')) === '25', 'no time limit switches a target back on');
  await g(() => document.querySelector('[data-testid=round-choices]').scrollIntoView({ block: 'center' }));
  await shot('settings-02-no-limit');
  await start();
  const clock = await text('.scoreboard .clock strong');
  check(clock === '∞' && (await g(() => window.__match.state().timeLeft)) === Infinity, `no limit shows as ${clock}`);
  // A round without a limit still ends when whoever runs it says so.
  await scoreTo(2);
  await g(() => window.__match.pause());
  await page.waitForSelector('[data-testid=end-round]', { timeout: 60000 });
  check(/First to 25 paint-outs wins · no time limit/.test(await text('.overlay.pause .round-line')), `the pause card says what the round is played to (${await text('.overlay.pause .round-line')})`);
  await shot('settings-03-pause');
  await g(() => document.querySelector('[data-testid=end-round]').click());
  await page.waitForTimeout(300);
  check(!!(await page.$('.overlay.pause')) && /again/.test(await text('[data-testid=end-round]')), 'End round asks once more');
  await g(() => document.querySelector('[data-testid=end-round]').click());
  await page.waitForSelector('.overlay.end', { timeout: 60000 });
  check(/Pink team wins/.test(await text('.overlay.end')) && /Round ended early/.test(await text('.overlay.end')), 'End round shows the results: the leaders win');
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('[data-setting=time]', { timeout: 60000 });
  check((await text('[data-setting=time] output')) === 'No limit', 'the picks are remembered after a reload');
}

const waitGame = (t) => page.waitForFunction((t) => window.__match.state().elapsed >= t, t, { timeout: Math.max(120000, t * 4000) * slow, polling: 250 });

try {
  if (shots) {
    // The gear lineup on its bright backdrop.
    await page.goto(`${base}/?lineup=gear`, { waitUntil: 'load' });
    await page.waitForTimeout(4000);
    const stage = await page.$('.lineup-stage');
    if (stage) await stage.screenshot({ path: join(shots, '00-gear-lineup.png'), timeout: 180000 });
  }
  await page.goto(`${base}/?testhooks&setup&map=${map}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__match && window.__player && window.__paint, null, { timeout: 60000 });
  await page.waitForTimeout(3000);
  await shot('01-start-screen');

  if (mode === 'hide' || mode === 'settings') {
    await (mode === 'hide' ? hideJourney() : settingsJourney());
    throw { journeyDone: true };
  }

  // Pick the character on the character page, then check the store and the player agree.
  await page.evaluate(() => document.querySelector('[data-menu=character]').click());
  await page.waitForSelector(`[data-character=${character}]`, { timeout: 60000 });
  await page.evaluate((id) => document.querySelector(`[data-character=${id}]`).click(), character);
  await page.evaluate(() => document.querySelector('[data-menu=pick]').click());
  await page.waitForFunction((id) => window.__player?.character?.().id === id, character, { timeout: 60000 });
  check(true, `picked ${character} on the start screen`);
  await page.waitForTimeout(2500);
  await shot('01b-picker');

  await page.evaluate((o) => window.__match.start(o), { teamSize: size, ffaSize, level, handicap: 3, matchMode: mode });
  await page.waitForFunction(() => window.__match.state().running, null, { timeout: 120000 * slow });
  const s0 = await state();
  const people = mode === 'ffa' ? ffaSize : size * 2;
  check(s0.phase === 'playing' && s0.roster.length === people, `round started on ${map}: ${mode === 'ffa' ? `${ffaSize} players, everyone for themselves` : `${size} vs ${size}`}, ${level}`);
  check(s0.matchMode === mode, `the round is in ${mode} mode (${s0.matchMode})`);
  if (mode === 'flag') check(s0.timeLeft > 290 && !!(await page.evaluate(() => window.__match.flags())), `Capture the Flag state is there, clock ${s0.timeLeft.toFixed(0)} s`);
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

  let botFlags = null;
  if (mode === 'flag') {
    await flagChecks();
    // Bots need a while to cross the map: watch up to --seconds (at least 60 s) more, or until one has carried a flag.
    botFlags = await watchBotFlags((await state()).elapsed + Math.max(60, seconds));
  } else if (mode === 'ffa') {
    await ffaChecks();
  } else {
    await stepTwoFive();
    await stepTwoSix();
  }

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
  if (mode === 'ffa') {
    const f = await page.evaluate(() => window.__match.ffa());
    console.log(`      points ${f.points.join(', ')} after ${s1.elapsed.toFixed(0)} s of game time`);
    const botOuts = s1.stats.slice(1).reduce((a, x) => a + (x.paintOuts ?? 0), 0);
    soft(botOuts > 1, `bots paint each other out on their own (${botOuts} paint-outs by bots, including the one the hooks made)`);
  } else console.log(`      score pink ${s1.scores.pink} - teal ${s1.scores.teal} after ${s1.elapsed.toFixed(0)} s of game time`);
  console.log(`      stuck per bot: ${end.map((x) => x.stuck).join(', ')}; plan failures: ${end.map((x) => x.planFails).join(', ')}; rescues: ${end.map((x) => x.rescues).join(', ')}`);
  if (botFlags) {
    const more = await page.evaluate(() => window.__match.flags());
    const grabs = more.stats.slice(1).reduce((a, s) => a + s.grabs, 0);
    soft(grabs > 0, `bots grab a flag on their own (${grabs} grabs by ${botFlags.carriers.size} different bots)`);
    soft(botFlags.carriedFar > 5, `a bot carries a flag towards its home (${botFlags.carriedFar.toFixed(0)} m closer)`);
    console.log(`      bot captures ${more.stats.slice(1).reduce((a, s) => a + s.captures, 0)}, returns ${more.stats.slice(1).reduce((a, s) => a + s.returns, 0)}; roles: ${end.map((x) => `${x.name}:${x.flagRole}/${x.goal}`).join(', ')}`);
  }
  const gearUse = end.map((x) => x.gear);
  const takers = gearUse.filter((x) => x.taken > 0).length;
  check(takers >= 1, `bots walk over and take gear themselves${mode === 'flag' ? ' (in a flag round too)' : ''} (${gearUse.map((x) => `${x.active}${x.extra ? '+' + x.extra : ''} wanted ${x.pickupsWanted} took ${x.taken} used ${x.extrasUsed}`).join('; ')})`);
  console.log(`      nav grid: ${s1.navNodes} reachable nodes in ${s1.navMs} ms; bot step ${s1.botStepMs} ms average, ${s1.botStepMaxMs} ms worst (sight ${s1.sightMaxMs}, plan ${s1.planMaxMs})`);

  // End of the round.
  await page.evaluate(() => window.__match.setTimeLeft(1));
  await page.waitForFunction(() => window.__match.state().phase === 'over', null, { timeout: 60000 });
  await page.waitForSelector('.overlay.end', { timeout: 30000 });
  check(true, 'the round ends with the results screen');
  await page.waitForTimeout(500);
  await shot('04-end-screen');
  if (mode === 'flag') {
    const text = await page.evaluate(() => document.querySelector('.overlay.end')?.textContent ?? '');
    check(/Capture the Flag/.test(text) && /Flag Hero/.test(text) && /Best Defender/.test(text) && /Most Paint Spread/.test(text), 'the results screen shows the mode and the Capture the Flag awards');
    check(/Your flags: 1 capture/.test(text), 'the results screen shows the player\'s flag numbers');
  }
  if (mode === 'ffa') {
    const r = await page.evaluate(() => {
      const el = document.querySelector('[data-testid=ffa-ranking]');
      return {
        text: document.querySelector('.overlay.end')?.textContent ?? '',
        steps: el ? el.querySelectorAll('.ffa-podium > *').length : 0,
        rest: el ? el.querySelectorAll('.ffa-rest li').length : 0,
      };
    });
    check(r.steps >= 1 && r.steps <= 3 && r.steps + r.rest === ffaSize, `the results screen ranks everyone (${r.steps} on the podium, ${r.rest} more)`);
    check(/Free-for-All/.test(r.text) && /Most Paint-Outs/.test(r.text) && /Best Dodger/.test(r.text), 'the results screen shows the mode and the Free-for-All awards');
    check(!/kill|damage|\bdie\b|dead/i.test(r.text), 'the results screen uses friendly words only');
  }
} catch (e) {
  if (!e.journeyDone) check(false, `ran to the end (${e.message.split('\n')[0]})`);
}

check(problems.length === 0, `console clean apart from the two known warnings${problems.length ? `:\n  ${problems.slice(0, 10).join('\n  ')}` : ''}`);
await browser.close();
console.log(failures.length ? `\n${failures.length} check(s) failed.` : '\nAll checks passed.');
process.exit(failures.length ? 1 : 0);
