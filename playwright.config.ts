import { defineConfig, devices } from '@playwright/test';

// WEB_PORT: run the web app on another port when 3000 is taken by something else
const PORT = Number(process.env.WEB_PORT || 3000);

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // the journeys play music in real time and time their scoring; more than 4 browsers at once on
  // one machine makes them miss their timing windows (see OWNER_TEST_GUIDE §0)
  workers: process.env.CI ? 1 : 4,
  reporter: 'html',
  use: {
    baseURL: process.env.BASE_URL || `http://localhost:${PORT}`,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      // PW_CHANNEL=chrome (or msedge) uses the browser installed on this machine instead of
      // Playwright's downloaded build, e.g. when the bundled browser is out of date.
      use: { ...devices['Desktop Chrome'], ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}) },
    },
  ],
  webServer: {
    // another port: run Next from apps/web, as `npm run dev` does (the export route finds the repo from there)
    command: PORT === 3000 ? 'npm run dev:web' : `npm run predev && npx next dev -p ${PORT}`,
    cwd: PORT === 3000 ? undefined : 'apps/web',
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60000,
  },
});
