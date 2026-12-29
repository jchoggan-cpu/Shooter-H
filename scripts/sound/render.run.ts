import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { renderAll } from './render';

it('renders every sound to SOUND_OUT', () => {
  const out = process.env.SOUND_OUT;
  if (!out) throw new Error('Set SOUND_OUT to a folder for the WAV files.');
  writeFileSync(join(out, 'render.json'), JSON.stringify(renderAll(out), null, 1));
}, 120000);
