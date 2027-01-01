#!/usr/bin/env node
/**
 * What a guest hears, run by hand (not in CI): a host and a guest (two pages of one headless Chromium, over the dev
 * server's relay, on Rainbow Park), and `window.__sound` on the guest. The host shoots, is hit, painted out, switches blaster, uses its
 * skill, walks and throws a balloon; the guest must hear each from where it happens, with no new kinds of messages.
 * Then the other way round: the host must hear the guest thrown up by a trampoline, and the guest's skill.
 *   NODE_PATH=$(npm root -g) node scripts/smoke/sound-guest.mjs [--url http://localhost:5173]      (npm run dev running)
 */
import { createRequire } from 'node:module';

const i = process.argv.indexOf('--url');
const base = i > 0 ? process.argv[i + 1] : 'http://localhost:5173';
const args = { map: 'park', pad: [-5, 0, 10] }; // (a map with trampolines, and one of them)
const { chromium } = createRequire(import.meta.url)('playwright');
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${what}`);
};
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const open = async (character) => {
  const page = await (await browser.newContext({ viewport: { width: 400, height: 240 } })).newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/?testhooks&quality=low&map=${args.map}&touch=0&character=${character}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__net && window.__sound, null, { timeout: 120000 });
  await page.locator('[data-menu=settings]').click();
  await page.locator('[aria-label="Sound"] button', { hasText: 'Full' }).click();
  await page.locator('[data-menu=close]').click();
  await page.waitForFunction(() => window.__sound.state().ready, null, { timeout: 60000 });
  return page;
};
try {
  const host = await open('bigBonk');
  const guest = await open('zappy');
  await host.evaluate(() => window.__net.host());
  await host.waitForFunction(() => !!window.__net.inspect().lobby, null, { timeout: 30000 });
  await host.evaluate((mapId) => window.__net.options({ mapId, level: 'rookie', teamSize: 2 }), args.map);
  await guest.evaluate(() => window.__net.join());
  await guest.waitForFunction(() => !!window.__net.inspect().lobby, null, { timeout: 30000 });
  await host.evaluate(() => window.__net.play());
  for (const p of [host, guest]) {
    await p.waitForFunction(() => window.__match?.state().phase === 'playing', null, { timeout: 120000 });
    await p.evaluate(() => window.__match.resume());
  }
  for (const p of [host, guest]) await p.waitForFunction(() => window.__match.state().running, null, { timeout: 120000 });
  const [h, g] = await Promise.all([host, guest].map((p) => p.evaluate(() => window.__match.state().me)));
  console.log(`       host is place ${h}, guest place ${g}`);
  // Only the two of them make noise, side by side, facing the same way.
  await host.evaluate(() => window.__match.holdBots(true));
  // (At the host's own spawn: open ground.)
  const [hx, hy, hz] = await host.evaluate(() => window.__player.state().feet);
  const place = async () => {
    await host.evaluate(([x, y, z]) => (window.__player.teleport(x, y + 0.1, z, 0), window.__player.look(0, -0.5)), [hx, hy, hz]);
    await guest.evaluate(([x, y, z]) => (window.__player.teleport(x, y + 0.1, z, 0), window.__player.look(0, 0)), [hx + (hx > 0 ? -4 : 4), hy, hz]);
    await guest.waitForTimeout(3500);
  };
  await place();
  const hears = async (what, pattern, act, ms = 25000) => {
    await guest.evaluate(() => window.__sound.clear());
    await act();
    const got = await guest
      .waitForFunction((re) => window.__sound.log(600).find((l) => new RegExp(re).test(l.id) && l.state === 'played' && !l.own), pattern, { timeout: ms })
      .then((r) => r.jsonValue())
      .catch(() => null);
    check(!!got, `the guest hears ${what}: ${got ? `${got.id}, level ${got.gain}, pan ${got.pan}` : 'nothing'}`);
    if (!got) console.log('       heard instead:', JSON.stringify(await guest.evaluate(() => window.__sound.state().counts)));
  };
  await hears("the host's shot", '^shot\\.starter\\.far', () => host.evaluate(() => window.__paint.fire(2)));
  await hears('the host switching blaster', '^switch\\.bloopPump', () => host.evaluate(() => window.__gear.give('bloopPump')));
  await hears("the host's pump", '^shot\\.pump\\.far', () => host.evaluate(() => window.__paint.fire(1)));
  await hears("the host's stomp", '^skill\\.stomp', () => host.evaluate(() => window.__player.skill()));
  await hears("the host's steps", '^step\\.', async () => {
    // (Where the host is, on both devices: a walk into a wall makes no steps.)
    const at = () => Promise.all([host.evaluate(() => window.__player.state().feet), guest.evaluate((i) => window.__match.state().people[i].feet, h)]);
    const before = await at();
    await host.evaluate(() => window.__player.keys({ forward: true }));
    for (let k = 0; k < 5; k++) {
      await host.waitForTimeout(800);
      console.log('       walking:', JSON.stringify(await at()));
    }
    await host.evaluate(() => window.__player.keys({}));
    console.log('       walked from', JSON.stringify(before));
    console.log('       asked for:', JSON.stringify(await guest.evaluate(() => window.__sound.log(8))));
  });
  await place();
  await hears('the balloon', '^balloon\\.burst', async () => {
    await host.evaluate(() => window.__gear.give('waterBalloons'));
    await host.evaluate(() => window.__gear.use());
  });
  await place();
  // Hit by whichever bot is on the other side.
  const rival = await host.evaluate((me) => {
    const r = window.__match.state().roster;
    return r.find((p) => p.team !== r[me].team).index;
  }, h);
  await host.waitForTimeout(3000);
  await hears('the host being hit', '^voice\\.bigBonk\\.hit', () => host.evaluate(([v, b]) => window.__match.splat(v, b), [h, rival]));
  await hears('the host painted out', '^voice\\.bigBonk\\.out', () => host.evaluate(([v, b]) => { for (let k = 0; k < 6; k++) window.__match.splat(v, b); }, [h, rival]));
  // And the guest's own reaction, right in its ears.
  await guest.evaluate(() => window.__sound.clear());
  const other = await host.evaluate((me) => {
    const r = window.__match.state().roster;
    return r.find((p) => p.team !== r[me].team).index;
  }, g);
  await host.evaluate(([v, b]) => window.__match.splat(v, b), [g, other]);
  check(await guest.waitForFunction(() => window.__sound.log(600).some((l) => l.id.startsWith('voice.zappy') && l.own && l.state === 'played'), null, { timeout: 15000 }).then(() => true, () => false), "the guest's own voice, for itself");
  // The other way round: the host hears the guest on a pad (its height arrives blended between the guest's poses).
  const hostHears = async (pattern, act) => {
    await host.evaluate(() => window.__sound.clear());
    await act();
    const got = await host
      .waitForFunction((re) => window.__sound.log(600).find((l) => new RegExp(re).test(l.id) && l.state === 'played' && !l.own), pattern, { timeout: 25000 })
      .then((x) => x.jsonValue(), () => null);
    check(!!got, `the host hears the guest: ${got ? `${got.id}, level ${got.gain}` : `no ${pattern}`}`);
  };
  const pad = args.pad;
  await guest.waitForFunction(() => window.__match.state().player.status !== 'out', null, { timeout: 60000 });
  await host.evaluate(([x, y, z]) => window.__player.teleport(x + 4, y + 0.1, z, 0), pad);
  await hostHears('^pad\\.boing', () => guest.evaluate(([x, y, z]) => window.__player.teleport(x, y + 1.5, z, 0), pad));
  await hostHears('^skill\\.overclock', () => guest.evaluate(() => window.__player.skill()));
  check(errors.length === 0, `no console errors${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  check(false, `the script stopped: ${e.message}`);
  console.log(errors.slice(0, 5));
} finally {
  await browser.close();
}
console.log(failed ? `${failed} FAIL` : 'all ok');
process.exit(failed ? 1 : 0);
