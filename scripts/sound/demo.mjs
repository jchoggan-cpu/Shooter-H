#!/usr/bin/env node
/**
 * Every sound as the player hears it: each take at its in-game loudness through the game's own compressor and limiter
 * (Sound: Full), written as one WAV with a list of times. By hand, with `npm run dev` running:
 *   NODE_PATH=$(npm root -g) node scripts/sound/demo.mjs --out <folder> [--url http://localhost:5173]
 */
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const arg = (name, or) => (process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : or);
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 200, height: 150 } });
await page.goto(`${arg('url', 'http://localhost:5173')}/?testhooks&quality=low&map=training`);
await page.waitForFunction(() => window.__sound, null, { timeout: 120000 });
const parts = [];
const times = [];
let samples = 0;
let peak = 0;
for (const id of await page.evaluate(() => window.__sound.ids())) {
  const r = await page.evaluate((x) => window.__sound.demo(x), id);
  times.push(`${Math.floor(samples / 44100 / 60)}:${((samples / 44100) % 60).toFixed(1).padStart(4, '0')}  ${id}${r.takes > 1 ? ` (${r.takes} takes)` : ''}`);
  const pcm = Buffer.from(r.pcm, 'base64');
  parts.push(pcm);
  samples += pcm.length / 2;
  peak = Math.max(peak, r.peak);
}
await browser.close();
const head = Buffer.alloc(44);
head.write('RIFF', 0);
head.writeUInt32LE(36 + samples * 2, 4);
head.write('WAVEfmt ', 8);
head.writeUInt32LE(16, 16);
head.writeUInt16LE(1, 20);
head.writeUInt16LE(1, 22);
head.writeUInt32LE(44100, 24);
head.writeUInt32LE(88200, 28);
head.writeUInt16LE(2, 32);
head.writeUInt16LE(16, 34);
head.write('data', 36);
head.writeUInt32LE(samples * 2, 40);
writeFileSync(join(arg('out', '.'), 'sound-demo.wav'), Buffer.concat([head, ...parts]));
writeFileSync(join(arg('out', '.'), 'sound-demo.txt'), `${times.join('\n')}\n`);
console.log(`${times.length} sounds, ${(samples / 44100).toFixed(0)} s, loudest sample ${peak}`);
