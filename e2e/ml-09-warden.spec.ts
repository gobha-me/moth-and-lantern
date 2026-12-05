/**
 * ML-09 browser contract. In the existing VITE_TEST_HOOKS=1 build,
 * window.__ml also exposes:
 *
 * leaveShrine(roomId: string, fixture?: { meleeOil: number; health: number }): boolean
 *
 * With a seeded run already active, the hook visits the specified generated
 * shrine and invokes the gameplay exit transition. It returns true if that
 * exit starts a Warden encounter. When supplied, the fixture sets only the
 * new Warden's health and positions the player facing it within melee reach
 * with the supplied oil. Space still goes through the game's normal swing
 * handler, and the normal run flow consumes the resulting boss outcome.
 *
 * The successful run displays a screen under #ui-layer with
 * data-run-outcome="won". That marker belongs on the visible screen itself,
 * including when the implementation reuses ML-12's summary-screen element.
 */

import { expect, test, type Page } from '@playwright/test';
import { generateRun } from '../src/run';

interface MeleeFixture {
  meleeOil: number;
  health: number;
}

interface WardenTestHook {
  getOil(): number;
  leaveShrine(roomId: string, fixture?: MeleeFixture): boolean;
}

function leaveShrine(page: Page, roomId: string, fixture?: MeleeFixture): Promise<boolean> {
  return page.evaluate(({ roomId, fixture }) => {
    const hook = (window as Window & { __ml?: WardenTestHook }).__ml;
    if (typeof hook?.leaveShrine !== 'function') {
      throw new Error('Expected window.__ml.leaveShrine to invoke the gameplay exit transition');
    }
    return hook.leaveShrine(roomId, fixture);
  }, { roomId, fixture });
}

test('the floor-three shrine exit leads to the Warden and a finishing swing displays victory', async ({ page }) => {
  const seed = 'ml09-moonflower';
  const [firstFloor, secondFloor, finalFloor] = generateRun(seed).floors;
  const now = new Date();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 1_000));
  await page.goto('/');

  const ui = page.locator('#ui-layer');
  const title = ui.getByTestId('title-screen');
  const victory = ui.locator('[data-run-outcome="won"]');
  const death = ui.locator('[data-testid="summary-screen"]:not([data-run-outcome="won"])');
  await title.getByTestId('seed-input').fill(seed);
  await title.getByTestId('start-run').click();
  await expect(title).toBeHidden();
  await expect(victory).toBeHidden();

  expect(await leaveShrine(page, firstFloor.endRoomId)).toBe(false);
  expect(await leaveShrine(page, secondFloor.endRoomId)).toBe(false);
  // A one-hit fixture at the existing light floor isolates the browser handoff.
  expect(await leaveShrine(page, finalFloor.endRoomId, { meleeOil: 25, health: 1 })).toBe(true);
  await expect(victory).toBeHidden();

  await page.keyboard.press('Space');
  await page.clock.resume();

  await expect(victory).toBeVisible();
  await expect(death).toBeHidden();
  const oil = await page.evaluate(() => (window as Window & { __ml?: WardenTestHook }).__ml?.getOil());
  expect(oil).toBeGreaterThan(0);
});
