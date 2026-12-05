/**
 * #62: existing VITE_TEST_HOOKS=1 getRun()/getArenaState() read-only hooks,
 * existing title/seed/exit selectors, and a separate plain production build.
 * The production probe reads the currently rendered 8x8 #e6ddcb player square
 * from #game-canvas; entry/hit flicker may temporarily dim it. This is a
 * measurement seam for the current placeholder art, not a new art requirement.
 * Ambiguities: no new modifier-chord, repeat, or focus-transfer policy is
 * asserted. Short holds, pixel thresholds and clock budgets below are test
 * tolerances, not movement tuning. The seed field exists on the title only.
 * Existing combat, shrine and exit activation tests still apply.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, test, type Page } from '@playwright/test';
import { preview, type PreviewServer } from 'vite';

const run = promisify(execFile);
type Point = { x: number; y: number };
type Keydown = { code: string; prevented: boolean };
const directions = [
  { key: 'KeyW', arrow: 'ArrowUp', x: 0, y: -1 },
  { key: 'KeyA', arrow: 'ArrowLeft', x: -1, y: 0 },
  { key: 'KeyS', arrow: 'ArrowDown', x: 0, y: 1 },
  { key: 'KeyD', arrow: 'ArrowRight', x: 1, y: 0 },
] as const;

const HOLD_MS = 200;
const MIN_MOVEMENT = 5;

async function load(page: Page, url = '/') {
  const time = new Date();
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 1000));
  expect((await page.goto(url))?.ok()).toBe(true);
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await expect(page.locator('#game-canvas')).toHaveAttribute('style', /width: \d+px/);
  await page.clock.runFor(50);
}

async function startWithEnter(page: Page) {
  // The cold-load movement tests call this without a click, seed fill or
  // focus call; the helper itself starts with only the Enter key.
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('title-screen')).toBeHidden();
  await page.clock.runFor(250);
}

async function room(page: Page) {
  const state = await page.evaluate(() => window.__ml!.getArenaState());
  if (state?.kind !== 'room') throw new Error('Expected an active room');
  return state;
}

async function position(page: Page): Promise<Point> {
  const { player: { x, y } } = await room(page);
  return { x, y };
}

async function hold(page: Page, keys: readonly string[]) {
  for (const key of keys) await page.keyboard.down(key);
  try {
    await page.clock.runFor(HOLD_MS);
  } finally {
    for (const key of keys) await page.keyboard.up(key);
  }
}

function displacement(before: Point, after: Point): Point {
  return { x: after.x - before.x, y: after.y - before.y };
}

function expectDirection(delta: Point, direction: Point, key: string) {
  const forward = delta.x * direction.x + delta.y * direction.y;
  const sideways = delta.x * direction.y - delta.y * direction.x;
  expect(forward, key + ' moves in the requested direction').toBeGreaterThan(MIN_MOVEMENT);
  expect(Math.abs(sideways), key + ' does not move off-axis').toBeLessThanOrEqual(1);
}

async function observeKeydowns(page: Page) {
  await page.evaluate(() => {
    const keydowns: Keydown[] = [];
    // Installed after the game listener: observe the actual final cancellation.
    window.addEventListener('keydown', event => {
      keydowns.push({ code: event.code, prevented: event.defaultPrevented });
    });
    (window as Window & { c1Keydowns?: Keydown[] }).c1Keydowns = keydowns;
  });
}

function takeKeydowns(page: Page): Promise<Keydown[]> {
  return page.evaluate(() => (window as Window & { c1Keydowns: Keydown[] }).c1Keydowns.splice(0));
}

// Read pixels of an intact player square (not exit text, lantern marker,
// or light-mask centroid); no hooking or patching game/render functions.
async function renderedPosition(page: Page): Promise<Point> {
  for (let attempt = 0; attempt < 12; attempt++) {
    const point = await page.locator('#game-canvas').evaluate(element => {
      const canvas = element as HTMLCanvasElement;
      const { width, height } = canvas;
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height);
      const matches = (x: number, y: number) => {
        const i = (y * width + x) * 4;
        return data[i] === 230 && data[i + 1] === 221 && data[i + 2] === 203 && data[i + 3] === 255;
      };
      for (let y = 0; y <= height - 8; y++) {
        for (let x = 0; x <= width - 8; x++) {
          if (!matches(x, y)) continue;
          let square = true;
          for (let dy = 0; dy < 8 && square; dy++) {
            for (let dx = 0; dx < 8; dx++) {
              if (!matches(x + dx, y + dy)) { square = false; break; }
            }
          }
          if (square) return { x: x + 4, y: y + 4 };
        }
      }
      return null;
    });
    if (point) return point;
    // The player intermittently dims during existing grace flicker. Advance
    // normal frames with all movement keys released until a bright frame.
    await page.clock.runFor(17);
  }
  throw new Error('Could not locate the rendered player square');
}

for (const direction of directions) {
  test(`cold load: ${direction.key} moves like ${direction.arrow} and prevents default only in play`, async ({ page }) => {
    await load(page);
    await startWithEnter(page);
    await observeKeydowns(page);

    const before = await position(page);
    await hold(page, [direction.arrow]);
    const afterArrow = await position(page);
    const arrowDelta = displacement(before, afterArrow);
    expectDirection(arrowDelta, direction, direction.arrow);

    await hold(page, [direction.key]);
    const afterWasd = await position(page);
    const wasdDelta = displacement(afterArrow, afterWasd);
    expect.soft(await takeKeydowns(page)).toEqual([
      { code: direction.arrow, prevented: true },
      { code: direction.key, prevented: true },
    ]);
    expectDirection(wasdDelta, direction, direction.key);
    // At most two fixed steps of tolerance for the measured hold; the unit
    // tests check equal normalised velocity exactly.
    expect(Math.hypot(wasdDelta.x - arrowDelta.x, wasdDelta.y - arrowDelta.y)).toBeLessThanOrEqual(2.5);
    await page.clock.runFor(HOLD_MS);
    expect(await position(page)).toEqual(afterWasd);
  });
}

test('mixed movement works through real keyboard events and opposite keys cancel', async ({ page }) => {
  await load(page);
  await startWithEnter(page);
  const start = await position(page);
  await hold(page, ['KeyW', 'ArrowRight']);
  const diagonal = displacement(start, await position(page));
  expect.soft(diagonal.x).toBeGreaterThan(MIN_MOVEMENT);
  expect.soft(diagonal.y).toBeLessThan(-MIN_MOVEMENT);
  expect.soft(diagonal.x).toBeCloseTo(-diagonal.y, 6);

  for (const keys of [['KeyA', 'KeyD'], ['ArrowLeft', 'KeyD'], ['KeyW', 'ArrowDown']]) {
    const before = await position(page);
    await hold(page, keys);
    expect.soft(await position(page), keys.join(' + ') + ' cancels').toEqual(before);
  }
});

test('movement uses physical code, not the character produced by the layout', async ({ page }) => {
  await load(page);
  await startWithEnter(page);
  // Playwright's normal keyboard uses a US layout; deliberately send the
  // AZERTY-like key/code mismatch through the same bubbling DOM event path.
  const emit = (type: string, code: string, key: string) => page.evaluate(({ type, code, key }) =>
    document.activeElement!.dispatchEvent(new KeyboardEvent(type, {
      code, key, bubbles: true, cancelable: true,
    })), { type, code, key });

  const before = await position(page);
  const allowed = await emit('keydown', 'KeyW', 'z');
  try {
    await page.clock.runFor(HOLD_MS);
  } finally {
    await emit('keyup', 'KeyW', 'z');
  }
  const after = await position(page);
  expectDirection(displacement(before, after), { x: 0, y: -1 }, 'physical KeyW (z)');
  expect(allowed).toBe(false);

  await emit('keydown', 'KeyZ', 'w');
  try {
    await page.clock.runFor(HOLD_MS);
  } finally {
    await emit('keyup', 'KeyZ', 'w');
  }
  expect(await position(page)).toEqual(after);
});

test('WASD on the title and on its focused buttons neither starts nor moves a run', async ({ page }) => {
  await load(page);
  await observeKeydowns(page);
  const before = await renderedPosition(page);
  const seed = await page.getByTestId('seed-input').inputValue();

  for (const button of [null, page.getByTestId('random-seed'), page.getByTestId('start-run')]) {
    if (button) await button.focus();
    for (const { key } of directions) {
      await hold(page, [key]);
      expect(await renderedPosition(page), key + ' leaves the title player in place').toEqual(before);
    }
    await expect(page.getByTestId('title-screen')).toBeVisible();
    expect(await page.evaluate(() => window.__ml!.getRun())).toBeNull();
    await expect(page.getByTestId('seed-input')).toHaveValue(seed);
    expect(await takeKeydowns(page)).toEqual(directions.map(({ key }) => ({ code: key, prevented: false })));
  }
});

test('typing wasd into the focused title seed field edits the seed without movement or starting', async ({ page }) => {
  await load(page);
  const before = await renderedPosition(page);
  const seed = page.getByTestId('seed-input');
  await seed.fill('');
  await expect(seed).toBeFocused();
  await observeKeydowns(page);
  for (const { key } of directions) {
    await hold(page, [key]);
    expect(await renderedPosition(page), key + ' only edits the seed').toEqual(before);
  }

  await expect(seed).toHaveValue('wasd');
  await expect(page.getByTestId('title-screen')).toBeVisible();
  expect(await page.evaluate(() => window.__ml!.getRun())).toBeNull();
  expect(await page.evaluate(() => window.__ml!.getArenaState())).toBeNull();
  expect(await renderedPosition(page)).toEqual(before);
  expect(await takeKeydowns(page)).toEqual(directions.map(({ key }) => ({ code: key, prevented: false })));

  // No held movement leaks into a run once typing has finished.
  await seed.blur();
  await startWithEnter(page);
  const entered = await position(page);
  await page.clock.runFor(HOLD_MS);
  expect(await position(page)).toEqual(entered);
});

test('WASD does not restart or cancel default on the summary; Enter still restarts', async ({ page }) => {
  await load(page);
  await startWithEnter(page);
  const originalSeed = await page.evaluate(() => window.__ml!.getRun()!.seed);
  // Existing E flare cost extinguishes a run in at most 13 presses.
  for (let i = 0; i < 13; i++) await page.keyboard.press('KeyE');
  await page.clock.runFor(350);
  const summary = page.getByTestId('summary-screen');
  await expect(summary).toBeVisible();
  await observeKeydowns(page);
  for (const { key } of directions) await hold(page, [key]);
  await expect(summary).toBeVisible();
  expect(await page.evaluate(() => window.__ml!.getRun()!.seed)).toBe(originalSeed);
  expect(await takeKeydowns(page)).toEqual(directions.map(({ key }) => ({ code: key, prevented: false })));

  await page.keyboard.press('Enter');
  await expect(summary).toBeHidden();
  await expect(page.getByTestId('title-screen')).toBeHidden();
  expect(await page.evaluate(() => window.__ml!.getRun()!.seed)).not.toBe(originalSeed);
});

for (const activationKey of ['Enter', 'Space']) {
  test(`WASD does not activate a focused room exit; ${activationKey} still does`, async ({ page }) => {
    await load(page);
    await startWithEnter(page);
    const initial = await room(page);
    const button = page.getByRole('button', { name: 'Exit 1', exact: true });
    await button.focus();
    await expect(button).toBeFocused();
    for (const { key } of directions) {
      await hold(page, [key]);
      expect((await room(page)).roomId).toBe(initial.roomId);
    }
    await button.focus();
    await page.keyboard.press(activationKey);
    await page.clock.runFor(250);
    expect((await room(page)).roomId).toBe(initial.exits[0].destinationRoomId);
  });
}

test('plain production bundle: no __ml, cold Enter start and visible WASD movement', async ({ page }) => {
  const outDir = await mkdtemp(join(tmpdir(), 'ml-c1-wasd-'));
  const env = { ...process.env };
  delete env.VITE_TEST_HOOKS;
  let server: PreviewServer | undefined;
  try {
    await run('npm', ['run', 'build', '--', '--outDir', outDir], { env });
    server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    const url = server.resolvedUrls?.local[0];
    if (!url) throw new Error('Vite preview did not report a local URL');
    await load(page, url);
    expect(await page.evaluate(() => '__ml' in window)).toBe(false);
    await startWithEnter(page);

    for (const direction of directions) {
      const before = await renderedPosition(page);
      await hold(page, [direction.key]);
      const after = await renderedPosition(page);
      const delta = displacement(before, after);
      // Soft assertions exercise all four physical keys even on the red build.
      expect.soft(delta.x * direction.x + delta.y * direction.y, direction.key).toBeGreaterThan(MIN_MOVEMENT);
      expect.soft(Math.abs(delta.x * direction.y - delta.y * direction.x), direction.key + ' sideways').toBeLessThanOrEqual(1);
    }
    // Positive control for the pixel probe in the same production bundle.
    const beforeArrow = await renderedPosition(page);
    await hold(page, ['ArrowRight']);
    expectDirection(displacement(beforeArrow, await renderedPosition(page)), { x: 1, y: 0 }, 'ArrowRight');
    expect(await page.evaluate(() => '__ml' in window)).toBe(false);
  } finally {
    await server?.close();
    await rm(outDir, { recursive: true, force: true });
  }
});
