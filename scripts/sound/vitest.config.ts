import { defineConfig } from 'vitest/config';

/** Only for `scripts/sound/render.run.ts` (a project without vite-node or tsx runs TypeScript through vitest). */
export default defineConfig({ test: { environment: 'node', include: ['scripts/sound/*.run.ts'] } });
