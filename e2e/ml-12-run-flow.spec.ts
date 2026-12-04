/**
 * ML-12 DOM contract. The following data-testid values are scoped to #ui-layer:
 * - title-screen contains seed-input (an editable input with the displayed
 *   seed), start-run (starts the entered seed), and random-seed (a button
 *   that either starts a random run or offers a new seed in the input).
 * - summary-screen contains summary-seed, summary-floors (floors cleared),
 *   summary-relics, summary-time, and restart-run (a tappable control that
 *   starts a fresh random run directly).
 * - After a completed run, title-screen displays last-seed, best-floor,
 *   and best-time. Field selectors identify the displayed values.
 *
 * In VITE_TEST_HOOKS=1 builds, window.__ml.getRun(): Run | null reads the
 * current seeded world (src/run.ts), with null on the title. The existing
 * getOil(): number reads the live player's oil. KeyE drains oil through
 * normal gameplay. The summary appears after the oil-zero death sequence.
 */

import { expect, test, type Page } from '@playwright/test';
import { MAX_OIL } from '../src/player';
import { generateRun, type Run } from '../src/run';

type RunFlowTestHook = { getRun(): Run | null; getOil(): number };

test.use({ hasTouch: true });

function readRun(page: Page): Promise<Run | null> {
  return page.evaluate(() => {
    const hook = (window as Window & { __ml?: RunFlowTestHook }).__ml;
    if (typeof hook?.getRun !== 'function') {
      throw new Error('Expected window.__ml.getRun() to read the current seeded run');
    }
    return hook.getRun();
  });
}

function readOil(page: Page): Promise<number> {
  return page.evaluate(() => {
    const hook = (window as Window & { __ml?: RunFlowTestHook }).__ml;
    if (typeof hook?.getOil !== 'function') {
      throw new Error('Expected window.__ml.getOil() to read the live player oil');
    }
    return hook.getOil();
  });
}

async function startSeededRun(page: Page, seed: string): Promise<void> {
  const title = page.locator('#ui-layer').getByTestId('title-screen');
  await expect(title).toBeVisible();
  await expect(title.getByTestId('seed-input')).toHaveValue(/\S/);
  await title.getByTestId('seed-input').fill(seed);
  await title.getByTestId('start-run').click();
  await expect(title).toBeHidden();
  await expect.poll(() => readRun(page)).toEqual(generateRun(seed));
  await expect.poll(() => readOil(page)).toBe(MAX_OIL);
}

async function drainOilWithFlares(page: Page): Promise<void> {
  // ML-08 flares cost 8 oil and ML-03 clamps oil at zero.
  const flareCount = Math.ceil(MAX_OIL / 8);
  for (let index = 0; index < flareCount; index += 1) {
    await page.keyboard.press('KeyE');
  }
  await expect.poll(() => readOil(page)).toBe(0);
}

test('plays an entered seed, shows its death summary, and taps into a new run without reloading', async ({ page }) => {
  const seed = 'ml12-moonflower';
  const summary = page.locator('#ui-layer').getByTestId('summary-screen');
  await page.goto('/');
  const documentRoot = page.locator('html');
  await documentRoot.evaluate((root) => root.setAttribute('data-ml12-original-document', ''));

  await startSeededRun(page, seed);
  await expect(summary).toBeHidden();
  await drainOilWithFlares(page);

  await expect(summary).toBeVisible();
  await expect(summary.getByTestId('summary-seed')).toHaveText(seed);
  await expect(summary.getByTestId('summary-floors')).toHaveText(/\b0\b/);
  await expect(summary.getByTestId('summary-relics')).toBeVisible();
  await expect(summary.getByTestId('summary-time')).toHaveText(/\d/);
  await expect(documentRoot).toHaveAttribute('data-ml12-original-document', '');

  await summary.getByTestId('restart-run').tap();
  await expect(summary).toBeHidden();
  await expect(page.locator('#ui-layer').getByTestId('title-screen')).toBeHidden();
  await expect.poll(async () => {
    const restartedSeed = (await readRun(page))?.seed ?? '';
    return restartedSeed === seed ? '' : restartedSeed;
  }).toMatch(/\S/);
  await expect.poll(() => readOil(page)).toBe(MAX_OIL);
  await expect(documentRoot).toHaveAttribute('data-ml12-original-document', '');

  await page.keyboard.press('KeyE');
  await expect.poll(() => readOil(page)).toBeLessThan(MAX_OIL);
  await expect(summary).toBeHidden();
});

test('the title offers a random seed without typing one', async ({ page }) => {
  await page.goto('/');
  const title = page.locator('#ui-layer').getByTestId('title-screen');
  const seedInput = title.getByTestId('seed-input');
  await expect(seedInput).toBeVisible();
  await expect(seedInput).toHaveValue(/\S/);
  const initialSeed = await seedInput.inputValue();
  expect(await readRun(page)).toBeNull();

  await title.getByRole('button').and(title.getByTestId('random-seed')).click();
  await expect.poll(async () => {
    const run = await readRun(page);
    if (run) return run.seed;

    const [previewSeed] = await seedInput.evaluateAll((inputs) => (
      inputs.map((input) => (input as HTMLInputElement).value)
    ));
    return previewSeed === initialSeed ? '' : (previewSeed ?? '');
  }).toMatch(/\S/);
});

test('the title shows the last seed and local best after reloading in the same browser', async ({ page }) => {
  const seed = 'ml12-local-best';
  const ui = page.locator('#ui-layer');
  await page.clock.install();
  await page.goto('/');
  await startSeededRun(page, seed);
  await page.clock.runFor(2_000);
  await drainOilWithFlares(page);
  await expect(ui.getByTestId('summary-screen')).toBeVisible();
  await expect(ui.getByTestId('summary-time')).toHaveText(/[1-9]/);

  await page.reload();

  const title = ui.getByTestId('title-screen');
  await expect(title).toBeVisible();
  await expect(title.getByTestId('last-seed')).toHaveText(seed);
  await expect(title.getByTestId('best-floor')).toHaveText(/\d/);
  await expect(title.getByTestId('best-time')).toHaveText(/[1-9]/);
});
