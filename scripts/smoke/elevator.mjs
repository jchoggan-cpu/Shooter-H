#!/usr/bin/env node
/**
 * Glass elevator smoke test (Starlight Mall), run by hand (not in CI): rides the elevator in headless Chromium through
 * the dev-only `?testhooks` hooks and checks the player is carried with the cabin and can walk off at every floor.
 *
 *   1. npm run dev                                  (leave it running)
 *   2. NODE_PATH=$(npm root -g) node scripts/smoke/elevator.mjs [--url http://localhost:5173] [--map mall]
 *
 * On the start screen's practice scene (no match, so the elevators run on their own clock), it waits for the pink
 * elevator's cabin to stand at floor 1, puts the player in it, and samples the player's feet and the cabin floor every
 * ~100 ms while it rides up to floor 3 and back down. On the first ride up it walks at the open door while the cabin
 * travels (the rider must stay inside). At each stop it walks out of the door onto the north walkway, checks the feet
 * are on that floor outside the shaft, and crouch-walks back in before the cabin leaves. Last, with the cabin away
 * from floor 2, it walks at floor 2's door: the landing gate must hold. Checks: the feet stay on the cabin floor while
 * it travels (largest gap printed), never fall below it, reach each floor's height, the player walks off at floors 3,
 * 2 and 1, and the gate. Only the practice scene and only the local player: never in a match, as a guest, or a bot.
 */
import { createRequire } from 'node:module';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const base = args.url ?? 'http://localhost:5173';
const map = args.map ?? 'mall';

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  console.error('Playwright not found. Install it (npm i -g playwright) and run with NODE_PATH=$(npm root -g).');
  process.exit(2);
}

const results = [];
const check = (ok, what) => {
  results.push({ ok, what });
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${what}`);
};

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
try {
  await page.goto(`${base}/?testhooks&quality=low&map=${map}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__player?.state().platforms, null, { timeout: 120000 });
  await page.evaluate(() => window.__player.fakeLock());
  const st = () => page.evaluate(() => window.__player.state());
  const lift = (s) => s.platforms.movers[0];
  // The pink elevator (map.movers[0]): its footprint; its only door faces north on every floor.
  const LIFT = { x: -5.25, z: -5.725, hx: 1.05, hz: 1.125 };
  const inCabin = (s) => Math.abs(s.feet[0] - LIFT.x) <= LIFT.hx && Math.abs(s.feet[2] - LIFT.z) <= LIFT.hz;

  // Wait for the cabin to stand at floor 1 (fresh arrival, so there is time to get in).
  const t0 = Date.now();
  let s = await st();
  while (!(lift(s).y < 0.001 && lift(s).prevY < 0.001)) {
    if (Date.now() - t0 > 180000) throw new Error('the cabin never stood at floor 1');
    await page.waitForTimeout(100);
    s = await st();
  }
  await page.evaluate(() => window.__player.teleport(-5.25, 0.05, -5.725, 0));
  await page.waitForTimeout(500);
  s = await st();
  check(inCabin(s) && Math.abs(s.feet[1]) < 0.1, `the player stands in the cabin at floor 1 (feet ${s.feet.map((v) => v.toFixed(2)).join(', ')})`);

  const samples = [];
  let worstGap = 0;
  let fellBelow = 0;
  const walkedOff = {};
  const plan = [
    { floor: 10, out: 'forward', name: 'floor 3 (north, onto the walkway)', test: (f) => f[2] < -7.3 && Math.abs(f[1] - 10) < 0.1 },
    { floor: 5, out: 'forward', name: 'floor 2 (north, onto the walkway)', test: (f) => f[2] < -7.3 && Math.abs(f[1] - 5) < 0.1 },
    { floor: 0, out: 'forward', name: 'floor 1 (north, onto the walkway)', test: (f) => f[2] < -7.3 && Math.abs(f[1]) < 0.1 },
  ];
  let step = 0;
  let leftFloor1 = false;
  let pushedDoor = null;
  const start = Date.now();
  while (step < plan.length && Date.now() - start < 600000) {
    s = await st();
    const y = lift(s).y;
    const moving = Math.abs(y - lift(s).prevY) > 1e-5;
    samples.push({ t: (Date.now() - start) / 1000, feet: s.feet[1], cabin: y, riding: s.platforms.carry?.riding ?? false, grounded: s.grounded });
    if (inCabin(s) && moving) {
      worstGap = Math.max(worstGap, Math.abs(s.feet[1] - y));
      if (s.feet[1] < y - 0.05) fellBelow++;
    }
    if (y > 1) leftFloor1 = true;
    // On the first ride up, walk at the open door while the cabin travels: the rider is kept inside, not carried
    // through the glass over the door.
    if (pushedDoor === null && moving && y > 0.5 && y < 3 && inCabin(s)) {
      await page.evaluate(() => window.__player.keys({ forward: true }));
      let minZ = s.feet[2];
      let maxGap = 0;
      // Only while it travels below floor 2 (at a landing the door is open and walking out is fine).
      let q = await st();
      while (Math.abs(lift(q).y - lift(q).prevY) > 1e-5 && lift(q).y < 3.8) {
        minZ = Math.min(minZ, q.feet[2]);
        maxGap = Math.max(maxGap, Math.abs(q.feet[1] - lift(q).y));
        await page.waitForTimeout(40);
        q = await st();
      }
      await page.evaluate(() => window.__player.keys({ back: true, crouch: true }));
      while (Math.abs(q.feet[2] - LIFT.z) > 0.4 && inCabin(q)) {
        await page.waitForTimeout(40);
        q = await st();
      }
      await page.evaluate(() => window.__player.keys({}));
      pushedDoor = { minZ, maxGap };
      check(minZ > LIFT.z - LIFT.hz + 0.3 && maxGap < 0.12, `walking at the door while it travels keeps the rider in the cabin (closest to the door z ${minZ.toFixed(2)}, door at ${(LIFT.z - LIFT.hz).toFixed(2)}; gap ${maxGap.toFixed(3)} m)`);
      continue;
    }
    const p = plan[step];
    if (!moving && Math.abs(y - p.floor) < 0.001 && (p.floor !== 0 || leftFloor1) && inCabin(s)) {
      // Walk out, check, walk back in.
      const before = await st();
      // Hold the key until the feet are out (or the cabin leaves): SwiftShader frames are slow, so poll, not sleep.
      const hold = async (key, done, crouch = false) => {
        await page.evaluate(([k, c]) => window.__player.keys({ [k]: true, crouch: c }), [key, crouch]);
        const t = Date.now();
        let q = await st();
        while (!done(q) && Math.abs(lift(q).y - lift(q).prevY) < 1e-5 && Date.now() - t < 20000) {
          await page.waitForTimeout(50);
          q = await st();
        }
        await page.evaluate(() => window.__player.keys({}));
        return q;
      };
      const o = await hold(p.out, (q) => p.test(q.feet));
      walkedOff[p.name] = o.feet;
      check(p.test(o.feet), `walked off at ${p.name}: feet ${o.feet.map((v) => v.toFixed(2)).join(', ')} (grounded in the cabin before: ${before.grounded})`);
      if (step < plan.length - 1) {
        // Crouch-walk back and let go just inside: SwiftShader frames are so slow that a walking player coasts on for
        // a metre or two after the key is let go (and out of the far door), then let them come to a stop.
        await hold(p.out === 'forward' ? 'back' : 'forward', (q) => inCabin(q) && Math.abs(q.feet[2] - LIFT.z) < 0.7, true);
        let back = await st();
        for (let i = 0; i < 40; i++) {
          await page.waitForTimeout(100);
          const q = await st();
          const still = Math.abs(q.feet[0] - back.feet[0]) + Math.abs(q.feet[2] - back.feet[2]) < 0.005;
          back = q;
          if (still) break;
        }
        const ok = inCabin(back);
        // Back to the middle of the cabin if the walk back did not make it before the doors "closed".
        if (!ok) await page.evaluate(() => window.__player.teleport(-5.25, window.__player.state().feet[1] + 0.05, -5.725, 0));
        check(ok, `walked back in at ${p.name}: feet ${back.feet.map((v) => v.toFixed(2)).join(', ')}`);
      }
      step++;
    }
    await page.waitForTimeout(80);
  }
  check(step === plan.length, `rode floor 1 -> 3 -> 2 -> 1 (${step} of ${plan.length} stops done)`);
  check(pushedDoor !== null, 'tried walking at the door while the cabin travelled');

  // The landing gate: on floor 2 with the cabin elsewhere, walk at the doorway: blocked, never into the empty shaft.
  {
    let q = await st();
    const t1 = Date.now();
    while (Math.abs(lift(q).y - 5) < 2 && Date.now() - t1 < 120000) {
      await page.waitForTimeout(200);
      q = await st();
    }
    await page.evaluate(() => window.__player.teleport(-5.25, 5.05, -8.6, Math.PI));
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__player.keys({ forward: true }));
    let maxZ = -99;
    let minY = 99;
    const t2 = Date.now();
    q = await st();
    while (Date.now() - t2 < 4000 && Math.abs(lift(q).y - 5) > 0.5) {
      maxZ = Math.max(maxZ, q.feet[2]);
      minY = Math.min(minY, q.feet[1]);
      await page.waitForTimeout(80);
      q = await st();
    }
    await page.evaluate(() => window.__player.keys({}));
    check(maxZ < LIFT.z - LIFT.hz && minY > 4.9, `the floor 2 landing gate holds while the cabin is away (furthest z ${maxZ.toFixed(2)}, shaft from ${(LIFT.z - LIFT.hz).toFixed(2)}; lowest feet ${minY.toFixed(2)})`);
  }
  check(fellBelow === 0, `the feet never sank below the moving cabin floor (${fellBelow} samples below)`);
  check(worstGap < 0.12, `the feet stayed on the moving cabin floor: largest gap ${worstGap.toFixed(3)} m`);
  const top = Math.max(...samples.map((x) => x.feet));
  check(Math.abs(top - 10) < 0.1, `reached floor 3 riding (highest feet ${top.toFixed(2)} m)`);
  check(errors.length === 0, `clean console${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  console.log('      t(s)   feet   cabin  riding grounded');
  const every = Math.max(1, Math.floor(samples.length / 60));
  samples.filter((_, i) => i % every === 0).forEach((x) => console.log(`      ${x.t.toFixed(1).padStart(5)}  ${x.feet.toFixed(2).padStart(5)}  ${x.cabin.toFixed(2).padStart(5)}  ${x.riding ? 'yes' : '   '}    ${x.grounded ? 'yes' : 'no'}`));
} catch (e) {
  check(false, `crashed: ${e.stack ?? e}`);
} finally {
  await browser.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} ok, ${failed} FAIL`);
process.exit(failed ? 1 : 0);
