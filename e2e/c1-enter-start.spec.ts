/**
 * #62 amendment / #70 (C6): title Enter is a random start, not a flare.
 * Uses the existing VITE_TEST_HOOKS=1 read seams getRun, getOil,
 * getArenaState, getRelicState and getLightRadius. Every start currently
 * records the seed via localStorage: observe those writes (without changing
 * their result) to catch two starts even for the same seed.
 *
 * Ambiguities: "no prior click or focus call" is tested on the untouched
 * cold document; explicit canvas/button focus is tested separately.
 * Movement/E non-starts are tested on the cold title. C3 focuses the primary
 * on load, so Space non-start is tested outside form controls: #70 preserves
 * native Space activation of a focused button. Repeat and modifier guards
 * are tested on the cold title. No Shift+Enter or random-seed encoding policy
 * is added. "Press E" means the E key, not the prefix of
 * "Press Enter". Flare has no standalone active flag in the existing hooks:
 * check oil, enemy stagger, decoys and the normal full-oil light radius.
 */
import { expect, test, type Page } from '@playwright/test';
import { lightRadiusForOil } from '../src/lighting';

const HISTORY_KEY = 'moth-and-lantern.run-history.v1';
const STARTING_OIL = 100;

async function load(page: Page) {
  // Freeze simulation time so unrelated combat cannot change the oil or
  // enemy state underneath assertions about the keydown itself.
  const time = new Date();
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 1000));
  expect((await page.goto('/'))?.ok()).toBe(true);
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await expect(page.getByTestId('random-seed')).toBeEnabled();
  await expect(page.getByTestId('seed-input')).toHaveValue(/\S/);
  await page.clock.runFor(50);
  expect(await page.evaluate(() => window.__ml!.getRun())).toBeNull();
  expect(await oil(page)).toBe(STARTING_OIL);

  await page.evaluate(key => {
    const writes: string[] = [];
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      original.call(this, name, value);
      if (this === localStorage && name === key) {
        writes.push(JSON.parse(value).lastSeed);
      }
    };
    (window as Window & { c1StartWrites?: string[] }).c1StartWrites = writes;
  }, HISTORY_KEY);
}

function startWrites(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as Window & { c1StartWrites: string[] }).c1StartWrites);
}

function oil(page: Page) {
  return page.evaluate(() => window.__ml!.getOil());
}

function currentSeed(page: Page) {
  return page.evaluate(() => window.__ml!.getRun()?.seed ?? null);
}

async function room(page: Page) {
  const state = await page.evaluate(() => window.__ml!.getArenaState());
  if (state?.kind !== 'room') throw new Error('Expected an active room');
  return state;
}

async function expectNoStart(page: Page) {
  await expect(page.getByTestId('title-screen')).toBeVisible();
  expect(await currentSeed(page)).toBeNull();
  expect(await page.evaluate(() => window.__ml!.getArenaState())).toBeNull();
  expect(await oil(page)).toBe(STARTING_OIL);
  expect(await startWrites(page)).toEqual([]);
}

async function expectStartedOnce(page: Page) {
  await expect(page.getByTestId('title-screen')).toBeHidden();
  await expect(page.getByTestId('summary-screen')).toBeHidden();
  const seed = await currentSeed(page);
  expect(seed).toMatch(/\S/);
  expect(await startWrites(page)).toEqual([seed]);
  expect(await oil(page)).toBe(STARTING_OIL);
  const initial = await room(page);
  expect(initial.floorIndex).toBe(0);
  expect(initial.enemies.every(enemy => enemy.staggerRemaining === 0)).toBe(true);
  expect(await page.evaluate(() => window.__ml!.getRelicState().mothDecoys)).toEqual([]);

  // Render and simulate a few frames to catch any deferred action.
  await page.clock.runFor(50);
  expect(await startWrites(page)).toEqual([seed]);
  expect(await currentSeed(page)).toBe(seed);
  expect(await oil(page)).toBe(STARTING_OIL);
  expect((await room(page)).enemies.every(enemy => enemy.staggerRemaining === 0)).toBe(true);
  expect(await page.evaluate(() => window.__ml!.getRelicState().mothDecoys)).toEqual([]);
  expect(await page.evaluate(() => window.__ml!.getLightRadius())).toBeCloseTo(lightRadiusForOil(STARTING_OIL));
  return seed;
}

test('cold load: Enter alone starts exactly one fresh random run with no flare', async ({ page }) => {
  await load(page);
  const displayedSeed = await page.getByTestId('seed-input').inputValue();
  // Observing focus does not move it; no click, fill or focus call on this path.
  await expect(page.getByTestId('random-seed')).toBeFocused();

  await page.keyboard.press('Enter');
  expect(await expectStartedOnce(page)).not.toBe(displayedSeed);
});

test('Enter with canvas focus starts a fresh random run, not the edited seed', async ({ page }) => {
  await load(page);
  const seed = page.getByTestId('seed-input');
  const originalSeed = await seed.inputValue();
  await seed.fill('c1-enter-edited-seed');
  await page.locator('#game-canvas').focus();
  await page.keyboard.press('Enter');
  const started = await expectStartedOnce(page);
  expect(started).not.toBe('c1-enter-edited-seed');
  expect(started).not.toBe(originalSeed);
});

test('Enter on the focused Light the lantern button starts exactly one random run', async ({ page }) => {
  await load(page);
  const displayedSeed = await page.getByTestId('seed-input').inputValue();
  const random = page.getByTestId('random-seed');
  await random.focus();
  await expect(random).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await expectStartedOnce(page)).not.toBe(displayedSeed);
});

for (const target of ['seed-input', 'start-run']) {
  test(`Enter on the focused ${target} starts the entered seed exactly once`, async ({ page }) => {
    await load(page);
    const seed = 'c1-enter-explicit-seed';
    await page.getByTestId('seed-input').fill(seed);
    const control = page.getByTestId(target);
    await control.focus();
    await expect(control).toBeFocused();
    await page.keyboard.press('Enter');
    expect(await expectStartedOnce(page)).toBe(seed);
  });
}

test('E on the untouched title neither starts a run nor spends oil', async ({ page }) => {
  await load(page);
  await page.keyboard.press('KeyE');
  await page.clock.runFor(50);
  await expectNoStart(page);
});

test('WASD and arrows on the untouched title, and Space outside form controls, never start a run', async ({ page }) => {
  await load(page);
  for (const key of ['KeyW', 'KeyA', 'KeyS', 'KeyD',
    'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'Space']) {
    await test.step(key, async () => {
      if (key === 'Space') await page.locator('#game-canvas').focus();
      await page.keyboard.press(key);
      await page.clock.runFor(50);
      await expectNoStart(page);
    });
  }
});

test('repeat and Ctrl/Alt/Meta+Enter do not start a run on the title', async ({ page }) => {
  await load(page);
  // A repeat cannot be generated by a real initial Enter without starting;
  // deliver a repeat-only event through the same bubbling keydown handler.
  await page.evaluate(() => {
    const target = document.activeElement ?? document.body;
    target.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter', code: 'Enter', repeat: true, bubbles: true, cancelable: true,
    }));
    target.dispatchEvent(new KeyboardEvent('keyup', {
      key: 'Enter', code: 'Enter', bubbles: true, cancelable: true,
    }));
  });
  await expectNoStart(page);

  for (const key of ['Control+Enter', 'Alt+Enter', 'Meta+Enter']) {
    await test.step(key, async () => {
      await page.keyboard.press(key);
      await page.clock.runFor(50);
      await expectNoStart(page);
    });
  }
});

test('title shows an Enter start hint, not the obsolete E-start hint', async ({ page }) => {
  await load(page);
  const title = page.getByTestId('title-screen');
  await expect.soft(title.getByTestId('start-prompt')).toHaveText('Press Enter or A to light the lantern');
  await expect.soft(title).not.toContainText(/\bPress\s+E\b/i);
});

// Use the already-working seed form for independent regression tests, so
// a missing global title binding cannot mask a summary or gameplay failure.
async function startSeeded(page: Page) {
  await load(page);
  const seed = 'c1-enter-regression';
  await page.getByTestId('seed-input').fill(seed);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('title-screen')).toBeHidden();
  expect(await currentSeed(page)).toBe(seed);
  await page.clock.runFor(50);
  return seed;
}

test('Enter on the death summary still restarts with a fresh seed', async ({ page }) => {
  const seed = await startSeeded(page);
  for (let i = 0; i < 13; i++) await page.keyboard.press('KeyE');
  expect(await oil(page)).toBe(0);
  await page.clock.runFor(350);
  const summary = page.getByTestId('summary-screen');
  await expect(summary).toBeVisible();
  await expect(summary.getByTestId('summary-seed')).toHaveText(seed);
  // Death also records best-run history; count only writes after the summary.
  const beforeRestart = (await startWrites(page)).length;
  await page.keyboard.press('Enter');
  await expect(summary).toBeHidden();
  await expect(page.getByTestId('title-screen')).toBeHidden();
  const restarted = await currentSeed(page);
  expect(restarted).toMatch(/\S/);
  expect(restarted).not.toBe(seed);
  expect((await startWrites(page)).slice(beforeRestart)).toEqual([restarted]);
  expect(await oil(page)).toBe(STARTING_OIL);
});

test('in play Enter does nothing, while E still spends oil and staggers a nearby enemy', async ({ page }) => {
  const seed = await startSeeded(page);
  const player = (await room(page)).player;
  // The existing encounter fixture supplies an enemy within swing and flare
  // reach. This makes an accidental action binding observable.
  await page.evaluate(({ x, y }) => window.__ml!.arrangeRelicTestEncounter({
    enemies: [{ kind: 'stinger', x: x + 20, y, health: 100 }], pollen: [],
  }), player);
  const before = await room(page);

  await page.keyboard.press('Enter');
  expect(await room(page)).toEqual(before);
  await page.clock.runFor(50);
  const after = await room(page);
  expect(after.player).toEqual(before.player);
  expect(after.roomId).toBe(before.roomId);
  expect(after.enemies).toHaveLength(1);
  expect(after.enemies[0].health).toBe(before.enemies[0].health);
  expect(after.enemies[0].staggerRemaining).toBe(0);
  expect(await oil(page)).toBe(STARTING_OIL);
  expect(await currentSeed(page)).toBe(seed);
  expect(await startWrites(page)).toEqual([seed]);

  await page.keyboard.press('KeyE');
  const flared = await room(page);
  expect(await oil(page)).toBe(STARTING_OIL - 8);
  expect(flared.enemies[0].staggerRemaining).toBeGreaterThan(0);
  expect(Math.hypot(flared.enemies[0].x - player.x, flared.enemies[0].y - player.y))
    .toBeGreaterThan(Math.hypot(after.enemies[0].x - player.x, after.enemies[0].y - player.y));
});

test('in play Enter still natively activates a focused panel button without starting a run', async ({ page }) => {
  const seed = await startSeeded(page);
  const initial = await room(page);
  const exit = page.getByRole('button', { name: 'Exit 1', exact: true });
  await exit.focus();
  await expect(exit).toBeFocused();
  await page.keyboard.press('Enter');
  expect((await room(page)).roomId).toBe(initial.exits[0].destinationRoomId);
  expect(await currentSeed(page)).toBe(seed);
  expect(await startWrites(page)).toEqual([seed]);
  expect(await oil(page)).toBe(STARTING_OIL);
});
