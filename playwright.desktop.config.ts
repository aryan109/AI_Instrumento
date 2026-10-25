import { defineConfig } from '@playwright/test';

/** the built desktop app (X1): no web server, the test launches the exe and attaches over CDP */
export default defineConfig({
  testDir: './tests/desktop',
  workers: 1,
  reporter: 'line',
  use: { trace: 'retain-on-failure' },
});
