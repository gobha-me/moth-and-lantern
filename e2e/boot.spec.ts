import { expect, test } from '@playwright/test';

test('production page boots in a desktop browser', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));

  const startedAt = Date.now();
  await page.goto('/');
  const elapsedMs = Date.now() - startedAt;

  expect(await page.locator('canvas').count()).toBeGreaterThan(0);
  // Wall time from starting page.goto until its default load event completes.
  expect(elapsedMs).toBeLessThan(5_000);
  expect(errors).toEqual([]);
});
