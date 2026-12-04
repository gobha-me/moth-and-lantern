import { defineConfig } from '@playwright/test';

const channel = process.env.PW_CHANNEL === ''
  ? undefined
  : process.env.PW_CHANNEL ?? 'chrome';
const port = 4174;
const baseURL = `http://127.0.0.1:${port}`;
const outDir = '.e2e/dist';

export default defineConfig({
  testDir: './e2e',
  use: {
    baseURL,
    headless: true,
    ...(channel ? { channel } : {}),
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: {
    command: `VITE_TEST_HOOKS=1 npm run build -- --outDir ${outDir} && npm run preview -- --outDir ${outDir} --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
