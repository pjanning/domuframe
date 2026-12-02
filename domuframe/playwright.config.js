// Browser E2E tests with emulated viewports (Chromium). These complement,
// but never replace, tests on a real legacy Android WebView (ROADMAP M1).
import { defineConfig } from '@playwright/test';

const PORT = 18090;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30000,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    hasTouch: true,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: {
    command: 'node src/main.js',
    url: `http://127.0.0.1:${PORT}/readyz`,
    reuseExistingServer: false,
    timeout: 20000,
    env: {
      DOMUFRAME_RUNTIME: 'dev',
      DOMUFRAME_SETTINGS: 'tests/fixtures/settings.e2e.yaml',
      DOMUFRAME_DISPLAY_PORT: String(PORT),
      DOMUFRAME_ADMIN_PORT: '18099',
      DOMUFRAME_FAKE_NOW: '2026-12-01T17:26:00+01:00',
      DOMUFRAME_LOG_LEVEL: 'warn',
    },
  },
});
