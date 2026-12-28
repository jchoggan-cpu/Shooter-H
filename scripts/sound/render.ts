/**
 * Renders every sound of the game (src/game/audio/) to WAV files, and one demo with them all in a row and a list of
 * times, since a cloud session cannot listen (measure.py next to this measures them). From the project folder:
 *   SOUND_OUT=<folder> npx vitest run --config scripts/sound/vitest.config.ts
 *   python3 scripts/sound/measure.py <folder> [name prefix ...]     (needs numpy, scipy, matplotlib)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderTake, SOUND_IDS, soundDef } from '../../src/game/audio/catalog';
import { SR } from '../../src/game/audio/dsp';

export function wav(data: Float32Array): Buffer {
  const b = Buffer.alloc(44 + data.length * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + data.length * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24);
  b.writeUInt32LE(SR * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(data.length * 2, 40);
  data.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return b;
}

export function renderAll(out: string): { sounds: number; takes: number; seconds: number; ms: number; slowest: [string, number][] } {
  mkdirSync(out, { recursive: true });
  const times: [string, number][] = [];
  const parts: Float32Array[] = [];
  const index: string[] = [];
  let at = 0;
  let ms = 0;
  let seconds = 0;
  for (const id of SOUND_IDS) {
    const def = soundDef(id);
    const clock = `${Math.floor(at / SR / 60)}:${((at / SR) % 60).toFixed(1).padStart(4, '0')}`;
    index.push(`${clock}  ${id}${def.takes > 1 ? ` (${def.takes} takes)` : ''}`);
    for (let k = 0; k < def.takes; k++) {
      const t0 = performance.now();
      const data = renderTake(id, k);
      const t = performance.now() - t0;
      ms += t;
      seconds += data.length / SR;
      times.push([`${id}#${k}`, +t.toFixed(1)]);
      writeFileSync(join(out, `${id}.${k}.wav`), wav(data));
      // In the demo each sound plays at its in-game loudness; loops go round three times.
      for (let n = 0; n < (def.loop ? 3 : 1); n++) {
        parts.push(data.map((v) => v * Math.sqrt(def.gain)));
        at += data.length;
      }
      const gap = new Float32Array(Math.round(SR * 0.22));
      parts.push(gap);
      at += gap.length;
    }
    const gap = new Float32Array(Math.round(SR * 0.4));
    parts.push(gap);
    at += gap.length;
  }
  const all = new Float32Array(at);
  let o = 0;
  for (const p of parts) {
    all.set(p, o);
    o += p.length;
  }
  writeFileSync(join(out, 'demo.wav'), wav(all));
  writeFileSync(join(out, 'demo-index.txt'), index.join('\n') + '\n');
  times.sort((a, b) => b[1] - a[1]);
  return { sounds: SOUND_IDS.length, takes: times.length, seconds: +seconds.toFixed(1), ms: Math.round(ms), slowest: times.slice(0, 6) };
}
