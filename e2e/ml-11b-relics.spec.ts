/**
 * ML-11b browser contract — see tests/ml-11b/relics.test.ts for pure API.
 *
 * Use the actual seeded title/start, room exits, shrine offers, and keyboard
 * controls. Reuse ML-11a's existing getOil/getRelics/getRun/getArenaState
 * and arrangeRelicTestEncounter (only real enemies/pickups; it must not clear
 * burning lines, decoys, shield usage or recovery). No hook grants a relic,
 * triggers an attack, applies damage, advances a timer or computes an
 * expected result. Add only under DEV / VITE_TEST_HOOKS=1:
 *
 *   getRelicState(): RelicState
 *     Snapshot of the live simulation state as defined in the pure contract:
 *     storedOil, petalShieldUsed, swingRecoveryRemaining, emberTrails,
 *     mothDecoys. from/to are points on a live burning line, decoy x/y is
 *     the actual glowing attraction target; durations are seconds.
 *
 *   arrangeRelicTestEncounter(fixture: existing fields & { dewdrops?: Point[] }): void
 *     When provided, replace the live room's Dewdrops with real, uncollected
 *     pickups at the specified native-pixel coordinates. No oil changes or
 *     collection in the fixture; ordinary simulation ticks must collect them
 *     through applyOilEvent(player, 'dewdrop'). When omitted, keep existing
 *     behavior. Extend getArenaState() room snapshots with dewdrops: Point[]
 *     (actual remaining pickups, native pixels). No pickup radius or
 *     generated-room placement tuning is prescribed by this fixture.
 *
 *   arrangeReservoirTestOil(amount: number): void
 *     Setup only: in a live non-shrine room holding Dew Reservoir, transfer
 *     up to amount from active oil into storage via the real storage
 *     primitive. Respect capacity and conserve total oil, never grant oil,
 *     never change relics, encounter state or other relic effects. This
 *     fixture deliberately does NOT specify how the player normally banks
 *     oil (manual control, overflow, pickup allocation, etc.). If ordinary
 *     acquisition already filled storage the test does not use the fixture.
 *
 * Real shrine UI: data-testid="shrine-reservoir-pour" on a usable pour-back
 * control, available with stored oil and enough headroom at a later shrine.
 * Its placement, label, choice consumption and behavior at full oil are
 * not specified; the click invokes the genuine shrine transfer.
 * No hook may simulate a shrine choice. All expiry and action progression
 * use the paused Playwright clock in 1/60 s frame intervals. A plain
 * production build must not register window.__ml at any point.
 */

import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { finishRoomFade } from './room-transition';
import { expect, test, type Page } from '@playwright/test';
import { preview, type PreviewServer } from 'vite';
import { SWING_ARC } from '../src/combat';
import { STINGER_TUNING, type Enemy, type PollenMote } from '../src/enemies';
import { DASH_IFRAME_SECONDS } from '../src/player';
import type { RelicState } from '../src/relics';
import * as relicModifiers from '../src/relics';
import { generateRun, type EnemyKind, type Floor, type Room, type Run } from '../src/run';

const EMBER = 'ember-trail';
const DEW = 'dew-reservoir';
const CHAIN = 'long-chain';
const DUST = 'moth-dust';
const PETAL = 'petal-shield';
const CHORUS = 'pollen-chorus';
const FRAME_MS = 1000 / 60;
const DT = 1 / 60;
const run = promisify(execFile);

type Point = { x: number; y: number };
type RoomSnapshot = {
  kind: 'room'; floorIndex: number; roomId: string;
  player: Point & { facingX: number; facingY: number };
  enemies: Enemy[]; pollen: PollenMote[]; dewdrops: Point[];
};
type ArenaSnapshot = RoomSnapshot | { kind: 'warden' } | null;
type Fixture = {
  enemies: (Point & { kind: EnemyKind; health?: number })[];
  pollen: PollenMote[];
  dewdrops?: Point[];
};
type Hook = {
  getOil(): number;
  getRelics(): readonly string[];
  getRun(): Run | null;
  getArenaState(): ArenaSnapshot;
  arrangeRelicTestEncounter(fixture: Fixture): void;
  getRelicState(): RelicState;
  arrangeReservoirTestOil(amount: number): void;
};

function terminalShrine(floor: Floor): Room {
  const shrine = floor.rooms.find(room => room.id === floor.endRoomId);
  if (shrine?.type !== 'shrine') throw new Error('Missing generated terminal shrine');
  return shrine;
}

// Search the actual generator, not a hardcoded seed/offer order.
function seedWithOffers(...ids: string[]): string {
  for (let i = 0; i < 512; i++) {
    const seed = `ml11b-browser-${i}`;
    const world = generateRun(seed);
    if (ids.every((id, floorIndex) => terminalShrine(world.floors[floorIndex]).shrineOffers.includes(id))) return seed;
  }
  throw new Error(`No seeded shrine sequence found for ${ids.join(' then ')}`);
}

// Round cumulative wall-clock time, not each individual interval. The
// game still advances its own fixed 1/60 simulation tick; rounding cannot
// accumulate an extra frame across repeated one-frame observations.
const advancedFrames = new WeakMap<Page, number>();
async function advance(page: Page, frames = 2): Promise<void> {
  const previous = advancedFrames.get(page) ?? 0;
  const next = previous + frames;
  advancedFrames.set(page, next);
  await page.clock.runFor(Math.ceil(next * FRAME_MS) - Math.ceil(previous * FRAME_MS));
}

function oil(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __ml: Hook }).__ml.getOil());
}

function relics(page: Page): Promise<readonly string[]> {
  return page.evaluate(() => (window as unknown as { __ml: Hook }).__ml.getRelics());
}

function arena(page: Page): Promise<ArenaSnapshot> {
  return page.evaluate(() => (window as unknown as { __ml: Hook }).__ml.getArenaState());
}

async function roomState(page: Page): Promise<RoomSnapshot> {
  const state = await arena(page);
  if (state?.kind !== 'room') throw new Error('Expected active live room');
  return state;
}

function effects(page: Page): Promise<RelicState> {
  return page.evaluate(() => {
    const hook = (window as unknown as { __ml: Hook }).__ml;
    if (typeof hook.getRelicState !== 'function') throw new Error('Missing test-only getRelicState');
    return hook.getRelicState();
  });
}

async function arrange(page: Page, fixture: Fixture = { enemies: [], pollen: [] }): Promise<void> {
  await page.evaluate(fixture => (window as unknown as { __ml: Hook }).__ml.arrangeRelicTestEncounter(fixture), fixture);
}

async function pauseClock(page: Page): Promise<void> {
  const time = new Date();
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 1000));
}

async function startRun(page: Page, seed: string): Promise<void> {
  const title = page.getByTestId('title-screen');
  await expect(title).toBeVisible();
  await title.getByTestId('seed-input').fill(seed);
  await title.getByTestId('start-run').click();
  await expect(title).toBeHidden();
  await finishRoomFade(page);
}

async function boot(page: Page, seed: string): Promise<Run> {
  await pauseClock(page);
  await page.goto('/');
  await startRun(page, seed);
  const world = await page.evaluate(() => (window as unknown as { __ml: Hook }).__ml.getRun());
  expect(world).toEqual(generateRun(seed));
  expect(await relics(page)).toEqual([]);
  expect(await oil(page)).toBe(100);
  return world!;
}

function routeToShrine(floor: Floor, startRoomId = floor.startRoomId): Room[] {
  const byId = new Map(floor.rooms.map(room => [room.id, room]));
  const queue: Room[][] = [[byId.get(startRoomId)!]];
  while (queue.length) {
    const path = queue.shift()!;
    const last = path.at(-1)!;
    if (last.id === floor.endRoomId) return path;
    for (const id of last.exits) {
      const next = byId.get(id);
      if (next && next.type !== 'hazard' && !path.includes(next)) queue.push([...path, next]);
    }
  }
  throw new Error('No non-hazard route to terminal shrine');
}

async function reachShrine(page: Page, world: Run, floorIndex: number, withHooks = true): Promise<Room> {
  const currentId = withHooks ? (await roomState(page)).roomId : world.floors[floorIndex].startRoomId;
  const route = routeToShrine(world.floors[floorIndex], currentId);
  const exits = page.locator('#room-exits');
  for (const [index, room] of route.entries()) {
    if (withHooks) expect(await arena(page)).toMatchObject({ kind: 'room', floorIndex, roomId: room.id });
    await expect(exits).toContainText(`Floor ${floorIndex + 1} · ${room.type}`);
    if (index + 1 < route.length) {
      const exitIndex = room.exits.indexOf(route[index + 1].id);
      expect(exitIndex).toBeGreaterThanOrEqual(0);
      await exits.getByRole('button', { name: `Exit ${exitIndex + 1}`, exact: true }).click();
      await finishRoomFade(page);
      if (!withHooks) await page.clock.runFor(Math.ceil(14 * FRAME_MS));
    }
  }
  return route.at(-1)!;
}

function offer(page: Page, id: string) {
  return page.getByTestId('shrine-relic').and(page.locator(`[data-relic-id="${id}"]`));
}

async function takeRelic(page: Page, id: string): Promise<void> {
  const held = await relics(page);
  await expect(offer(page, id)).toBeEnabled();
  await offer(page, id).click();
  expect(await relics(page)).toEqual([...held, id]);
}

async function leaveShrine(page: Page, world: Run, floorIndex: number): Promise<void> {
  const state = await arena(page);
  if (state?.kind === 'room' && state.roomId === world.floors[floorIndex].endRoomId) {
    await page.locator('#room-exits').getByRole('button', { name: 'Leave shrine' }).click();
    await finishRoomFade(page);
  }
  expect(await arena(page)).toMatchObject({
    kind: 'room', floorIndex: floorIndex + 1, roomId: world.floors[floorIndex + 1].startRoomId,
  });
}

async function acquire(page: Page, world: Run, floorIndex: number, id: string): Promise<void> {
  await reachShrine(page, world, floorIndex);
  await takeRelic(page, id);
  await leaveShrine(page, world, floorIndex);
  await arrange(page);
  await advance(page);
}

async function spendFlares(page: Page, count: number, cost = 8): Promise<void> {
  const before = await oil(page);
  for (let i = 0; i < count; i++) await page.keyboard.press('KeyE');
  expect(await oil(page)).toBeCloseTo(before - count * cost);
}

function offset(point: Point, dx: number, dy = 0): Point {
  return { x: point.x + dx, y: point.y + dy };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

async function dash(page: Page): Promise<void> {
  await page.keyboard.press('ShiftLeft');
  await advance(page, Math.ceil(DASH_IFRAME_SECONDS / DT) + 2);
}

// Wait on the real Stinger lunge resolving, not on oil loss (an absorbed
// hit must still resolve). A fresh enemy starts inside melee and the player
// does not move or dash. One completed lunge is exactly one contact hit.
async function contactHit(page: Page): Promise<void> {
  await arrange(page);
  await advance(page, 38); // expire entry and previous discrete-hit grace before a new fixture
  const { player } = await roomState(page);
  await arrange(page, {
    enemies: [{ kind: 'stinger', ...offset(player, STINGER_TUNING.meleeRadius / 2) }], pollen: [],
  });
  let previousWindup: number | undefined;
  const budget = Math.ceil(STINGER_TUNING.windupSeconds / DT) + 8;
  for (let i = 0; i < budget; i++) {
    await advance(page, 1);
    const state = await roomState(page);
    expect(state.enemies).toHaveLength(1);
    const telegraph = state.enemies[0].telegraph;
    const currentWindup = telegraph?.kind === 'lunge' ? telegraph.remaining : undefined;
    // A frame can straddle two simulation ticks: an increased timer also
    // shows the previous lunge ended and a new one has started.
    if (previousWindup !== undefined &&
        (currentWindup === undefined || currentWindup > previousWindup + 1e-8)) {
      await arrange(page);
      return;
    }
    previousWindup = currentWindup;
  }
  throw new Error('No completed real contact hit');
}

async function fillReservoirFixture(page: Page): Promise<void> {
  const before = await effects(page);
  const active = await oil(page);
  expect(before.storedOil).toBeGreaterThanOrEqual(0);
  expect(before.storedOil).toBeLessThanOrEqual(20);
  if (before.storedOil < 20) {
    await page.evaluate(amount => {
      const hook = (window as unknown as { __ml: Hook }).__ml;
      if (typeof hook.arrangeReservoirTestOil !== 'function') throw new Error('Missing test-only arrangeReservoirTestOil');
      hook.arrangeReservoirTestOil(amount);
    }, 20 - before.storedOil);
    expect(await oil(page)).toBe(active - (20 - before.storedOil));
  }
  expect((await effects(page)).storedOil).toBe(20);
}

test('Ember Trail costs two oil per live dash, burns enemies on the retreat line, and expires', async ({ page }) => {
  const world = await boot(page, seedWithOffers(EMBER));
  await arrange(page);
  const beforeOrdinary = await oil(page);
  await dash(page);
  expect(await oil(page)).toBe(beforeOrdinary);
  expect((await effects(page)).emberTrails).toHaveLength(0);

  await acquire(page, world, 0, EMBER);
  const before = await oil(page);
  const start = (await roomState(page)).player;
  await dash(page);
  expect(await oil(page)).toBe(before - 2);
  expect(distance(start, (await roomState(page)).player)).toBeGreaterThan(0);
  const lines = (await effects(page)).emberTrails;
  expect(lines.length).toBeGreaterThan(0);
  expect(lines.some(({ from, to }) => distance(from, to) > 0)).toBe(true);
  const segment = lines.reduce((a, b) => a.lifetimeRemaining > b.lifetimeRemaining ? a : b);
  expect(segment.lifetimeRemaining).toBeGreaterThan(2 - DASH_IFRAME_SECONDS - 5 * DT);
  expect(segment.lifetimeRemaining).toBeLessThanOrEqual(2 + 1e-8);
  const point = { x: (segment.from.x + segment.to.x) / 2, y: (segment.from.y + segment.to.y) / 2 };

  // Put a real durable enemy on the line after the dash. No swing/flare.
  await arrange(page, { enemies: [{ kind: 'sporeling', ...point, health: 10000 }], pollen: [] });
  // Allow the declared lifetime for damage, not an invented damage rate.
  await advance(page, Math.floor(segment.lifetimeRemaining / DT) - 3);
  expect((await roomState(page)).enemies[0].health).toBeLessThan(10000);
  expect((await effects(page)).emberTrails.length).toBeGreaterThan(0);
  await advance(page, 6);
  expect((await effects(page)).emberTrails).toHaveLength(0);
  // Fixture replacement did not create the trail; it only supplied a target.
  await arrange(page);

  // An empty arena avoids incoming hits/pollen explaining the next dash cost.
  const beforeSecond = await oil(page);
  await dash(page);
  expect(await oil(page)).toBe(beforeSecond - 2);
});

test('Dew Reservoir keeps twenty stored oil safe through live hits and pours it back at a real shrine', async ({ page }) => {
  const world = await boot(page, seedWithOffers(DEW));
  await acquire(page, world, 0, DEW);
  await fillReservoirFixture(page);
  const active = await oil(page);
  await expect(page.getByTestId('shrine-reservoir-pour')).not.toBeVisible();
  await contactHit(page);
  expect(await oil(page)).toBe(active - 12);
  expect((await effects(page)).storedOil).toBe(20);
  await contactHit(page);
  expect(await oil(page)).toBe(active - 24);
  expect((await effects(page)).storedOil).toBe(20);

  await reachShrine(page, world, 1);
  const arrival = await oil(page);
  expect(arrival).toBe(active - 24);
  expect((await effects(page)).storedOil).toBe(20);
  const pour = page.getByTestId('shrine-reservoir-pour');
  await expect(pour).toBeVisible();
  await expect(pour).toBeEnabled();
  await pour.click();
  expect(await oil(page)).toBe(arrival + 20);
  expect((await effects(page)).storedOil).toBe(0);
  expect(await relics(page)).toEqual([DEW]);
});

test('Long Chain extends live swing reach and gates rapid repeat swings, alongside Ember Trail', async ({ page }) => {
  const world = await boot(page, seedWithOffers(EMBER, CHAIN));

  async function targets() {
    const { player } = await roomState(page);
    const forward = (factor: number) => offset(player, SWING_ARC.reach * factor * player.facingX,
      SWING_ARC.reach * factor * player.facingY);
    await arrange(page, {
      enemies: [
        { kind: 'stinger', health: 100, ...forward(0.8) },
        { kind: 'stinger', health: 100, ...forward(1.4) },
        { kind: 'stinger', health: 100, ...forward(1.6) },
      ], pollen: [],
    });
  }

  await targets();
  await page.keyboard.press('Space');
  await advance(page);
  const ordinary = (await roomState(page)).enemies.map(enemy => enemy.health);
  expect(ordinary[0]).toBeLessThan(100);
  expect(ordinary.slice(1)).toEqual([100, 100]);
  const ordinaryRecovery = (await effects(page)).swingRecoveryRemaining;
  await acquire(page, world, 0, EMBER);
  await acquire(page, world, 1, CHAIN);
  expect(await relics(page)).toEqual([EMBER, CHAIN]);

  await targets();
  await page.keyboard.press('Space');
  await advance(page);
  const extended = (await roomState(page)).enemies.map(enemy => enemy.health);
  expect(extended).toEqual([ordinary[0], ordinary[0], 100]);
  const recovery = (await effects(page)).swingRecoveryRemaining;
  expect(recovery).toBeGreaterThanOrEqual(0.15 - 3 * DT);
  expect(Math.abs(recovery - ordinaryRecovery - 0.15)).toBeLessThanOrEqual(3 * DT + 1e-8);

  await page.keyboard.press('Space');
  await advance(page);
  expect((await roomState(page)).enemies.map(enemy => enemy.health)).toEqual(extended);
  const remaining = (await effects(page)).swingRecoveryRemaining;
  await arrange(page); // clear targets, not recovery
  await advance(page, Math.ceil(remaining / DT) + 2);
  // If inputs are buffered, wait for that recovery as well. The contract
  // does not decide whether an early keypress is queued or discarded.
  const buffered = (await effects(page)).swingRecoveryRemaining;
  if (buffered > 0) await advance(page, Math.ceil(buffered / DT) + 2);
  expect((await effects(page)).swingRecoveryRemaining).toBeCloseTo(0, 6);
  await targets();
  await page.keyboard.press('Space');
  await advance(page);
  expect((await roomState(page)).enemies.map(enemy => enemy.health)).toEqual(extended);

  await arrange(page);
  const beforeDash = await oil(page);
  await dash(page);
  expect(await oil(page)).toBe(beforeDash - 2);
  expect((await effects(page)).emberTrails.length).toBeGreaterThan(0);
});

test('Moth Dust pays eleven oil for a live flare, draws an enemy toward the decoy, and expires', async ({ page }) => {
  const world = await boot(page, seedWithOffers(DUST));
  await arrange(page);
  await spendFlares(page, 1);
  expect((await effects(page)).mothDecoys).toHaveLength(0);
  await acquire(page, world, 0, DUST);
  await spendFlares(page, 1, 11);
  const created = (await effects(page)).mothDecoys;
  expect(created).toHaveLength(1);
  expect(created[0].lifetimeRemaining).toBeCloseTo(3, 6);

  // Leave the decoy behind. Place a new real enemy near its reported lure
  // position; it was not present during the flare so cannot be staggered
  // or knocked back. Its normal movement would be toward the player.
  const direction = created[0].y >= (await roomState(page)).player.y ? 'ArrowUp' : 'ArrowDown';
  await page.keyboard.down(direction);
  await advance(page, 30);
  await page.keyboard.up(direction);
  const player = (await roomState(page)).player;
  const decoy = (await effects(page)).mothDecoys[0];
  const separation = distance(player, decoy);
  const sampleDistance = relicModifiers.MOTH_DECOY_DRAW_SAMPLE_DISTANCE;
  expect(sampleDistance).toBeGreaterThan(0);
  expect(separation).toBeGreaterThan(sampleDistance);
  const point = {
    x: decoy.x + (player.x - decoy.x) * sampleDistance / separation,
    y: decoy.y + (player.y - decoy.y) * sampleDistance / separation,
  };
  await arrange(page, { enemies: [{ kind: 'sporeling', ...point }], pollen: [] });
  const before = (await roomState(page)).enemies[0];
  await advance(page, 6);
  const attracted = (await roomState(page)).enemies[0];
  expect(distance(attracted, decoy)).toBeLessThan(distance(before, decoy));
  expect(distance(attracted, player)).toBeGreaterThan(distance(before, player));

  const remaining = (await effects(page)).mothDecoys[0].lifetimeRemaining;
  await advance(page, Math.floor(remaining / DT) - 3);
  expect((await effects(page)).mothDecoys).toHaveLength(1);
  await advance(page, 6);
  expect((await effects(page)).mothDecoys).toHaveLength(0);
  await arrange(page);
  await spendFlares(page, 1, 11);
});

test('Petal Shield absorbs one real contact hit per room and is restored on entering another room', async ({ page }) => {
  const world = await boot(page, seedWithOffers(PETAL));
  await acquire(page, world, 0, PETAL);
  await spendFlares(page, 1);
  const before = await oil(page);
  expect((await effects(page)).petalShieldUsed).toBe(false);
  await contactHit(page);
  expect(await oil(page)).toBe(before);
  expect((await effects(page)).petalShieldUsed).toBe(true);

  await advance(page, 120);
  expect((await effects(page)).petalShieldUsed).toBe(true);
  await contactHit(page);
  expect(await oil(page)).toBe(before - 12);

  const state = await roomState(page);
  const path = routeToShrine(world.floors[1], state.roomId);
  const next = path[1];
  expect(next).toBeDefined();
  expect(next.type).not.toBe('shrine');
  const exitIndex = path[0].exits.indexOf(next.id);
  await page.locator('#room-exits').getByRole('button', { name: `Exit ${exitIndex + 1}`, exact: true }).click();
  await finishRoomFade(page);
  expect(await roomState(page)).toMatchObject({ roomId: next.id, floorIndex: 1 });
  expect((await effects(page)).petalShieldUsed).toBe(false);

  const nextOil = await oil(page);
  await contactHit(page);
  expect(await oil(page)).toBe(nextOil);
  expect((await effects(page)).petalShieldUsed).toBe(true);
  await contactHit(page);
  expect(await oil(page)).toBe(nextOil - 12);
});

test('Dew Reservoir plus Petal Shield routes the first real hit to storage and subsequent hits to active oil', async ({ page }) => {
  const world = await boot(page, seedWithOffers(DEW, PETAL));
  await acquire(page, world, 0, DEW);
  await fillReservoirFixture(page);
  await acquire(page, world, 1, PETAL);
  expect(await relics(page)).toEqual([DEW, PETAL]);
  expect((await effects(page)).storedOil).toBe(20);
  expect((await effects(page)).petalShieldUsed).toBe(false);
  const active = await oil(page);
  await contactHit(page);
  expect(await oil(page)).toBe(active);
  expect((await effects(page)).storedOil).toBe(8);
  expect((await effects(page)).petalShieldUsed).toBe(true);
  await contactHit(page);
  expect(await oil(page)).toBe(active - 12);
  expect((await effects(page)).storedOil).toBe(8);
});

async function killStinger(page: Page): Promise<number> {
  const { player } = await roomState(page);
  const reach = SWING_ARC.reach * 0.8;
  await arrange(page, {
    enemies: [{
      kind: 'stinger', health: 1,
      ...offset(player, reach * player.facingX, reach * player.facingY),
    }], pollen: [],
  });
  const before = await oil(page);
  await page.keyboard.press('Space');
  await advance(page);
  expect((await roomState(page)).enemies).toHaveLength(0);
  expect((await roomState(page)).pollen).toHaveLength(0);
  return (await oil(page)) - before;
}

test('Pollen Chorus adds exactly two live death motes', async ({ page }) => {
  const world = await boot(page, seedWithOffers(CHORUS));
  await arrange(page);
  await spendFlares(page, 5); // ample room for both ordinary and bonus motes
  const ordinaryGain = await killStinger(page);
  expect(ordinaryGain).toBe(STINGER_TUNING.pollenCount * 4);
  await reachShrine(page, world, 0);
  await takeRelic(page, CHORUS);
  await leaveShrine(page, world, 0);
  expect(await killStinger(page)).toBe(ordinaryGain + 2 * 4);
});

test('Pollen Chorus halves real Dewdrop pickup restoration from 20 to 10 oil', async ({ page }) => {
  const world = await boot(page, seedWithOffers(CHORUS));
  await arrange(page, { enemies: [], pollen: [], dewdrops: [] });
  await spendFlares(page, 5);

  async function pickUpDewdrop(expectedGain: number): Promise<void> {
    const before = await oil(page);
    expect(before).toBe(60);
    const { player: { x, y } } = await roomState(page);
    await arrange(page, { enemies: [], pollen: [], dewdrops: [{ x, y }] });
    expect(await oil(page)).toBe(before); // Fixture only places the pickup.
    expect((await roomState(page)).dewdrops).toEqual([{ x, y }]);
    await advance(page);
    expect((await roomState(page)).dewdrops).toHaveLength(0);
    expect(await oil(page)).toBe(before + expectedGain);
    await advance(page);
    expect(await oil(page)).toBe(before + expectedGain); // No repeated gain.
  }

  await pickUpDewdrop(20);
  await acquire(page, world, 0, CHORUS);
  expect(await relics(page)).toEqual([CHORUS]);
  // Return to the same starting oil via normal play; Chorus changes neither
  // the eight-oil flare cost nor the twelve-oil contact hit.
  await spendFlares(page, 1);
  const beforeHit = await oil(page);
  await contactHit(page);
  expect(await oil(page)).toBe(beforeHit - 12);
  await pickUpDewdrop(10);
});

test('plain production bundle never exposes window.__ml, including after a real shrine choice', async ({ page }) => {
  const outDir = await mkdtemp(join(tmpdir(), 'ml11b-production-'));
  const env = { ...process.env };
  delete env.VITE_TEST_HOOKS;
  let server: PreviewServer | undefined;
  try {
    await run('npm', ['run', 'build', '--', '--outDir', outDir], { env });
    server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    const url = server.resolvedUrls?.local[0];
    if (!url) throw new Error('No production preview URL');
    await pauseClock(page);
    expect((await page.goto(url))?.ok()).toBe(true);
    await expect(page.locator('#game-canvas')).toHaveAttribute('style', /width: \d+px/);
    expect(await page.evaluate(() => '__ml' in window)).toBe(false);

    // Use an arbitrary seed here so the gate test works before wave B too.
    const seed = 'ml11b-plain';
    await startRun(page, seed);
    expect(await page.evaluate(() => '__ml' in window)).toBe(false);
    await expect(page.getByRole('button', { name: /^Exit \d+$/ })).toHaveCount(0);
    // #47: use the UI-only debug flag to keep the production hook-gate
    // assertion at the shrine without relying on player-facing Exit buttons.
    await page.goto(url + '?debug=1');
    await startRun(page, seed);
    await expect(page.getByRole('button', { name: 'Exit 1', exact: true })).toBeVisible();
    await page.clock.runFor(Math.ceil(14 * FRAME_MS));
    const shrine = await reachShrine(page, generateRun(seed), 0, false);
    expect(await page.evaluate(() => '__ml' in window)).toBe(false);
    await offer(page, shrine.shrineOffers[0]).click();
    expect(await page.evaluate(() => '__ml' in window)).toBe(false);
  } finally {
    await server?.close();
    await rm(outDir, { recursive: true, force: true });
  }
});
