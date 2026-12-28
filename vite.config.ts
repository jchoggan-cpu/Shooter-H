import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { attachRelay, netInfo } from './scripts/host/relay.mjs';

/**
 * Step 3b: the dev server also runs the home Wi-Fi relay at /net (the same code `npm run host` uses), so a
 * multiplayer game can be played and smoke-tested with `npm run dev` (and the `?testhooks` hooks).
 */
function netRelay(): Plugin {
  return {
    name: 'splat-squad-net-relay',
    configureServer(server) {
      if (server.httpServer) attachRelay(server.httpServer as import('node:http').Server, { log: (line) => server.config.logger.info(`[net] ${line}`) });
      server.middlewares.use('/net-info', (req, res) => netInfo(req, res));
    },
  };
}

/** The smoke test's build of the game with the `?testhooks` hooks in (`npm run host -- --testhooks`): never dist/. */
const testHooksBuild = process.env.SPLAT_TESTHOOKS === '1';

// Ports stay below 49152 so Windows' dynamic port reservations can never claim them.
export default defineConfig(({ command }) => ({
  plugins: [react(), netRelay()],
  // The test hooks: on the dev server and in unit tests, and in the smoke build; a normal build drops them.
  // Every build has its own id: online, a page left open across an update must not play with newer ones.
  define: { __SPLAT_TESTHOOKS__: JSON.stringify(command === 'serve' || testHooksBuild), __SPLAT_BUILD__: JSON.stringify(Date.now().toString(36)) },
  server: { port: 5173, strictPort: true },
  build: {
    outDir: testHooksBuild ? 'dist-testhooks' : 'dist',
    // Older iPhones and iPads: Safari before 16.4 cannot parse class static blocks (three.js has some), and a
    // script that fails to parse leaves a white screen. Build for Safari 15 so those devices still start.
    target: ['es2020', 'safari15', 'chrome100', 'firefox100', 'edge100'],
    rolldownOptions: {
      output: {
        // Split the big, rarely-changing engines out of the app code so browsers cache them.
        codeSplitting: {
          groups: [
            { name: 'rapier', test: /node_modules[\\/]@dimforge/ },
            { name: 'three', test: /node_modules[\\/]three/ },
          ],
        },
      },
    },
    // Rapier's physics engine is inlined WebAssembly (~2 MB), so its chunk is large by design.
    chunkSizeWarningLimit: 2500,
  },
  preview: { port: 4173, strictPort: true },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
  },
}));
