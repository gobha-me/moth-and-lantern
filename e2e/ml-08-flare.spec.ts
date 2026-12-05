// In dev and VITE_TEST_HOOKS=1 builds, window.__ml.getOil(): number reads the
// live player's oil. KeyE follows the normal keyboard path in src/main.ts.

import { expect, test, type Page } from '@playwright/test';

type FlareTestHook = { getOil(): number };

function readOil(page: Page): Promise<number> {
  return page.evaluate(() => {
    const hook = (window as Window & { __ml?: FlareTestHook }).__ml;
    if (typeof hook?.getOil !== 'function') {
      throw new Error('Expected window.__ml.getOil() to read the live player oil');
    }
    return hook.getOil();
  });
}

test('pressing E spends 8 oil on each flare', async ({ page }) => {
  await page.goto('/');
  // #70: Enter starts a run; the two E presses below are gameplay flares.
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await expect(page.getByTestId('random-seed')).toBeEnabled();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('title-screen')).toBeHidden();
  const startingOil = await readOil(page);

  await page.keyboard.press('KeyE');
  await expect.poll(() => readOil(page)).toBe(startingOil - 8);

  await page.keyboard.press('KeyE');
  await expect.poll(() => readOil(page)).toBe(startingOil - 16);
});
