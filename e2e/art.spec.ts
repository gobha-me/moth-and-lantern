import { expect, test } from '@playwright/test';

test('missing atlas falls back to the placeholder renderer and remains playable', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/art/moth-knight.png', route => route.abort());
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => window.__ml!.getArtState())).toMatchObject({ ready: true, loaded: false });
  await expect.poll(() => page.evaluate(() => window.__ml!.getLightRadius())).toBeGreaterThan(0);
  const placeholderPixel = await page.evaluate(() => {
    const { x, y } = window.__ml!.getPlayerPosition();
    const ctx = document.querySelector<HTMLCanvasElement>('#game-canvas')!.getContext('2d')!;
    return Array.from(ctx.getImageData(x, y, 1, 1).data);
  });
  expect(placeholderPixel).toEqual([230, 221, 203, 255]);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('title-screen')).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.__ml!.getLightRadius())).toBeGreaterThan(0);
  const before = await page.evaluate(() => window.__ml!.getPlayerPosition());
  await page.keyboard.down('KeyD');
  await expect.poll(() => page.evaluate(() => window.__ml!.getPlayerPosition().x)).toBeGreaterThan(before.x + 5);
  await page.keyboard.up('KeyD');
  expect(errors).toEqual([]);
});

test('malformed JSON metadata also selects the placeholder renderer', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/art/moth-knight.json', route => route.fulfill({
    contentType: 'application/json', body: '{ invalid json',
  }));
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => window.__ml!.getArtState())).toMatchObject({ ready: true, loaded: false });
  await expect.poll(() => page.evaluate(() => window.__ml!.getLightRadius())).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
