import { defineConfig } from '@playwright/test';

const channel = process.env.PW_CHANNEL === ''
  ? undefined
  : process.env.PW_CHANNEL ?? 'chrome';

export default defineConfig({
  testDir: './e2e',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    headless: true,
    ...(channel ? { channel } : {}),
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: {
    command: 'VITE_TEST_HOOKS=1 npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
