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

test('valid but incomplete metadata falls back before the first art render', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/art/moth-knight.json', async route => {
    const response = await route.fetch();
    const spec = await response.json();
    delete spec.animations.idle;
    await route.fulfill({ response, json: spec });
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => window.__ml!.getArtState())).toMatchObject({ ready: true, loaded: false });
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('title-screen')).toBeHidden();
  const before = await page.evaluate(() => window.__ml!.getPlayerPosition());
  await page.keyboard.down('KeyD');
  await expect.poll(() => page.evaluate(() => window.__ml!.getPlayerPosition().x)).toBeGreaterThan(before.x + 5);
  await page.keyboard.up('KeyD');
  expect(errors).toEqual([]);
});

test('a delayed PNG keeps title, clock and oil gated until art is ready', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false }));
    const pad = { id: 'loading pad', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] });
    (window as Window & { loadingPad?: typeof pad }).loadingPad = pad;
  });
  await page.route('**/art/moth-knight.png', async route => {
    await new Promise(resolve => setTimeout(resolve, 2500));
    await route.continue();
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.keyboard.press('Enter');
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('start-prompt')).toHaveText('Loading…');
  await expect(page.getByTestId('random-seed')).toBeDisabled();
  await expect(page.getByTestId('start-run')).toBeDisabled();
  // Pointer taps on the disabled controls and a held pad must not queue starts.
  const box = await page.getByTestId('random-seed').boundingBox();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.evaluate(() => {
    const pad = (window as Window & { loadingPad: { buttons: GamepadButton[] } }).loadingPad;
    Object.assign(pad.buttons[0], { value: 1, pressed: true, touched: true });
  });
  const loading = await page.evaluate(() => ({
    art: window.__ml!.getArtState(), run: window.__ml!.getRun(), oil: window.__ml!.getOil(),
    alpha: document.querySelector<HTMLCanvasElement>('#game-canvas')!.getContext('2d')!.getImageData(160, 90, 1, 1).data[3],
  }));
  expect(loading).toMatchObject({ art: { ready: false }, run: null, oil: 100, alpha: 255 });
  await expect.poll(() => page.evaluate(() => window.__ml!.getArtState()), { timeout: 6000 })
    .toMatchObject({ ready: true, loaded: true });
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await expect(page.getByTestId('random-seed')).toBeEnabled();
  expect(await page.evaluate(() => window.__ml!.getRun())).toBeNull();
  expect(await page.evaluate(() => window.__ml!.getOil())).toBe(100);
  await page.clock.install();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('title-screen')).toBeHidden();
  expect(await page.evaluate(() => window.__ml!.getOil())).toBe(100);
  for (let i = 0; i < 13; i++) await page.keyboard.press('KeyE');
  await page.clock.runFor(350);
  await expect(page.getByTestId('summary-screen')).toBeVisible();
  await expect(page.getByTestId('summary-time')).toHaveText('0:00');
  expect(errors).toEqual([]);
});

test('unsettled image request times out to a playable placeholder and ignores late success', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/art/moth-knight.png', async route => {
    await pending;
    await route.continue();
  });
  try {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('random-seed')).toBeDisabled();
    await expect.poll(() => page.evaluate(() => window.__ml!.getArtState()), { timeout: 8000 })
      .toMatchObject({ ready: true, loaded: false });
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('title-screen')).toBeHidden();
    const response = page.waitForResponse('**/art/moth-knight.png');
    release();
    expect((await response).ok()).toBe(true);
    await page.keyboard.press('KeyE');
    expect(await page.evaluate(() => window.__ml!.getOil())).toBe(92);
    expect(await page.evaluate(() => window.__ml!.getArtState())).toMatchObject({ ready: true, loaded: false });
    expect(errors).toEqual([]);
  } finally {
    release();
  }
});

test('invalid pool band metadata selects placeholders rather than entering the mask render loop', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/art/pool-edge.json', async route => {
    const response = await route.fetch();
    const spec = await response.json();
    spec.bands_px_offset_and_cutout_opacity[0] = [-100, 0.25];
    await route.fulfill({ response, json: spec });
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => window.__ml!.getArtState())).toMatchObject({ ready: true, loaded: false });
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('title-screen')).toBeHidden();
  const before = await page.evaluate(() => window.__ml!.getPlayerPosition());
  await page.keyboard.down('KeyD');
  await expect.poll(() => page.evaluate(() => window.__ml!.getPlayerPosition().x)).toBeGreaterThan(before.x + 5);
  await page.keyboard.up('KeyD');
  expect(errors).toEqual([]);
});
