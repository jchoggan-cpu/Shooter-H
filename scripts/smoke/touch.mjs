#!/usr/bin/env node
/**
 * Step 3a touch smoke test, run by hand (not in CI): plays a Team Splat round with the touch controls in headless
 * Chromium emulating an iPhone (Playwright's `devices['iPhone 13']`: touch, a coarse pointer, an iOS user agent),
 * in portrait and then landscape, through the dev-only `?testhooks` hooks.
 *
 *   1. npm run dev                                   (leave it running)
 *   2. NODE_PATH=$(npm root -g) node scripts/smoke/touch.mjs [options]
 *
 * Options: --map village --size 2 (team size) --level rookie --url http://localhost:5173 --shots <folder>
 *          --scale 3 (device pixel ratio for phones; tablets run at 1; the tiers still cap drawing)
 *          --quality medium (pins the tier; default: the device's own pick, which may step itself down in slow
 *          SwiftShader) --only <case>[,<case>...] (default: all of them)
 *
 * Cases: `portrait` and `landscape` (iPhone 13, the full journey), `tablet-portrait` and `tablet-landscape` (iPad Mini,
 * a short journey), `notched-landscape` (iPhone 13 landscape with fake safe-area insets 0,47,21,47 through the dev-only
 * `?insets=` hook; a short journey) and `desktop` (no touch: a short 1280x560 window, a touch laptop, an iPad with a
 * trackpad, the start screen's Touch controls option).
 *
 * Checks for the touch cases (exit code 1 if any fails): touch mode is detected and the start screen shows the touch
 * help (not the keyboard help); with Team Splat picked, every start-screen control can be scrolled into view without
 * the Play footer covering it; tapping the mode card, a character, the map, the team size and Play starts the round
 * without pointer lock; every touch button is inside the screen, clear of the safe area, of every other button and
 * of the HUD (the swap prompt included); the floating joystick moves the player and runs when pushed to the rim;
 * dragging on the right turns the view; holding Fire while moving and looking fires paint (three touches at once)
 * and Fire stays lit; touchcancel lets go of the stick and the trigger; Swap shows up only on an item, with the swap
 * prompt, and swaps it; Pause pauses (clock frozen) and Resume carries on; Esc pauses too; after rotating the layout
 * checks pass again; the console stays clean. The full journey adds: Jump, Skill, Crouch (and its label resetting
 * with the toggle when the page loses focus), View, Refill, Extra, Switch, being painted out and the results screen.
 * It prints the `?stats` numbers (FPS, frame time, draw calls, tier, pixel ratio) after the round has run a while,
 * and checks that a quality step mid-round keeps the environment map (no HDRI reload) and resizes the shadow map.
 *
 * Real iOS Safari and real fingers are not tested: Chromium's touch emulation stands in for them.
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const map = args.map ?? 'village';
const size = Number(args.size ?? 2);
const level = args.level ?? 'rookie';
const base = args.url ?? 'http://localhost:5173';
const shots = args.shots ?? null;
const scale = Number(args.scale ?? 3);
const quality = args.quality ?? null;
const only = args.only ? new Set(args.only.split(',')) : null;

let playwright;
try {
  playwright = createRequire(import.meta.url)('playwright');
} catch {
  console.error('Playwright not found. Install it (npm i -g playwright) and run with NODE_PATH=$(npm root -g).');
  process.exit(2);
}
const { chromium, devices } = playwright;

const KNOWN = [/THREE\.Clock: This module has been deprecated/, /using deprecated parameters for the initialization function/];
const NOISE = [/GPU stall/i, /GL Driver/i];
const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}`);
  if (!ok) failures.push(what);
};

const PORTRAIT = { width: 390, height: 844 };
const LANDSCAPE = { width: 844, height: 390 };
const CASES = [
  { label: 'portrait', device: 'iPhone 13', viewport: PORTRAIT, full: true },
  { label: 'landscape', device: 'iPhone 13', viewport: LANDSCAPE, full: true },
  { label: 'tablet-portrait', device: 'iPad Mini', viewport: { width: 768, height: 1024 }, full: false },
  { label: 'tablet-landscape', device: 'iPad Mini', viewport: { width: 1024, height: 768 }, full: false },
  { label: 'notched-landscape', device: 'iPhone 13', viewport: LANDSCAPE, insets: '0,47,21,47', full: false },
];
const MAP_NAMES = { village: 'Mountain Pass', downtown: 'Downtown Ruins', station: 'Lunar Station', training: 'Training Ground' };

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

/**
 * On the start screen: every interactive control can be scrolled into view without the Play footer covering it, and
 * Play itself is on screen. `what` names the screen size.
 */
async function startScreenCheck(page, what) {
  const r = await page.evaluate(() => {
    const scroller = document.querySelector('.overlay.start .start-scroll');
    const play = document.querySelector('.overlay.start .play');
    if (!scroller || !play) return { missing: true };
    const p = play.getBoundingClientRect();
    const over = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
    const controls = [...scroller.querySelectorAll('button, [role=button], [role=radio], input, select, a[href], .map-card, .mode-card, [data-character]')].filter(
      (e) => e.getBoundingClientRect().width > 0,
    );
    const covered = [];
    const hidden = [];
    for (const el of controls) {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const b = el.getBoundingClientRect();
      const view = scroller.getBoundingClientRect();
      const name = (el.textContent || el.getAttribute('aria-label') || el.className).trim().replace(/\s+/g, ' ').slice(0, 30);
      // Fully inside the scroll area's visible box (taller controls than the box: their top at least).
      if (b.top < view.top - 1 || (b.bottom > view.bottom + 1 && b.height <= view.height)) hidden.push(name);
      if (over(b, p)) covered.push(name);
    }
    scroller.scrollTop = 0;
    const playOn = p.top >= 0 && p.bottom <= innerHeight && p.left >= 0 && p.right <= innerWidth;
    return { count: controls.length, covered, hidden, playOn, scrolls: scroller.scrollHeight > scroller.clientHeight };
  });
  if (r.missing) return check(false, `${what}: start screen has its scroll area and Play`);
  check(r.playOn, `${what}: Play is on screen without scrolling${r.scrolls ? ' (the options scroll above it)' : ''}`);
  check(r.covered.length === 0 && r.hidden.length === 0 && r.count > 10, `${what}: all ${r.count} start-screen controls scroll into view clear of Play${r.covered.length ? ` (covered: ${r.covered.join(', ')})` : ''}${r.hidden.length ? ` (cannot be scrolled into view: ${r.hidden.join(', ')})` : ''}`);
}

async function run({ label, device, viewport: start, full, insets }) {
  console.log(`\n== ${label}: ${device} starts ${start.width}x${start.height}${insets ? `, insets ${insets}` : ''}${full ? '' : ' (short journey)'} ==`);
  // Tablets at 1x: their screens are big, and SwiftShader at 1.5x a 1024x768 screen takes about 8 s a frame.
  const dsf = device.startsWith('iPad') ? 1 : scale;
  const ctx = await browser.newContext({ ...devices[device], viewport: start, deviceScaleFactor: dsf });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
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
    await page.screenshot({ path: join(shots, `${label}-${name}.png`), timeout: 180000 });
  };
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const centre = async (id) => {
    const r = await ev((id) => {
      const el = document.querySelector(`[data-touch="${id}"]`);
      if (!el || el.hidden) return null;
      const b = el.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }, id);
    return r;
  };
  /** A quick tap (one finger) on a touch button. */
  const tapButton = async (id) => {
    const c = await centre(id);
    if (!c) return false;
    await touch('touchStart', [{ x: c.x, y: c.y, id: 50 }]);
    await page.waitForTimeout(120);
    await touch('touchEnd', []);
    await page.waitForTimeout(150);
    return true;
  };
  /** Polls fn until it returns true or the time (ms) runs out. */
  const until = async (fn, ms, arg) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await ev(fn, arg)) return true;
      await page.waitForTimeout(50);
    }
    return false;
  };

  /** Every touch button inside the screen less the safe area, no two overlapping, none over the HUD. */
  const layoutCheck = async (what) => {
    const r = await ev(() => {
      const box = (e) => {
        const b = e.getBoundingClientRect();
        return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, w: b.width, h: b.height };
      };
      const shown = (e) => getComputedStyle(e).display !== 'none' && !e.hidden && e.getBoundingClientRect().width > 0;
      const buttons = [...document.querySelectorAll('.touch-btn')].filter(shown).map((e) => ({ id: e.dataset.touch, ...box(e) }));
      const hud = [...document.querySelectorAll('.hud-card, .scoreboard, .splat-feed li, .gear-swap')].filter(shown).map((e) => ({ id: e.className || (e.closest('.splat-feed') ? 'splat-feed li' : e.tagName), ...box(e) }));
      // The same variables the game reads (env(safe-area-inset-*), or the ?insets= override).
      const probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;padding:var(--sat) var(--sar) var(--sab) var(--sal)';
      document.body.appendChild(probe);
      const cs = getComputedStyle(probe);
      const inset = { top: parseFloat(cs.paddingTop), right: parseFloat(cs.paddingRight), bottom: parseFloat(cs.paddingBottom), left: parseFloat(cs.paddingLeft) };
      probe.remove();
      return { w: innerWidth, h: innerHeight, buttons, hud, inset };
    });
    const over = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
    // HUD cards must not overlap each other either (Pause is a button, checked against them below).
    const hudClash = [];
    for (let i = 0; i < r.hud.length; i++) for (let j = i + 1; j < r.hud.length; j++) if (over(r.hud[i], r.hud[j]) && !(r.hud[i].id.includes('splat-feed') && r.hud[j].id.includes('splat-feed'))) hudClash.push(`${r.hud[i].id}/${r.hud[j].id}`);
    // Round buttons: overlapping circles, not just boxes.
    const circles = (a, b) => Math.hypot(a.left + a.w / 2 - (b.left + b.w / 2), a.top + a.h / 2 - (b.top + b.h / 2)) < (a.w + b.w) / 2 - 0.5;
    const outside = r.buttons.filter((b) => b.left < r.inset.left - 0.5 || b.top < r.inset.top - 0.5 || b.right > r.w - r.inset.right + 0.5 || b.bottom > r.h - r.inset.bottom + 0.5).map((b) => b.id);
    const clash = [];
    for (let i = 0; i < r.buttons.length; i++) for (let j = i + 1; j < r.buttons.length; j++) if (circles(r.buttons[i], r.buttons[j])) clash.push(`${r.buttons[i].id}/${r.buttons[j].id}`);
    const onHud = [];
    for (const b of r.buttons) for (const h of r.hud) if (over(b, h)) onHud.push(`${b.id} on ${h.id}`);
    const hudOff = r.hud.filter((h) => h.left < -0.5 || h.top < -0.5 || h.right > r.w + 0.5 || h.bottom > r.h + 0.5).map((h) => h.id);
    const insetText = r.inset.top || r.inset.right || r.inset.bottom || r.inset.left ? `, safe area ${r.inset.top},${r.inset.right},${r.inset.bottom},${r.inset.left}` : '';
    check(r.buttons.length >= 9, `${what}: ${r.buttons.length} touch buttons shown at ${r.w}x${r.h}${insetText}`);
    check(outside.length === 0, `${what}: every button inside the screen and safe area${outside.length ? ` (outside: ${outside.join(', ')})` : ''}`);
    check(clash.length === 0, `${what}: no two buttons overlap${clash.length ? ` (${clash.join(', ')})` : ''}`);
    check(onHud.length === 0 && hudOff.length === 0, `${what}: no button over the HUD, HUD on screen${onHud.length || hudOff.length ? ` (${[...onHud, ...hudOff].join(', ')})` : ''}`);
    check(hudClash.length === 0, `${what}: HUD cards clear of each other${hudClash.length ? ` (${hudClash.join(', ')})` : ''}`);
  };

  try {
    const q = quality ? `&quality=${quality}` : '';
    const ins = insets ? `&insets=${insets}` : '';
    await page.goto(`${base}/?testhooks&stats&map=${map}${q}${ins}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__match && window.__player && window.__paint && window.__gear, null, { timeout: 120000 });
    await page.waitForTimeout(2500);
    const detect = await ev(() => ({
      coarse: matchMedia('(pointer: coarse)').matches,
      mode: document.documentElement.classList.contains('touch-mode'),
      touchHelp: !!document.querySelector('.touch-help'),
      keyHelp: !!document.querySelector('.gear-hint'),
    }));
    check(detect.coarse && detect.mode, `touch mode from the coarse pointer (coarse ${detect.coarse}, touch-mode ${detect.mode})`);
    check(detect.touchHelp && !detect.keyHelp, 'start screen shows the touch help, not the keyboard help');
    await shot('01-start');

    // Tap through the start screen.
    await page.locator('.mode-card', { hasText: 'Team Splat' }).tap();
    await page.waitForTimeout(600);
    await startScreenCheck(page, `${label} start screen (Team Splat)`);
    await page.locator('[data-character=pip]').tap();
    await page.locator('.map-card', { hasText: MAP_NAMES[map] ?? map }).tap();
    await page.locator('.choice-options .chip', { hasText: `${size} vs ${size}` }).tap();
    const levelName = { rookie: 'Rookie', buddy: 'Buddy', tricky: 'Tricky' }[level] ?? level;
    await page.locator('.choice-options .chip', { hasText: levelName }).first().tap();
    await page.waitForTimeout(1000);
    await shot('02-picked');
    await page.locator('.overlay.start .play').tap();
    await page.waitForFunction(() => window.__match.state().running, null, { timeout: 180000 });
    await page.waitForSelector('.touch-layer', { timeout: 30000 });
    const s0 = await ev(() => ({ ...window.__match.state(), lockEl: !!document.pointerLockElement }));
    check(s0.phase === 'playing' && s0.roster.length === size * 2 && !s0.lockEl, `round started by tapping Play (${size} vs ${size}, no pointer lock)`);
    check((await ev(() => window.__player.character().id)) === 'pip', 'the tapped character plays');
    // Bots must not paint us out mid-check.
    await ev(() => window.__match.protect(true));
    await page.waitForTimeout(2500);
    await layoutCheck(`${label} start`);
    await shot('03-hud');

    // Move with the stick (pushed to the rim: runs), look with the right thumb, then hold Fire too: three touches.
    const vp = await ev(() => ({ w: innerWidth, h: innerHeight }));
    const home = await ev(() => {
      const b = document.querySelector('.touch-stick-home').getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2, r: b.width / 2 };
    });
    const p0 = await ev(() => window.__player.state());
    const look = { x: vp.w * 0.7, y: vp.h * 0.35 };
    const stick = { x: home.x, y: home.y, id: 1 };
    await touch('touchStart', [stick]);
    for (let k = 1; k <= 5; k++) await touch('touchMove', [{ ...stick, y: home.y - (home.r * 1.1 * k) / 5 }]);
    const pushed = { ...stick, y: home.y - home.r * 1.1 };
    await page.waitForTimeout(300);
    const st = await ev(() => window.__player.controls().move.stick);
    check(st.magnitude > 0.95 && st.y > 0.9 && st.sprint, `stick pushed to the rim reads full forward and runs (${st.y.toFixed(2)}, sprint ${st.sprint})`);
    await touch('touchStart', [pushed, { ...look, id: 2 }]);
    for (let k = 1; k <= 6; k++) await touch('touchMove', [pushed, { x: look.x - 15 * k, y: look.y, id: 2 }]);
    const lookEnd = { x: look.x - 90, y: look.y, id: 2 };
    const fire = await centre('fire');
    const shots0 = (await ev(() => window.__paint.state())).shotsFired;
    await touch('touchStart', [pushed, lookEnd, { ...fire, id: 3 }]);
    await page.waitForTimeout(400);
    const held = await ev(() => window.__player.controls().fire.triggerHeld);
    await page.waitForTimeout(2600);
    const p1 = await ev(() => window.__player.state());
    const shots1 = (await ev(() => window.__paint.state())).shotsFired;
    const moved = Math.hypot(p1.feet[0] - p0.feet[0], p1.feet[2] - p0.feet[2]);
    check(moved > 1, `the stick moves the player (${moved.toFixed(1)} m)`);
    check(p1.yaw - p0.yaw > 0.4, `dragging left on the right side turns the view left (yaw ${p0.yaw.toFixed(2)} → ${p1.yaw.toFixed(2)})`);
    check(held && shots1 > shots0, `holding Fire while moving and looking fires paint (${shots1 - shots0} shots, trigger held ${held})`);
    const fireLit = await ev(() => document.querySelector('[data-touch=fire]').classList.contains('down'));
    check(fireLit, 'Fire stays lit while held (React renders do not wipe it)');
    await shot('04-move-look-fire');
    await touch('touchCancel', []);
    await page.waitForTimeout(300);
    const after = await ev(() => window.__player.controls());
    check(!after.fire.triggerHeld && after.move.stick.magnitude === 0, 'touchcancel lets go of the stick and the trigger');
    const firing = await ev(() => [...document.querySelectorAll('.touch-btn.down')].length);
    check(firing === 0, 'no button stays lit after touchcancel');

    // A drag that starts on a button never looks.
    const jumpC = await centre('jump');
    const yawA = (await ev(() => window.__player.state())).yaw;
    await touch('touchStart', [{ ...jumpC, id: 4 }]);
    for (let k = 1; k <= 4; k++) await touch('touchMove', [{ x: jumpC.x - 20 * k, y: jumpC.y, id: 4 }]);
    await touch('touchEnd', []);
    await page.waitForTimeout(300);
    const yawB = (await ev(() => window.__player.state())).yaw;
    check(Math.abs(yawB - yawA) < 1e-6, 'a drag that starts on a button does not turn the view');

    if (full) {
    // Jump.
    await page.waitForTimeout(800);
    const jumps0 = (await ev(() => window.__player.state())).jumps;
    const off0 = (await ev(() => window.__player.state())).takeoffs;
    await tapButton('jump');
    const tookJump = await until((n) => window.__player.state().jumps > n, 5000, jumps0);
    const rose = await until((n) => window.__player.state().takeoffs > n, 5000, off0);
    check(tookJump && rose, `Jump jumps (press taken ${tookJump}, left the ground ${rose})`);
    await page.waitForTimeout(1200);

    // Skill.
    await tapButton('skill');
    check(await until(() => window.__player.character().cooldown > 0, 3000), 'Skill uses the skill (cooldown starts)');
    check(await until(() => document.querySelector('[data-touch=skill]')?.classList.contains('off'), 3000), 'the Skill button dims while it recharges');

    // Crouch toggle.
    await page.waitForTimeout(800);
    await tapButton('crouch');
    check(await until(() => window.__player.state().crouched, 2000), 'Crouch crouches (toggle on)');
    await tapButton('crouch');
    check(await until(() => !window.__player.state().crouched, 2000), 'Crouch again stands up (toggle off)');
    // Losing focus lets go of the crouch toggle; the button's label must follow.
    await tapButton('crouch');
    const crouchedAgain = await until(() => window.__player.state().crouched && window.__player.controls().move.crouchToggle, 10000);
    await ev(() => window.dispatchEvent(new Event('blur')));
    const crouchReset = await until(() => {
      const b = document.querySelector('[data-touch=crouch]');
      return !window.__player.controls().move.crouchToggle && !b.classList.contains('on') && b.textContent.includes('Crouch');
    }, 10000);
    check(crouchedAgain && crouchReset, `after the page loses focus the Crouch toggle and its button both reset (crouched first ${crouchedAgain})`);

    // View (third person).
    await tapButton('camera');
    check(await until(() => window.__player.character().visible, 2000), 'View switches to the camera behind you');
    await shot('05-third-person');
    await tapButton('camera');
    check(await until(() => !window.__player.character().visible, 2000), 'View switches back to first person');

    // Refill: fire a few first.
    await ev(() => window.__paint.fire(3));
    await until(() => window.__paint.state().queued === 0 && !window.__paint.state().refilling, 8000);
    const r0 = await ev(() => window.__paint.state());
    await tapButton('refill');
    const refilled = await until((n) => window.__paint.state().refilling || window.__paint.state().shots > n, 8000, r0.shots);
    check(refilled, `Refill refills (${r0.shots} shots before)`);

    // Extra: a water balloon.
    await ev(() => window.__gear.give('waterBalloons'));
    await page.waitForTimeout(600);
    const extraOn = await ev(() => !document.querySelector('[data-touch=extra]').classList.contains('off'));
    const uses0 = await ev(() => window.__gear.state().people[0].uses);
    await tapButton('extra');
    check(extraOn && (await until((u) => window.__gear.state().people[0].uses > u, 3000, uses0)), 'Extra throws the water balloon');

    // Switch blaster.
    await ev(() => window.__gear.give('bloopPump'));
    await page.waitForTimeout(600);
    const act0 = await ev(() => window.__gear.state().people[0].active);
    await tapButton('switch');
    check(await until((a) => window.__gear.state().people[0].active !== a, 3000, act0), `Switch changes blaster (from ${act0})`);

    }

    // Swap: hidden until standing on an item; then it swaps (with a blaster in hand: an empty slot just picks up).
    if (!full) {
      await ev(() => window.__gear.give('bloopPump'));
      await page.waitForTimeout(600);
    }
    check(!(await centre('swap')), 'Swap is hidden when not standing on an item');
    const feet = (await ev(() => window.__player.state())).feet;
    // A blaster no bot is holding right now (a bot may have picked one up), dropped at our feet.
    let swapFor = null;
    for (const id of ['rapidSplatter', 'hoseSprayer', 'longDrip']) {
      if (await ev((a) => window.__gear.drop(a.id, a.f[0], a.f[1], a.f[2]), { id, f: feet })) {
        swapFor = id;
        break;
      }
    }
    const shown = !!swapFor && (await until(() => !document.querySelector('[data-touch=swap]').hidden, 30000));
    check(shown, `Swap shows up when standing on an item (${swapFor ?? 'no free blaster to drop'})`);
    if (shown) {
      const prompt = await ev(() => {
        const e = document.querySelector('.gear-swap');
        return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0;
      });
      check(prompt, 'the swap prompt shows in touch mode too');
      await layoutCheck(`${label} with Swap`);
      await shot('06-swap');
      await tapButton('swap');
      check(await until((id) => window.__gear.state().people[0].main?.id === id, 20000, swapFor), `Swap takes the item underfoot (${swapFor})`);
    }

    // Performance numbers from ?stats after the round has run a while.
    await page.waitForTimeout(4000);
    const stats = await ev(() => document.querySelector('.perf-stats')?.textContent ?? '');
    console.log(`      ?stats: ${stats.replace(/\n/g, ' | ')}`);

    // A quality step mid-round changes the shadow size and pixel ratio without reloading the environment map.
    if (full) {
      const q0 = await ev(() => window.__quality.state());
      const next = q0.tier === 'high' ? 'medium' : q0.tier === 'medium' ? 'low' : 'medium';
      await ev((t) => window.__quality.set(t), next);
      await page.waitForTimeout(2500);
      const q1 = await ev(() => window.__quality.state());
      check(
        q1.tier === next && q1.environment === q0.environment && q1.shadow !== q0.shadow,
        `a quality step (${q0.tier} → ${q1.tier}) keeps the environment map and resizes the shadow map (${q0.shadow} → ${q1.shadow}, dpr ${q0.dpr} → ${q1.dpr})`,
      );
      await ev((t) => window.__quality.set(t), q0.tier);
      await page.waitForTimeout(1500);
    }

    // Pause and resume.
    await tapButton('pause');
    const paused = await until(() => !!document.querySelector('.overlay.pause') && !window.__match.state().running, 4000);
    const t1 = (await ev(() => window.__match.state())).timeLeft;
    await page.waitForTimeout(1500);
    const t2 = (await ev(() => window.__match.state())).timeLeft;
    check(paused && t1 === t2, `Pause pauses the round (clock held at ${t1.toFixed(1)} s)`);
    await shot('07-paused');
    // A raw tap at the button (a locator's actionability waits can outlast a 3 s SwiftShader frame).
    const resume = await ev(() => {
      const b = document.querySelector('.overlay.pause .play').getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    });
    await touch('touchStart', [{ ...resume, id: 60 }]);
    await page.waitForTimeout(80);
    await touch('touchEnd', []);
    check(await until(() => window.__match.state().running && !!document.querySelector('.touch-layer'), 6000), 'Resume carries on with the touch controls back');

    // Esc pauses in touch mode too (a tablet's keyboard); Resume again.
    await page.keyboard.press('Escape');
    check(await until(() => !!document.querySelector('.overlay.pause') && !window.__match.state().running, 4000), 'Esc pauses in touch mode');
    const resume2 = await ev(() => {
      const b = document.querySelector('.overlay.pause .play').getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    });
    await touch('touchStart', [{ ...resume2, id: 61 }]);
    await page.waitForTimeout(80);
    await touch('touchEnd', []);
    check(await until(() => window.__match.state().running, 6000), 'and Resume carries on');

    // Rotate.
    const turned = { width: start.height, height: start.width };
    // A notched phone's safe areas turn with it (the notch side becomes the top): set the fake insets to match.
    if (insets) {
      const [t, r, b, l] = insets.split(',').map(Number);
      const next = start.width > start.height ? [Math.max(r, l), 0, Math.max(b, 34), 0] : [0, t, Math.min(b, 21), t];
      await ev((v) => ['--sat', '--sar', '--sab', '--sal'].forEach((k, i) => document.documentElement.style.setProperty(k, `${v[i]}px`)), next);
    }
    await page.setViewportSize(turned);
    await page.waitForTimeout(2500);
    const canvas = await ev(() => {
      const c = document.querySelector('canvas').getBoundingClientRect();
      return { w: Math.round(c.width), h: Math.round(c.height) };
    });
    check(canvas.w === turned.width && canvas.h === turned.height, `the canvas follows the rotation (${canvas.w}x${canvas.h})`);
    await layoutCheck(`${label} rotated`);
    await shot('08-rotated');

    if (!full) throw new Error('short journey done');
    // Painted out with the touch controls up, then the results screen.
    await ev(() => window.__match.protect(false));
    const enemy = (await ev(() => window.__match.state())).roster.find((r) => r.team === 'teal').index;
    await ev((e) => {
      const n = window.__match.state().player.hitsToOut;
      for (let i = 0; i < n + 2; i++) window.__match.splat(0, e);
    }, enemy);
    await page.waitForTimeout(1500);
    await shot('09-painted-out');
    await ev(() => window.__match.setTimeLeft(1));
    await page.waitForSelector('.overlay.end', { timeout: 60000 });
    const endFits = await ev(() => {
      const b = document.querySelector('.end-buttons .play').getBoundingClientRect();
      const o = document.querySelector('.overlay.end');
      return { scrolls: o.scrollHeight > o.clientHeight, visible: b.width > 0, locked: window.__match.state().running || !!document.pointerLockElement };
    });
    check(endFits.visible && !endFits.locked, `the results screen shows and gives the controls back${endFits.scrolls ? ' (scrolls)' : ''}`);
    const touchGone = await ev(() => !document.querySelector('.touch-layer'));
    check(touchGone, 'the touch controls are gone on the results screen');
    await page.waitForTimeout(800);
    await shot('10-end');
    check((await ev(() => window.__match.state().phase)) === 'over', 'the round is over');
  } catch (e) {
    if (e.message !== 'short journey done') check(false, `${label} ran to the end (${e.message.split('\n')[0]})`);
  }
  check(problems.length === 0, `${label}: console clean apart from the two known warnings${problems.length ? `:\n  ${problems.slice(0, 10).join('\n  ')}` : ''}`);
  await ctx.close();
}

/**
 * Without a touch screen: a short desktop window (Play never covers a control), a touch laptop (Auto switches to
 * touch at the first touch and back at a mouse click), an iPad with a trackpad (pointer:fine, but touch mode from its
 * touch points), and the start screen's Touch controls option (On / Off / Auto, remembered).
 */
async function runDesktop() {
  console.log('\n== desktop: mouse and keyboard, a touch laptop, an iPad with a trackpad ==');
  const problems = [];
  const watch = (page) => {
    page.on('console', (m) => {
      if (m.type() !== 'error' && m.type() !== 'warning') return;
      const text = m.text();
      if (KNOWN.some((r) => r.test(text)) || NOISE.some((r) => r.test(text))) return;
      problems.push(`${m.type()}: ${text.slice(0, 300)}`);
    });
    page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  };
  const open = async (ctx) => {
    const page = await ctx.newPage();
    watch(page);
    await page.goto(`${base}/?testhooks&map=${map}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__match && window.__player, null, { timeout: 120000 });
    await page.waitForTimeout(1500);
    return page;
  };
  const touchOn = (page) => page.evaluate(() => document.documentElement.classList.contains('touch-mode'));
  try {
    // A short desktop window.
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 560 } });
      const page = await open(ctx);
      check(!(await touchOn(page)), 'desktop: no touch mode with a mouse');
      await page.locator('.mode-card', { hasText: 'Team Splat' }).click();
      await page.waitForTimeout(600);
      await startScreenCheck(page, 'desktop 1280x560 start screen (Team Splat)');
      if (shots) await page.screenshot({ path: join(shots, 'desktop-short-start.png') });
      // The Touch controls option: On, remembered across a reload, Off, then back to Auto.
      const pick = (name) => page.locator('.choice', { hasText: 'Touch controls' }).locator('.chip', { hasText: name }).click();
      await pick('On');
      await page.waitForTimeout(400);
      const on = await touchOn(page);
      await page.reload({ waitUntil: 'load' });
      await page.waitForFunction(() => window.__player, null, { timeout: 120000 });
      await page.waitForTimeout(800);
      const kept = await touchOn(page);
      await pick('Off');
      await page.waitForTimeout(400);
      const off = !(await touchOn(page));
      await pick('Auto');
      await page.waitForTimeout(400);
      const auto = !(await touchOn(page));
      check(on && kept && off && auto, `the Touch controls option turns touch on (${on}), is remembered (${kept}), turns it off (${off}) and back to Auto (${auto})`);
      await ctx.close();
    }
    // A touch laptop: a fine pointer and a touch screen.
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true });
      // Chromium's touch emulation reports (pointer: coarse); a real touch laptop's primary pointer is its touchpad
      // or mouse (fine), so report that.
      await ctx.addInitScript(() => {
        const mm = window.matchMedia.bind(window);
        window.matchMedia = (q) => (/pointer:\s*coarse/.test(q) && !/any-pointer/.test(q) ? { ...mm(q), matches: false, media: q } : mm(q));
      });
      const page = await open(ctx);
      const cdp = await ctx.newCDPSession(page);
      const before = await touchOn(page);
      const title = await page.evaluate(() => {
        const b = document.querySelector('.overlay.start h1, .overlay.start .title, .overlay.start header')?.getBoundingClientRect();
        return b ? { x: b.left + 8, y: b.top + b.height / 2 } : { x: 20, y: 20 };
      });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...title, id: 1 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(600);
      const afterTouch = await touchOn(page);
      await page.mouse.click(title.x, title.y);
      await page.waitForTimeout(600);
      const afterMouse = await touchOn(page);
      check(!before && afterTouch && !afterMouse, `a touch laptop on Auto: mouse controls first (${!before}), touch at the first touch (${afterTouch}), mouse again at a click (${!afterMouse})`);
      await ctx.close();
    }
    // An iPad with a trackpad: a Mac user agent, a fine pointer, but five touch points.
    {
      const ctx = await browser.newContext({
        viewport: { width: 1180, height: 820 },
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
      });
      await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 }));
      const page = await open(ctx);
      const fine = await page.evaluate(() => matchMedia('(pointer: fine)').matches);
      check(fine && (await touchOn(page)), `an iPad with a trackpad (pointer: fine ${fine}) gets touch controls`);
      await ctx.close();
    }
  } catch (e) {
    check(false, `desktop checks ran to the end (${e.message.split('\n')[0]})`);
  }
  check(problems.length === 0, `desktop: console clean apart from the two known warnings${problems.length ? `:\n  ${problems.slice(0, 10).join('\n  ')}` : ''}`);
}

for (const c of CASES) if (!only || only.has(c.label)) await run(c);
if (!only || only.has('desktop')) await runDesktop();
await browser.close();
console.log(failures.length ? `\n${failures.length} check(s) failed.` : '\nAll checks passed.');
process.exit(failures.length ? 1 : 0);
