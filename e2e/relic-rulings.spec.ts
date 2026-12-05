/**
 * #51 browser contract — VITE_TEST_HOOKS=1, real seed/start, Exit N,
 * shrine and keyboard controls; normal simulation ticks are 1/60 s.
 * Reuse existing gated getOil, getRelics, getRun, getLightRadius,
 * getArenaState, getRoomFeedback().simulationTicks and
 * arrangeRelicTestEncounter({ enemies, pollen, dewdrops }) from ML-11/#47.
 * No new game hook grants relics, changes oil, hits or advances simulation.
 * For clock tests a browser-only requestAnimationFrame delivery fixture
 * withholds callbacks while the paused virtual monotonic clock advances;
 * deliver the actual registered callback at performance.now(). The
 * simulation clock starts at actual start (not page load or title frame);
 * MAX_CATCH_UP_MS = 100 (test constant; production naming open).
 * ARETE ambiguities: fractional tick remainder at a stall and whether
 * summary wall-clock time excludes stalls; neither is prescribed. Allow
 * one fixed-tick rounding tolerance on ordinary frame delivery. A full
 * 100ms catch-up budget must advance six fixed simulation ticks.
 * Pickup-range ring belongs to the visual lane, not this contract.
 */
import { expect, test, type Page } from '@playwright/test';
import { finishRoomFade } from './room-transition';
import { generateRun, type Floor, type Run } from '../src/run';
import { RELICS } from '../src/relics';
import { lightRadiusForOil } from '../src/lighting';
import type { Enemy, PollenMote } from '../src/enemies';

const FRAME_MS = 1000 / 60;
const MAX_CATCH_UP_MS = 100;
const NIGHT = 'nightcloak', GLASS = 'glass-wick';
type Point = { x: number; y: number };
type RoomState = { kind: 'room'; roomId: string; floorIndex: number; player: Point; enemies: Enemy[]; pollen: PollenMote[] };
type Hook = {
  getOil(): number;
  getRelics(): string[];
  getRun(): Run | null;
  getLightRadius(): number;
  getArenaState(): RoomState | { kind: 'warden' } | null;
  getRoomFeedback(): { simulationTicks: number; fadeRemaining: number } | null;
  arrangeRelicTestEncounter(fixture: { enemies: (Point & { kind: Enemy['kind']; health?: number })[]; pollen: Point[]; dewdrops: Point[] }): void;
};
const terminal = (floor: Floor) => floor.rooms.find(r => r.id === floor.endRoomId)!;
const offer = (page: Page, id: string) => page.getByTestId('shrine-relic').and(page.locator(`[data-relic-id="${id}"]`));
const matches = (predicate: (world: Run) => boolean) => {
  for (let i = 0; i < 1024; i++) {
    const seed = `rulings-browser-${i}`;
    if (predicate(generateRun(seed))) return seed;
  }
  throw new Error('No suitable seeded offer sequence');
};
async function tick(page: Page, frames = 2) {
  await page.clock.runFor(Math.ceil(frames * FRAME_MS));
}
const oil = (page: Page) => page.evaluate(() => (window as unknown as { __ml: Hook }).__ml.getOil());
const held = (page: Page) => page.evaluate(() => (window as unknown as { __ml: Hook }).__ml.getRelics());
const feedback = (page: Page) => page.evaluate(() => (window as unknown as { __ml: Hook }).__ml.getRoomFeedback()!);
async function state(page: Page) {
  const room = await page.evaluate(() => (window as unknown as { __ml: Hook }).__ml.getArenaState());
  if (room?.kind !== 'room') throw new Error('Expected live room');
  return room;
}
async function arrange(page: Page, enemies: (Point & { kind: Enemy['kind']; health?: number })[] = [], pollen: Point[] = []) {
  await page.evaluate(fixture => (window as unknown as { __ml: Hook }).__ml.arrangeRelicTestEncounter(fixture),
    { enemies, pollen, dewdrops: [] });
}
async function pause(page: Page) {
  const now = new Date();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 1000));
}
async function start(page: Page, seed: string) {
  await page.getByTestId('seed-input').fill(seed);
  await page.getByTestId('start-run').click();
  await expect(page.getByTestId('title-screen')).toBeHidden();
}
async function boot(page: Page, seed: string) {
  await pause(page);
  await page.goto('/');
  await start(page, seed);
  await finishRoomFade(page);
  expect(await held(page)).toEqual([]);
  expect(await oil(page)).toBe(100);
  const world = await page.evaluate(() => (window as unknown as { __ml: Hook }).__ml.getRun());
  expect(world).toEqual(generateRun(seed));
  return world!;
}
function route(floor: Floor): Room[] {
  const queue = [[floor.rooms.find(r => r.id === floor.startRoomId)!]];
  while (queue.length) {
    const path = queue.shift()!, last = path.at(-1)!;
    if (last.id === floor.endRoomId) return path;
    for (const id of last.exits) {
      const next = floor.rooms.find(r => r.id === id);
      if (next && next.type !== 'hazard' && !path.includes(next)) queue.push([...path, next]);
    }
  }
  throw new Error('No safe route to shrine');
}
async function reach(page: Page, world: Run, index: number) {
  const path = route(world.floors[index]);
  for (let i = 0; i < path.length; i++) {
    const room = path[i];
    expect(await state(page)).toMatchObject({ roomId: room.id, floorIndex: index });
    if (i < path.length - 1) {
      await page.locator('#room-exits').getByRole('button', { name: `Exit ${room.exits.indexOf(path[i + 1].id) + 1}`, exact: true }).click();
      await finishRoomFade(page);
    }
  }
}
async function leave(page: Page) {
  await page.getByRole('button', { name: 'Leave shrine', exact: true }).click();
  await finishRoomFade(page);
}
async function take(page: Page, id: string) {
  const before = await held(page);
  await expect(offer(page, id)).toBeEnabled();
  await offer(page, id).click();
  expect(await held(page)).toEqual([...before, id]);
}
async function offers(page: Page) {
  const cards = page.getByTestId('shrine-relic');
  await expect(cards).toHaveCount(2);
  const ids = await cards.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-relic-id')!));
  expect(new Set(ids).size).toBe(2);
  const inventory = await held(page);
  for (const id of ids) {
    expect(RELICS.map(r => r.id)).toContain(id);
    expect(inventory).not.toContain(id);
  }
  return ids;
}

test('Nightcloak halves live pickup range without halving pursuit, and walking in collects the mote', async ({ page }) => {
  const seed = matches(w => terminal(w.floors[0]).shrineOffers.includes(NIGHT));
  const world = await boot(page, seed);
  await arrange(page);
  for (let i = 0; i < 4; i++) await page.keyboard.press('KeyE');
  expect(await oil(page)).toBe(68);
  const radius = lightRadiusForOil(68);
  const point = (player: Point, distance: number) => ({ x: player.x + distance, y: player.y });
  let player = (await state(page)).player;
  // Baseline: a mote at 0.75 of light radius really is collected.
  await arrange(page, [], [point(player, radius * 0.75)]);
  await tick(page);
  expect((await state(page)).pollen).toHaveLength(0);
  expect(await oil(page)).toBe(72);
  // Restore identical oil through real controls: -8 flare, +4 pollen.
  await page.keyboard.press('KeyE');
  await arrange(page, [], [point(player, 4)]);
  await tick(page);
  expect(await oil(page)).toBe(68);
  await reach(page, world, 0);
  await take(page, NIGHT);
  await leave(page);
  player = (await state(page)).player;
  const far = point(player, radius * 0.75);
  await arrange(page, [{ kind: 'sporeling', ...far }], [far]);
  await tick(page, 6);
  expect(await oil(page)).toBe(68);
  expect((await state(page)).pollen).toEqual([far]);
  expect((await state(page)).enemies[0].x).toBeLessThan(far.x);
  await arrange(page, [], [far, point(player, radius * 0.4)]);
  await tick(page);
  expect(await oil(page)).toBe(72);
  expect((await state(page)).pollen).toEqual([far]);
  await page.keyboard.down('ArrowRight');
  try { await tick(page, Math.ceil(radius * 0.35 / 75 * 60)); }
  finally { await page.keyboard.up('ArrowRight'); }
  expect((await state(page)).pollen).toHaveLength(0);
  expect(await oil(page)).toBe(76);
});

test('Glass Wick live enlarged radius collects pollen and wakes Lurewings outside ordinary light', async ({ page }) => {
  const world = await boot(page, matches(w => terminal(w.floors[0]).shrineOffers.includes(GLASS)));
  await arrange(page);
  for (let i = 0; i < 4; i++) await page.keyboard.press('KeyE');
  const original = await oil(page);
  const base = lightRadiusForOil(original);
  const offset = (p: Point) => ({ x: p.x + base * 1.125, y: p.y });
  let point = offset((await state(page)).player);
  await arrange(page, [{ kind: 'lurewing', ...point }], [point]);
  await tick(page);
  expect((await state(page)).enemies[0].lurewingPhase).toBe('dormant');
  expect((await state(page)).pollen).toEqual([point]);
  expect(await oil(page)).toBe(original);
  await reach(page, world, 0);
  await take(page, GLASS);
  await leave(page);
  point = offset((await state(page)).player);
  await arrange(page, [{ kind: 'lurewing', ...point }], [point]);
  await tick(page);
  expect((await state(page)).enemies[0].lurewingPhase).toBe('waking');
  expect((await state(page)).pollen).toHaveLength(0);
  expect(await oil(page)).toBe(original + 4);
  expect(await page.evaluate(() => (window as unknown as { __ml: Hook }).__ml.getLightRadius()))
    .toBeCloseTo(lightRadiusForOil(original + 4) * 1.25);
});

test('same seed and same picks replay filtered shrine offers; skipping a held candidate changes the later pair', async ({ page }) => {
  const seed = matches(w => terminal(w.floors[0]).shrineOffers.some(id => terminal(w.floors[1]).shrineOffers.includes(id)));
  const firstWorld = await boot(page, seed);
  const [first, second] = firstWorld.floors;
  const overlap = terminal(first).shrineOffers.find(id => terminal(second).shrineOffers.includes(id))!;
  const play = async (pick: boolean) => {
    await reach(page, firstWorld, 0);
    const initial = await offers(page);
    expect(initial).toContain(overlap);
    if (pick) await take(page, overlap);
    else await page.getByTestId('shrine-brighten').click();
    await leave(page);
    await reach(page, firstWorld, 1);
    const later = await offers(page);
    await take(page, later[0]);
    await leave(page);
    await reach(page, firstWorld, 2);
    return [initial, later, await offers(page)];
  };
  const selected = await play(true);
  await page.reload();
  await start(page, seed);
  await finishRoomFade(page);
  expect(await play(true)).toEqual(selected);
  await page.reload();
  await start(page, seed);
  await finishRoomFade(page);
  const skipped = await play(false);
  expect(skipped[0]).toEqual(selected[0]);
  expect(skipped[1]).toContain(overlap);
  expect(selected[1]).not.toContain(overlap);
  expect(skipped[1]).not.toEqual(selected[1]);
});

test('the first gameplay frame does not inherit waiting time on the title', async ({ page }) => {
  await pause(page);
  await page.addInitScript(() => {
    // Test-controlled delivery: do not run the game's queued frame until
    // explicitly released. The actual game uses its own fixed-step loop.
    let callback: FrameRequestCallback | undefined;
    window.requestAnimationFrame = cb => { callback = cb; return 1; };
    Object.assign(window, { deliverRulingFrame() {
      const next = callback;
      callback = undefined;
      if (!next) throw new Error('No pending animation frame');
      next(performance.now());
    } });
  });
  await page.goto('/');
  await page.clock.runFor(5000);
  await start(page, 'clock-start');
  await arrange(page);
  const before = await feedback(page);
  await page.clock.runFor(Math.ceil(FRAME_MS));
  await page.evaluate(() => (window as unknown as { deliverRulingFrame(): void }).deliverRulingFrame());
  const after = await feedback(page);
  // Allow an initial fade policy, but count its fixed-step time too.
  // One frame must advance exactly one tick, never inherit title time.
  const elapsedTicks = after.simulationTicks - before.simulationTicks
    + (before.fadeRemaining - after.fadeRemaining) / (FRAME_MS / 1000);
  expect(elapsedTicks).toBeCloseTo(1, 8);
  expect(await oil(page)).toBe(100);
});

test('a two-second frame stall advances at most 100ms of simulation and continuous oil drain', async ({ page }) => {
  await boot(page, 'clock-stall');
  await arrange(page, [{ kind: 'sporeling', ...((await state(page)).player), health: 0 }]);
  await tick(page, 42); // burst has produced a real draining spore cloud
  const beforeOil = await oil(page);
  const beforeTicks = (await feedback(page)).simulationTicks;
  // fastForward runs a pending RAF at most once, rather than animating the stall.
  await page.clock.fastForward(2000);
  const elapsedTicks = (await feedback(page)).simulationTicks - beforeTicks;
  const drain = beforeOil - await oil(page);
  expect(elapsedTicks).toBe(Math.round(MAX_CATCH_UP_MS / FRAME_MS));
  expect(drain).toBeGreaterThan(0);
  expect(drain).toBeLessThanOrEqual(4 * MAX_CATCH_UP_MS / 1000 + 1e-8);
  expect(drain).toBeCloseTo(elapsedTicks * 4 / 60, 8);
});
