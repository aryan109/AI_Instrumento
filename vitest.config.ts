import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['packages/**/*.{test,spec}.ts', 'apps/**/*.{test,spec}.ts', 'tests/**/*.{test,spec}.ts'],
    // golden frames need the reference GPU: run them via `npm run test:golden` (vitest.golden.config.ts)
    exclude: ['**/node_modules/**', '**/.git/**', 'tests/e2e/**', 'tests/golden/**', 'tests/desktop/**', '**/src-tauri/target/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
    },
  },
});
