import { defineConfig } from 'vitest/config';

// GPU-dependent golden-frame suite; run with `npm run test:golden` on the reference machine only.
export default defineConfig({
  test: {
    include: ['tests/golden/**/*.test.ts'],
    testTimeout: 120_000,
    hookTimeout: 900_000,
    fileParallelism: false,
  },
});
