/**
 * ML-10 browser contract (real game, no fixture or mutating new hook).
 * - In #ui-layer, data-testid="shrine-brighten" identifies the actionable
 *   brighten control; data-testid="shrine-relic" identifies each of the two
 *   actionable offer controls, with data-relic-id equal to the opaque seeded
 *   live filtered shrine offer ID it represents (#51). These are clickable, accessible
 *   controls. The IDs are automation hooks, not prescribed display copy.
 *   At any live arrival oil, all three options are visible and enabled.
 * - A real choice updates live oil/inventory, then makes further choices
 *   at that shrine unavailable. Per #53, Leave shrine is locked until a
 *   choice, then enabled; the choice does not itself leave the shrine.
 *   See e2e/shrine-rework.spec.ts for the new UI and keyboard contract.
 * - Preserve window.__ml.getOil(), getRun(), getArenaState() and add
 *   getRelics(): readonly string[] (detached snapshot of runState.relics
 *   during active play). Only register under the existing DEV /
 *   VITE_TEST_HOOKS=1 gate. A plain production build still has no __ml.
 * - Use the generated room graph and the real existing Exit N controls
 *   (#44 / ML-09), never the leaveShrine fixture to bypass a choice. Check
 *   actual room arrival via getArenaState and use KeyE for oil expenditure.
 *   Virtual clock stays paused except for fixed-frame advancement (1/60 s).
 */

import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { finishRoomFade } from './room-transition';
import { expect, test, type Page } from '@playwright/test';
import { preview, type PreviewServer } from 'vite';
import { MAX_OIL } from '../src/player';
import { createShrine, type ShrineState } from '../src/shrine';
import { generateRun, type Floor, type Room, type Run } from '../src/run';

const open: (room: Room, oil: number, held?: readonly string[]) => ShrineState = createShrine;

type ArenaSnapshot = { kind: 'room'; floorIndex: number; roomId: string } | { kind: 'warden' } | null;
type Hook = {
  getRun(): Run | null;
  getOil(): number;
  getArenaState(): ArenaSnapshot;
  getRelics(): readonly string[];
};
const FRAME_MS = 1000 / 60;
const SEED = 'ml10-bloom';
const run = promisify(execFile);

function readRun(page: Page): Promise<Run | null> {
  return page.evaluate(() => (window as Window & { __ml?: Hook }).__ml!.getRun());
}

function arena(page: Page): Promise<ArenaSnapshot> {
  return page.evaluate(() => (window as Window & { __ml?: Hook }).__ml!.getArenaState());
}

function oil(page: Page): Promise<number> {
  return page.evaluate(() => (window as Window & { __ml?: Hook }).__ml!.getOil());
}

function relics(page: Page): Promise<readonly string[]> {
  return page.evaluate(() => {
    const hook = (window as Window & { __ml?: Hook }).__ml;
    if (typeof hook?.getRelics !== 'function') {
      throw new Error('Expected test-only getRelics() to report the live run inventory');
    }
    return hook.getRelics();
  });
}

async function startRun(page: Page, seed: string): Promise<void> {
  const title = page.getByTestId('title-screen');
  await expect(title).toBeVisible();
  await title.getByTestId('seed-input').fill(seed);
  await title.getByTestId('start-run').click();
  await expect(title).toBeHidden();
  await finishRoomFade(page);
}

async function boot(page: Page): Promise<Run> {
  const time = new Date();
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 1000));
  await page.goto('/');
  await startRun(page, SEED);
  const world = await readRun(page);
  expect(world).toEqual(generateRun(SEED));
  expect(await oil(page)).toBe(MAX_OIL);
  return world!;
}

function routeToShrine(floor: Floor): Room[] {
  const byId = new Map(floor.rooms.map((room) => [room.id, room]));
  // Find a route within the floor, preferring non-hazard exits; no fixed room
  // IDs, exit ordering, enemy positions or specific offer IDs are assumed.
  const queue: Room[][] = [[byId.get(floor.startRoomId)!]];
  while (queue.length) {
    const path = queue.shift()!;
    const last = path.at(-1)!;
    if (last.id === floor.endRoomId) return path;
    for (const id of last.exits) {
      const next = byId.get(id);
      if (next && next.type !== 'hazard' && !path.includes(next)) queue.push([...path, next]);
    }
  }
  throw new Error('No non-hazard path to the seeded terminal shrine');
}

// Click real room exits while paused, so unrelated enemy attacks do not
// determine the arrival oil. The route is checked against live arena state.
async function reachShrine(page: Page, world: Run, floorIndex: number, testHooks = true): Promise<Room> {
  const path = routeToShrine(world.floors[floorIndex]);
  const exits = page.locator('#room-exits');
  for (const [index, room] of path.entries()) {
    if (testHooks) expect(await arena(page)).toMatchObject({ kind: 'room', floorIndex, roomId: room.id });
    await expect(exits).toContainText(`Floor ${floorIndex + 1} · ${room.type}`);
    if (index + 1 < path.length) {
      const exitIndex = room.exits.indexOf(path[index + 1].id);
      expect(exitIndex).toBeGreaterThanOrEqual(0);
      await exits.getByRole('button', { name: `Exit ${exitIndex + 1}`, exact: true }).click();
      await finishRoomFade(page);
      if (!testHooks) await page.clock.runFor(Math.ceil(14 * FRAME_MS));
    }
  }
  const shrine = path.at(-1)!;
  expect(shrine.type).toBe('shrine');
  return shrine;
}

function brightenControl(page: Page) {
  return page.locator('#ui-layer').getByTestId('shrine-brighten');
}

function offerControls(page: Page) {
  return page.locator('#ui-layer').getByTestId('shrine-relic');
}

async function visibleOffers(page: Page, shrine: Room): Promise<string[]> {
  const brighten = brightenControl(page);
  await expect(brighten).toBeVisible();
  await expect(brighten).toBeEnabled();
  await expect(brighten).toHaveAccessibleName(/\S/);

  const offers = offerControls(page);
  await expect(offers).toHaveCount(2);
  const ids: string[] = [];
  for (const control of await offers.all()) {
    await expect(control).toBeVisible();
    await expect(control).toBeEnabled();
    await expect(control).toHaveAccessibleName(/\S/);
    const id = await control.getAttribute('data-relic-id');
    expect(id).not.toBeNull();
    ids.push(id!);
  }
  expect(new Set(ids).size).toBe(2);
  const held = await relics(page);
  const expected = held.length === 0 ? shrine.shrineOffers : open(shrine, await oil(page), held).offers;
  expect([...ids].sort()).toEqual([...expected].sort());
  for (const id of ids) expect(held).not.toContain(id);
  return ids;
}

async function spendBeforeShrine(page: Page, flares = 4): Promise<void> {
  // Existing ML-08 key and cost; no fixture mutates arrival oil. Do this in
  // the first room so the test does not choose how keys behave inside shrines.
  for (let i = 0; i < flares; i++) await page.keyboard.press('KeyE');
  expect(await oil(page)).toBe(MAX_OIL - flares * 8);
}

async function assertExclusive(page: Page, expectedOil: number, expectedRelics: string[]): Promise<void> {
  expect(await oil(page)).toBe(expectedOil);
  expect(await relics(page)).toEqual(expectedRelics);
  // A disabled/hidden control is sufficient. If still actionable, exercise
  // it and check refusal against the real player and inventory rather than
  // demanding any particular disabled-state presentation.
  for (const controls of [brightenControl(page), offerControls(page)]) {
    for (const control of await controls.all()) {
      if (await control.isVisible() && await control.isEnabled()) await control.click();
      expect(await oil(page)).toBe(expectedOil);
      expect(await relics(page)).toEqual(expectedRelics);
    }
  }
  expect(await oil(page)).toBe(expectedOil);
  expect(await relics(page)).toEqual(expectedRelics);
}

async function leaveResolvedShrine(page: Page, world: Run, floorIndex: number): Promise<void> {
  const state = await arena(page);
  expect(state).toMatchObject({ kind: 'room', floorIndex, roomId: world.floors[floorIndex].endRoomId });
  const leave = page.locator('#room-exits').getByRole('button', { name: 'Leave shrine' });
  await expect(leave).toBeEnabled();
  await leave.click();
  await finishRoomFade(page);
  if (floorIndex + 1 < world.floors.length) {
    expect(await arena(page)).toMatchObject({
      kind: 'room', floorIndex: floorIndex + 1, roomId: world.floors[floorIndex + 1].startRoomId,
    });
  } else {
    expect(await arena(page)).toEqual({ kind: 'warden' });
  }
}

test('brightening at the first shrine refills live oil but awards no relic, and locks the choice', async ({ page }) => {
  const world = await boot(page);
  await spendBeforeShrine(page, 10); // 20 oil: below the retired eligibility gate.
  const shrine = await reachShrine(page, world, 0);
  await visibleOffers(page, shrine);
  const arrivalOil = await oil(page);
  expect(arrivalOil).toBe(20);
  expect(arrivalOil).toBeLessThan(MAX_OIL);
  expect(await relics(page)).toEqual([]);

  await brightenControl(page).click();
  await page.clock.runFor(Math.ceil(FRAME_MS * 2));
  await assertExclusive(page, MAX_OIL, []);
  await leaveResolvedShrine(page, world, 0);
  expect(await oil(page)).toBe(MAX_OIL);
  expect(await relics(page)).toEqual([]);
  await expect(page.getByTestId('summary-screen')).toBeHidden();
});

test('taking a relic preserves arrival oil, banks only the chosen ID, and survives the shrine exit', async ({ page }) => {
  const world = await boot(page);
  await spendBeforeShrine(page);
  const shrine = await reachShrine(page, world, 0);
  const ids = await visibleOffers(page, shrine);
  const arrivalOil = await oil(page);
  expect(arrivalOil).toBe(68);
  expect(arrivalOil).toBeLessThan(MAX_OIL);
  expect(await relics(page)).toEqual([]);

  await offerControls(page).nth(1).click();
  await page.clock.runFor(Math.ceil(FRAME_MS * 2));
  await assertExclusive(page, arrivalOil, [ids[1]]);
  await leaveResolvedShrine(page, world, 0);
  expect(await oil(page)).toBe(arrivalOil);
  expect(await relics(page)).toEqual([ids[1]]);
  await expect(page.getByTestId('summary-screen')).toBeHidden();
});

test('the same seed shows the same first-floor offers on two independent runs', async ({ page }) => {
  const first = await boot(page);
  await spendBeforeShrine(page, 2);
  const firstIds = await visibleOffers(page, await reachShrine(page, first, 0));
  await offerControls(page).first().click();
  expect(await relics(page)).toEqual([firstIds[0]]);

  // Reload into the title and start the exact same seed through the normal
  // seed form, with different arrival oil and a previously selected offer.
  await page.reload();
  await startRun(page, SEED);
  const replay = await readRun(page);
  expect(replay).toEqual(first);
  await spendBeforeShrine(page);
  const replayIds = await visibleOffers(page, await reachShrine(page, replay!, 0));
  expect([...replayIds].sort()).toEqual([...firstIds].sort());
  expect(await relics(page)).toEqual([]);
});

test('choosing a relic at each of the three terminal shrines banks at most three relics', async ({ page }) => {
  const world = await boot(page);
  await spendBeforeShrine(page);
  const held: string[] = [];
  for (let floorIndex = 0; floorIndex < world.floors.length; floorIndex++) {
    const shrine = await reachShrine(page, world, floorIndex);
    const ids = await visibleOffers(page, shrine);
    const arrivalOil = await oil(page);
    // #51: every live offer must be unheld, even if the generated
    // empty-inventory preview contains an already acquired relic.
    for (const id of ids) expect(held).not.toContain(id);
    const preferred = shrine.shrineOffers.find(id => !held.includes(id) && ids.includes(id));
    const index = preferred === undefined ? 0 : ids.indexOf(preferred);
    await offerControls(page).nth(index).click();
    held.push(ids[index]);
    await assertExclusive(page, arrivalOil, held);
    await leaveResolvedShrine(page, world, floorIndex);
    expect(await relics(page)).toEqual(held);
    expect(await oil(page)).toBe(arrivalOil);
    expect(held).toHaveLength(floorIndex + 1);
  }
  expect(await relics(page)).toHaveLength(3);
});

test('plain production bundle never registers window.__ml, including in the shrine', async ({ page }) => {
  const outDir = await mkdtemp(join(tmpdir(), 'ml10-production-'));
  const env = { ...process.env };
  delete env.VITE_TEST_HOOKS;
  let server: PreviewServer | undefined;
  try {
    await run('npm', ['run', 'build', '--', '--outDir', outDir], { env });
    server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    const url = server.resolvedUrls?.local[0];
    if (!url) throw new Error('No production preview URL');
    const time = new Date();
    await page.clock.install({ time });
    await page.clock.pauseAt(new Date(time.getTime() + 1000));
    expect((await page.goto(url))?.ok()).toBe(true);
    await expect(page.locator('#game-canvas')).toHaveAttribute('style', /width: \d+px/);
    expect(await page.evaluate(() => '__ml' in window)).toBe(false);
    await startRun(page, SEED);
    expect(await page.evaluate(() => '__ml' in window)).toBe(false);
    await expect(page.getByRole('button', { name: /^Exit \d+$/ })).toHaveCount(0);
    // #47: use the UI-only debug flag to keep the production hook-gate
    // assertion at the shrine without relying on player-facing Exit buttons.
    await page.goto(url + '?debug=1');
    await startRun(page, SEED);
    await expect(page.getByRole('button', { name: 'Exit 1', exact: true })).toBeVisible();
    await page.clock.runFor(Math.ceil(14 * FRAME_MS));
    await reachShrine(page, generateRun(SEED), 0, false);
    expect(await page.evaluate(() => '__ml' in window)).toBe(false);
    await brightenControl(page).click(); // full-oil Move on
    expect(await page.evaluate(() => '__ml' in window)).toBe(false);
    await expect(page.getByRole('button', { name: 'Leave shrine' })).toBeVisible();
    await page.getByRole('button', { name: 'Leave shrine' }).click();
    await page.clock.runFor(Math.ceil(14 * FRAME_MS));
    expect(await page.evaluate(() => '__ml' in window)).toBe(false);
  } finally {
    await server?.close();
    await rm(outDir, { recursive: true, force: true });
  }
});
