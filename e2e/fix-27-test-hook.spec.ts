// The test build uses VITE_TEST_HOOKS=1 npm run build. The plain production build
// uses npm run build with VITE_TEST_HOOKS unset. Both are loaded in Chromium via Vite preview.

import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';
import { preview, type PreviewServer } from 'vite';

const run = promisify(execFile);

for (const testHooks of [false, true]) {
  test(testHooks ? 'test build exposes a callable lighting hook' : 'production build omits the lighting hook', async ({ page }) => {
    const outDir = await mkdtemp(join(tmpdir(), 'ml-test-hook-'));
    const env = { ...process.env };
    if (testHooks) {
      env.VITE_TEST_HOOKS = '1';
    } else {
      delete env.VITE_TEST_HOOKS;
    }

    let server: PreviewServer | undefined;
    try {
      await run('npm', ['run', 'build', '--', '--outDir', outDir], { env });
      server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
      const url = server.resolvedUrls?.local[0];
      if (!url) throw new Error('Vite preview did not report a local URL');

      expect((await page.goto(url))?.ok()).toBe(true);
      // The game entry point sets the canvas width inline when it boots.
      await expect(page.locator('#game-canvas')).toHaveAttribute('style', /width: \d+px/);

      if (!testHooks) {
        expect(await page.evaluate(() => '__ml' in window), 'window.__ml is registered').toBe(false);
        return;
      }

      const callbackRan = await page.evaluate(() => {
        const hook = window.__ml;
        if (typeof hook?.renderLightingFrame !== 'function') {
          throw new Error('Expected window.__ml.renderLightingFrame to be a function');
        }
        let drewScene = false;
        hook.renderLightingFrame(100, () => { drewScene = true; });
        return drewScene;
      });
      expect(callbackRan).toBe(true);
    } finally {
      await server?.close();
      await rm(outDir, { recursive: true, force: true });
    }
  });
}
