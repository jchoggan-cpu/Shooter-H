import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Ports stay below 49152 so Windows' dynamic port reservations can never claim them.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  build: {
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
});
