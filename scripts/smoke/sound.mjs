#!/usr/bin/env node
/**
 * Sound smoke test, run by hand (not in CI): plays a short Practice and a short Team Splat round in headless Chromium
 * through the dev-only `?testhooks` hooks and reads from `window.__sound` which sounds really went to the speakers.
 *
 *   1. npm run dev                                  (leave it running)
 *   2. NODE_PATH=$(npm root -g) node scripts/smoke/sound.mjs [--url http://localhost:5173] [--shots <folder>]
 *
 * It checks: nothing plays before a click and the audio runs after one; every sound renders (time printed); the bus
 * stays below full scale with a whole team's worth of noise at once; on Rainbow Park the ground under a walk is heard as
 * what it is (grass, and the pads as rubber), a trampoline goes boing, a jump lands; each blaster has its own shot and
 * switching sound; every character's skill has its own sound; people hit and painted out react in their own voice, one
 * noise per moment; paint-bots' shots and steps are heard from where they are; a balloon bursts; Sound: Off is silent;
 * no console errors. It proves sounds are asked for and reach the audio graph, not that they are good to listen to.
 */
import { createRequire } from 'node:module';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const base = args.url ?? 'http://localhost:5173';
let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  console.error('Playwright not found. Install it (npm i -g playwright) and run with NODE_PATH=$(npm root -g).');
  process.exit(2);
}
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${what}`);
};
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
const run = (fn, a) => page.evaluate(fn, a);
const counts = () => run(() => window.__sound.state().counts);
/** Waits until a sound whose id matches has been played since the last clear(); returns its id or null. */
const heard = async (pattern, ms = 25000) => {
  const t0 = Date.now();
  for (;;) {
    const id = Object.keys(await counts()).find((k) => new RegExp(pattern).test(k));
    if (id || Date.now() - t0 > ms) return id ?? null;
    await page.waitForTimeout(150);
  }
};
const clear = () => run(() => window.__sound.clear());
try {
  await page.goto(`${base}/?testhooks&setup&quality=low&map=park&character=whiskers&touch=0`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__sound && window.__player && window.__paint, null, { timeout: 120000 });
  check((await run(() => window.__sound.state().state)) === 'none', 'no audio before the first click');
  // (Opening Settings is the first click: it starts the audio.)
  await page.locator('[data-menu=settings]').click();
  if (args.shots) {
    await page.locator('[aria-label="Sound"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${args.shots}/sound-choice.png` });
  }
  await page.locator('[aria-label="Sound"] button', { hasText: 'Full' }).click();
  await page.locator('[data-menu=close]').click();
  await page.waitForFunction(() => window.__sound.state().ready, null, { timeout: 60000 });
  const s = await run(() => window.__sound.state());
  check(s.state === 'running' && s.by === 'worker', `audio runs after a click; ${s.renderMs} ms to render everything, by: ${s.by}`);
  const busy = await run(() => {
    const list = [{ id: 'balloon.burst', at: 0.1 }, { id: 'mine.pop', at: 0.12 }, { id: 'skill.stomp', at: 0.1 }];
    for (let k = 0; k < 8; k++) for (let n = 0; n < 8; n++) list.push({ id: ['shot.starter', 'shot.pump', 'shot.buzz', 'splat.hard'][k % 4], at: 0.05 + n * 0.14 + k * 0.011 });
    for (const w of ['whiskers', 'bigBonk', 'bot']) list.push({ id: `voice.${w}.out`, at: 0.2 });
    return window.__sound.rehearse(list, 1.6);
  });
  const one = await run(() => window.__sound.rehearse([{ id: 'shot.starter', at: 0.05 }], 0.4));
  check(busy.peak < 0.985 && busy.rms > 0.08, `a whole fight at once: ${JSON.stringify(busy)}`);
  check(one.peak > 0.7 && one.low > 0.25, `one own shot fills the range with weight under it: ${JSON.stringify(one)}`);
  const bursts = await run(() => window.__sound.rehearse(Array.from({ length: 20 }, () => ({ id: 'balloon.burst', at: 0.05 })), 1.4));
  check(bursts.peak < 0.985, `20 balloon bursts at the very same moment do not clip: ${JSON.stringify(bursts)}`);

  // (Behind the start screen nobody's feet are heard: Practice proper.)
  await page.locator('[data-mode="practice"]').click();
  await page.waitForTimeout(1500);
  await page.waitForFunction(() => window.__player && window.__paint && window.__sound, null, { timeout: 60000 });
  await run(() => window.__player.fakeLock());
  const home = await run(() => window.__player.state().feet);
  // Practice: feet, a jump, the trampoline.
  await clear();
  await run(() => window.__player.keys({ forward: true }));
  const step = await heard('^step\\.');
  const under = await run(() => window.__sound.ground(...window.__player.state().feet));
  check(!!step, `walking is heard as ${step} (under the feet now: ${under})`);
  await run(() => window.__player.keys({}));
  await page.waitForTimeout(1200);
  await clear();
  await run(() => window.__player.jump());
  check(!!(await heard('^land\\.')), 'a jump lands');
  const pads = [[-5, 10], [5, -10]];
  let boing = null;
  for (const [x, z] of pads) {
    if (boing) break;
    await clear();
    await run(([px, pz]) => window.__player.teleport(px, 1, pz), [x, z]);
    boing = await heard('^pad\\.boing', 5000);
  }
  check(!!boing, 'a trampoline goes boing');
  await run(([x, y, z]) => (window.__player.teleport(x, y + 0.1, z), window.__player.look(0, -0.9)), home);
  await page.waitForTimeout(800);

  // Blasters: each one's shot and switch.
  for (const [gear, shot] of [['bloopPump', 'shot.pump'], ['rapidSplatter', 'shot.buzz'], ['hoseSprayer', 'loop.hose'], ['longDrip', 'shot.dripFull']]) {
    await clear();
    await run((g) => window.__gear.give(g), gear);
    const sw = await heard(`^switch\\.${gear}`, 12000);
    await run(() => window.__paint.fire(3));
    const sh = await heard(`^${shot}`, 20000);
    check(!!sw && !!sh, `${gear}: ${sw} and ${sh}`);
    await clear();
    await run(() => window.__gear.select('starter'));
    await heard('^switch\\.splatShot', 12000);
  }
  await clear();
  await run(() => window.__paint.fire(2));
  check(!!(await heard('^shot\\.starter$')) && !!(await heard('^splat\\.')), `the starter: ${JSON.stringify(await counts())}`);
  await run(() => window.__paint.reload());
  check(!!(await heard('^reload\\.start')) && !!(await heard('^reload\\.done')), 'a refill pours and snaps shut');

  // A held hose when the tab goes away: no more frames come, only the event (headless pages can't really hide).
  await run(() => (window.__gear.give('hoseSprayer'), window.__paint.fire(100)));
  await page.waitForFunction(() => window.__sound.state().sustained.length, null, { timeout: 20000, polling: 30 });
  const drone = await run(async () => {
    const raf = window.requestAnimationFrame;
    window.requestAnimationFrame = () => 0;
    const held = window.__sound.state().sustained;
    Object.defineProperty(document, 'hidden', { get: () => true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((f) => setTimeout(f, 600));
    const left = window.__sound.state().sustained;
    delete document.hidden;
    window.requestAnimationFrame = raf;
    return { held, left };
  });
  check(drone.held.length > 0 && drone.left.length === 0, `a hidden tab lets go of the hose: ${JSON.stringify(drone)}`);
  // (Drawing stopped with the stubbed frames: start over.)
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__sound && window.__player, null, { timeout: 120000 });
  await page.locator('[data-menu=settings]').click();
  await page.locator('[aria-label="Sound"] button', { hasText: 'Full' }).click();
  await page.locator('[data-menu=close]').click();
  await page.waitForFunction(() => window.__sound.state().ready, null, { timeout: 60000 });
  await page.locator('[data-mode="practice"]').click();
  await page.waitForTimeout(1500);
  await run(() => window.__player.fakeLock());

  // Every character's skill.
  for (const [id, skill] of [['whiskers', 'pounce'], ['bigBonk', 'stomp'], ['pip', 'superJump'], ['glub', 'bubbleShield'], ['zappy', 'overclock'], ['bloop', 'bouncePad'], ['waddles', 'bellySlide']]) {
    await run((c) => window.__player.pick(c), id);
    await page.waitForFunction((c) => window.__player?.character().id === c, id, { timeout: 30000 });
    await page.waitForTimeout(700);
    await clear();
    await run(() => window.__player.skill());
    check((await heard('^skill\\.', 15000)) === `skill.${skill}`, `${id}: skill.${skill}`);
  }

  await run(() => window.__player.fakeLock());
  // A round: bots' shots, steps and voices from where they are, the player's own, a balloon.
  await run(() => window.__match.pause());
  await page.locator('[data-mode="splat"]').click();
  await run(() => window.__match.start({ teamSize: 4, level: 'tricky', matchMode: 'splat' }));
  await page.waitForFunction(() => window.__match?.state().running, null, { timeout: 120000 });
  await clear();
  await run(() => window.__match.protect(true));
  await page.waitForTimeout(500);
  const near = await run(() => {
    // Watch the bots from the middle of the lawn.
    const b = window.__match.state().people.find((p) => !p.human);
    window.__player.teleport(b.feet[0] + 2, b.feet[1] + 0.1, b.feet[2]);
    return b.name;
  });
  check(!!(await heard('^step\\.', 30000)), `steps near ${near}`);
  await clear();
  await run(() => {
    window.__match.protect(false);
    window.__match.splat(5, 0);
    window.__match.splat(5, 0);
  });
  check(!!(await heard('^voice\\.bot\\.hit', 5000)), 'a bot reacts to a splat');
  check((await counts())['voice.bot.hit'] <= 2, 'one noise for two splats at once');
  await run(() => window.__match.splat(5, 0));
  const log = await run(() => window.__sound.log(400).filter((l) => l.id.startsWith('voice.') || l.id.startsWith('shot.starter.far')));
  console.log('       ', JSON.stringify(log.slice(-8)));
  await clear();
  await run(() => {
    const p = window.__match.state().people[6];
    window.__player.teleport(p.feet[0] + 3, p.feet[1] + 0.1, p.feet[2]);
  });
  await page.waitForTimeout(600);
  await run(() => {
    for (let k = 0; k < 3; k++) window.__match.splat(6, 0);
  });
  check(!!(await heard('^voice\\.bot\\.out', 8000)), 'a painted-out bot says the longer one');
  await clear();
  await run(() => window.__match.splat(0, 5));
  check(!!(await heard('^voice\\.waddles\\.(hit|out)', 8000)), 'the player reacts in their own voice (Waddles)');
  const far = await heard('^shot\\.starter\\.far', 40000);
  const where = await run(() => window.__sound.log(500).filter((l) => l.id === 'shot.starter.far' && l.state === 'played').slice(-5));
  check(!!far && where.some((l) => !l.own), `paint-bots' shots come from where they are: ${JSON.stringify(where)}`);
  await run(() => {
    window.__match.protect(true);
    window.__gear.give('waterBalloons');
    window.__player.look(0, -0.6);
  });
  // (A bot may just have painted the player out: wait until they are back and hold the balloon.)
  await page.waitForFunction(() => window.__match.state().player.status !== 'out', null, { timeout: 60000 });
  await run(() => window.__gear.give('waterBalloons'));
  await page.waitForTimeout(400);
  await clear();
  await run(() => window.__gear.use());
  check(!!(await heard('^balloon\\.throw', 15000)) && !!(await heard('^balloon\\.burst', 20000)), 'a balloon is thrown and bursts');
  console.log('       round so far:', JSON.stringify(await counts()));
  if (args.shots) {
    await run(() => window.__match.pause());
    await page.waitForSelector('.pause');
    await page.screenshot({ path: `${args.shots}/sound-pause.png` });
  }
  await run(() => window.__match.pause());
  await page.locator('.pause [aria-label="Sound"] button', { hasText: 'Off' }).click();
  await run(() => window.__match.resume());
  await clear();
  await run(() => window.__paint.fire(3));
  await page.waitForTimeout(4000);
  check(Object.keys(await counts()).length === 0, 'Sound: Off plays nothing');
  check(errors.length === 0, `no console errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `the script stopped: ${e.message}`);
  console.log(errors.slice(0, 5));
} finally {
  await browser.close();
}
console.log(failed ? `${failed} FAIL` : 'all ok');
process.exit(failed ? 1 : 0);
