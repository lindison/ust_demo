import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// Resolve the workspace package to its TS source directly (no build step needed
// for the pure engine). Guarantees resolution regardless of npm symlink quirks.
export default defineConfig({
  resolve: {
    alias: {
      '@ust/shared-types': fileURLToPath(new URL('../shared-types/src/index.ts', import.meta.url)),
    },
  },
});
