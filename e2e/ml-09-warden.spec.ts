/**
 * ML-09 browser contract. In the existing VITE_TEST_HOOKS=1 build,
 * window.__ml also exposes:
 *
 * leaveShrine(roomId: string, fixture?: { meleeOil: number; health: number }): boolean
 *
 * With a seeded run already active, the hook visits the specified generated
 * shrine and invokes the gameplay exit transition only if a real choice has
 * already resolved that room. Per #53, an unresolved shrine must be rejected
 * (return false, without exiting or granting a choice). It returns true only
 * if that resolved shrine's exit starts a Warden encounter; resolved non-final
 * shrines advance the floor but still return false. When supplied, the fixture
 * sets only the new Warden's health and positions the player facing it within
 * melee reach with the supplied oil. Space still goes through the game's normal swing
 * handler, and the normal run flow consumes the resulting boss outcome.
 *
 * The successful run displays a screen under #ui-layer with
 * data-run-outcome="won". That marker belongs on the visible screen itself,
 * including when the implementation reuses ML-12's summary-screen element.
 */

import { finishRoomFade } from './room-transition';
import { expect, test, type Page } from '@playwright/test';
import { generateRun, type Floor, type Room } from '../src/run';

interface MeleeFixture {
  meleeOil: number;
  health: number;
}

interface WardenTestHook {
  getOil(): number;
  getArenaState(): { kind: 'room'; floorIndex: number; roomId: string } | { kind: 'warden' } | null;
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

function arena(page: Page) {
  return page.evaluate(() => (window as Window & { __ml?: WardenTestHook }).__ml!.getArenaState());
}

function routeToShrine(floor: Floor): Room[] {
  const queue = [[floor.rooms.find(room => room.id === floor.startRoomId)!]];
  while (queue.length) {
    const path = queue.shift()!;
    const room = path.at(-1)!;
    if (room.id === floor.endRoomId) return path;
    for (const id of room.exits) {
      const next = floor.rooms.find(candidate => candidate.id === id);
      if (next && next.type !== 'hazard' && !path.includes(next)) queue.push([...path, next]);
    }
  }
  throw new Error('No non-hazard route to terminal shrine');
}

async function reachShrine(page: Page, floor: Floor, floorIndex: number): Promise<void> {
  const route = routeToShrine(floor);
  for (const [index, room] of route.entries()) {
    expect(await arena(page)).toMatchObject({ kind: 'room', floorIndex, roomId: room.id });
    if (index + 1 < route.length) {
      const exitIndex = room.exits.indexOf(route[index + 1].id);
      await page.locator('#room-exits').getByRole('button', { name: `Exit ${exitIndex + 1}`, exact: true }).click();
      await finishRoomFade(page);
    }
  }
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
  await finishRoomFade(page);
  await expect(victory).toBeHidden();

  const choice = ui.getByTestId('shrine-brighten');
  const leave = page.locator('#room-exits').getByRole('button', { name: 'Leave shrine' });
  await reachShrine(page, firstFloor, 0);
  await choice.click();
  await expect(leave).toBeEnabled();
  expect(await leaveShrine(page, firstFloor.endRoomId)).toBe(false);
  await finishRoomFade(page);
  expect(await arena(page)).toMatchObject({ kind: 'room', floorIndex: 1, roomId: secondFloor.startRoomId });

  await reachShrine(page, secondFloor, 1);
  await choice.click();
  await expect(leave).toBeEnabled();
  expect(await leaveShrine(page, secondFloor.endRoomId)).toBe(false);
  await finishRoomFade(page);
  expect(await arena(page)).toMatchObject({ kind: 'room', floorIndex: 2, roomId: finalFloor.startRoomId });

  await reachShrine(page, finalFloor, 2);
  expect(await leaveShrine(page, finalFloor.endRoomId, { meleeOil: 25, health: 1 })).toBe(false);
  expect(await arena(page)).toMatchObject({ kind: 'room', floorIndex: 2, roomId: finalFloor.endRoomId });
  await choice.click();
  await expect(leave).toBeEnabled();
  // A one-hit fixture at the existing light floor isolates the browser handoff.
  expect(await leaveShrine(page, finalFloor.endRoomId, { meleeOil: 25, health: 1 })).toBe(true);
  await finishRoomFade(page);
  await expect(victory).toBeHidden();

  await page.keyboard.press('Space');
  await page.clock.resume();

  await expect(victory).toBeVisible();
  await expect(death).toBeHidden();
  const oil = await page.evaluate(() => (window as Window & { __ml?: WardenTestHook }).__ml?.getOil());
  expect(oil).toBeGreaterThan(0);
});
