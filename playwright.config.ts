import { defineConfig } from '@playwright/test';

const PORT = 3100;

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: 'chrome', // uses the locally installed Google Chrome
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    // Fresh embedded database for every run; production build.
    command: `node e2e/reset-db.mjs && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    timeout: 120_000,
    reuseExistingServer: false,
    // Set E2E_DATABASE_URL to run against a real PostgreSQL database (it must be empty).
    env: {
      PGLITE_DATA_DIR: './e2e/.data/pglite', NODE_ENV: 'production', SETUP_TOKEN: '',
      DATABASE_URL: process.env.E2E_DATABASE_URL ?? '', DATABASE_SSL: process.env.DATABASE_SSL ?? 'true',
    },
  },
});
