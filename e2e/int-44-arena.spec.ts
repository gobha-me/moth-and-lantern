/**
 * Integration #44 browser contract. All gameplay uses the title form, arrow
 * keys, Space, E, or the existing ML-09 room-exit controls. No fixture or
 * teleport hook is used. In dev / VITE_TEST_HOOKS=1 builds only, retain getOil
 * and getRun and add a read-only snapshot:
 *
 * window.__ml.getArenaState(): null | { kind: 'warden' } | {
 *   kind: 'room';
 *   floorIndex: number; // zero based
 *   roomId: string;
 *   player: Pick<Player, 'x' | 'y' | 'facingX' | 'facingY'>;
 *   enemies: Enemy[];
 *   pollen: PollenMote[];
 *   sporeClouds: SporeCloud[];
 *   exits: ArenaExit[]; // from src/arena.ts, native-pixel walkable triggers
 * };
 *
 * null on title/summary, 'warden' in the active boss encounter. The room
 * branch reports actual current simulation state, not generated spawn data.
 * Return detached snapshots; the hook must not move/advance gameplay.
 * #47: Exit N controls remain usable in the hooks build, not plain production.
 * Per #53, Leave shrine and the physical shrine exit unlock only after a
 * real shrine choice.
 * A plain production build must not register window.__ml at all.
 *
 * Clock advancement drives requestAnimationFrame and the real game's fixed
 * tick. Exit positions/radii come from the hook; #47 sets west entry and
 * 16px triggers. The final shrine exit, not arrival alone, hands off to the
 * Warden as in ML-09.
 */

import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { finishRoomFade } from './room-transition';
import { expect, test, type Page } from '@playwright/test';
import { preview, type PreviewServer } from 'vite';
import { createArena } from '../src/arena';
import { SWING_ARC } from '../src/combat';
import { SPORELING_TUNING, STINGER_TUNING, type EnemyState } from '../src/enemies';
import { FLARE_RADIUS, FLARE_STAGGER_SECONDS } from '../src/flare';
import { MAX_OIL, type Player } from '../src/player';
import { generateRun, type Floor, type Room, type Run } from '../src/run';

// Structural type matches the arena module contract; no runtime import of
// the new module so this browser suite can run red against the old bundle.
type Exit = { destinationRoomId: string | null; x: number; y: number; radius: number };
type RoomSnapshot = EnemyState & {
  kind: 'room';
  floorIndex: number;
  roomId: string;
  player: Pick<Player, 'x' | 'y' | 'facingX' | 'facingY'>;
  exits: Exit[];
};
type Snapshot = RoomSnapshot | { kind: 'warden' } | null;
type Hook = { getOil(): number; getRun(): Run | null; getArenaState(): Snapshot };
const FRAME_MS = 1000 / 60;
const run = promisify(execFile);

async function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    const hook = (window as Window & { __ml?: Hook }).__ml;
    if (typeof hook?.getArenaState !== 'function') {
      throw new Error('Expected test-only window.__ml.getArenaState() to read the live arena');
    }
    return hook.getArenaState();
  });
}

async function roomState(page: Page): Promise<RoomSnapshot> {
  const state = await snapshot(page);
  if (state?.kind !== 'room') throw new Error('Expected an active room, got ' + JSON.stringify(state));
  return state;
}

function readOil(page: Page): Promise<number> {
  return page.evaluate(() => {
    const hook = (window as Window & { __ml?: Hook }).__ml;
    if (!hook) throw new Error('Expected test hooks');
    return hook.getOil();
  });
}

async function start(page: Page, seed: string): Promise<Run> {
  const time = new Date();
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 1000));
  await page.goto('/');
  const title = page.getByTestId('title-screen');
  await expect(title).toBeVisible();
  await title.getByTestId('seed-input').fill(seed);
  await title.getByTestId('start-run').click();
  await expect(title).toBeHidden();
  await finishRoomFade(page);
  const world = generateRun(seed);
  expect(await page.evaluate(() => (window as Window & { __ml?: Hook }).__ml?.getRun())).toEqual(world);
  expect(await readOil(page)).toBe(MAX_OIL);
  return world;
}

async function advance(page: Page, frames = 2): Promise<void> {
  await page.clock.runFor(Math.ceil(FRAME_MS * frames));
}

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// A small native-pixel patch around a known enemy position, with no expected
// palette/sprite. With the player and oil unchanged, the patch should change
// when the enemy moves away (not just the health number in a debug hook).
function canvasPatch(page: Page, x: number, y: number): Promise<number[]> {
  return page.locator('#game-canvas').evaluate((element, p) => {
    const canvas = element as HTMLCanvasElement;
    const left = Math.max(0, Math.round(p.x) - 8);
    const top = Math.max(0, Math.round(p.y) - 8);
    const width = Math.min(16, canvas.width - left);
    const height = Math.min(16, canvas.height - top);
    return Array.from(canvas.getContext('2d')!.getImageData(left, top, width, height).data);
  }, { x, y });
}

function generatedStart(world: Run): Room {
  return world.floors[0].rooms.find((room) => room.id === world.floors[0].startRoomId)!;
}

// This acceptance check needs only the pre-existing oil hook, so it goes red
// for missing live combat even before the new observation hook is implemented.
test('standing still in a seeded Stinger room loses oil without pressing flare', async ({ page }) => {
  await start(page, 'int44-128');
  const initialOil = await readOil(page);
  // The longest possible starting-room chase is bounded by the playfield
  // diagonal and the existing Stinger speed/windup (not a new cooldown).
  const chaseSeconds = Math.hypot(320, 180) / STINGER_TUNING.speed;
  const budget = Math.ceil((chaseSeconds + STINGER_TUNING.windupSeconds * 2) * 60);
  for (let i = 0; i < budget && await readOil(page) === initialOil; i += 2) {
    await advance(page);
  }
  expect(await readOil(page)).toBe(initialOil - 12);
});

test('a seeded combat room renders its enemies and a stationary player takes contact drain', async ({ page }) => {
  // This seed's starting room contains one Stinger east of the existing spawn.
  const world = await start(page, 'int44-128');
  const room = generatedStart(world);
  const initial = await roomState(page);
  expect(initial).toMatchObject({ floorIndex: 0, roomId: room.id });
  expect(initial.player).toMatchObject({ facingX: 1, facingY: 0 });
  expect(Math.abs(initial.player.x - 40)).toBeLessThanOrEqual(2);
  expect(Math.abs(initial.player.y - 90)).toBeLessThanOrEqual(2);
  expect(initial.enemies).toEqual(createArena(room).enemies);
  expect(initial.enemies).toHaveLength(1);
  expect(initial.enemies[0].kind).toBe('stinger');

  await advance(page);
  const before = await roomState(page);
  const enemy = before.enemies[0];
  const pixels = await canvasPatch(page, enemy.x, enemy.y);
  const oil = await readOil(page);
  await advance(page, Math.ceil(0.25 * 60));
  const after = await roomState(page);
  expect(after.player).toEqual(before.player);
  expect(distance(after.enemies[0], after.player)).toBeLessThan(distance(enemy, before.player));
  expect(await readOil(page)).toBe(oil);
  expect(await canvasPatch(page, enemy.x, enemy.y)).not.toEqual(pixels);

  // Stop at the first contact hit, rather than asserting a cooldown/tick order.
  const budget = Math.ceil((distance(enemy, before.player) / STINGER_TUNING.speed + 2 * STINGER_TUNING.windupSeconds) * 60);
  for (let i = 0; i < budget && await readOil(page) === oil; i += 2) await advance(page);
  expect(await readOil(page)).toBe(oil - 12);
  expect((await roomState(page)).player).toEqual(before.player);
  await expect(page.getByTestId('summary-screen')).toBeHidden();
});

test('keyboard flare staggers the live Stinger, and swings kill it and earn pollen oil', async ({ page }) => {
  await start(page, 'int44-128');
  let before = await roomState(page);
  for (let i = 0; i < 500 && distance(before.enemies[0], before.player) >= FLARE_RADIUS; i += 2) {
    await advance(page); before = await roomState(page);
  }
  const [enemy] = before.enemies;
  expect(distance(enemy, before.player)).toBeLessThan(FLARE_RADIUS);
  await page.keyboard.press('KeyE');
  await advance(page);
  const flared = await roomState(page);
  expect(await readOil(page)).toBe(MAX_OIL - 8);
  expect(flared.enemies).toHaveLength(1);
  expect(distance(flared.enemies[0], flared.player)).toBeGreaterThan(distance(enemy, before.player));
  expect(flared.enemies[0].staggerRemaining).toBeGreaterThan(0);

  // Let the enemy return to swing range before it can make contact.
  const budget = Math.ceil((FLARE_STAGGER_SECONDS + distance(flared.enemies[0], flared.player) / STINGER_TUNING.speed) * 60);
  let current = flared;
  for (let i = 0; i < budget && distance(current.enemies[0], current.player) > SWING_ARC.reach; i += 2) {
    await advance(page);
    current = await roomState(page);
  }
  expect(distance(current.enemies[0], current.player)).toBeLessThanOrEqual(SWING_ARC.reach);
  expect(await readOil(page)).toBe(MAX_OIL - 8);
  const beforeSwing = current.enemies[0].health;
  await page.keyboard.press('Space');
  await advance(page);
  current = await roomState(page);
  expect(current.enemies[0]?.health ?? 0).toBeLessThan(beforeSwing);
  for (let i = 0; i < 10 && current.enemies.length; i++) {
    await page.keyboard.press('Space');
    await advance(page);
    current = await roomState(page);
  }
  expect(current.enemies).toHaveLength(0);
  // Pollen can be born and auto-collected in the very same fixed tick.
  expect(await readOil(page)).toBe(Math.min(MAX_OIL, MAX_OIL - 8 + 4 * STINGER_TUNING.pollenCount));
  expect(current.pollen).toHaveLength(0);
  const collectedOil = await readOil(page);
  await advance(page, 30);
  expect(await readOil(page)).toBe(collectedOil);
});

test('a real Sporeling death cloud drains oil, and keyboard flare moves the live cloud', async ({ page }) => {
  await start(page, 'int44-5579');
  let state = await roomState(page);
  expect(state.enemies).toHaveLength(1);
  expect(state.enemies[0].kind).toBe('sporeling');
  for (let i = 0; i < 1200 && distance(state.player, state.enemies[0]) >= Math.min(SWING_ARC.reach, SPORELING_TUNING.burstRadius - 2); i += 2) {
    await advance(page); state = await roomState(page);
  }
  expect(distance(state.player, state.enemies[0])).toBeLessThan(SWING_ARC.reach);
  for (let i = 0; i < 10 && (state.enemies[0]?.health ?? 0) > 0; i++) {
    await page.keyboard.press('Space');
    await advance(page);
    state = await roomState(page);
  }
  // Stay still and allow the existing death windup to finish.
  const budget = Math.ceil(SPORELING_TUNING.windupSeconds * 60) + 4;
  for (let i = 0; i < budget && !state.sporeClouds.length; i += 2) {
    await advance(page);
    state = await roomState(page);
  }
  expect(state.enemies).toHaveLength(0);
  expect(state.sporeClouds).toHaveLength(1);
  expect(state.pollen).toHaveLength(0);
  const [cloud] = state.sporeClouds;
  expect(distance(cloud, state.player)).toBeLessThan(SPORELING_TUNING.cloudRadius);
  const beforeDrain = await readOil(page);
  await advance(page, 6);
  const draining = await roomState(page);
  expect(await readOil(page)).toBeLessThan(beforeDrain);
  expect(draining.sporeClouds[0].lifetimeRemaining).toBeLessThan(cloud.lifetimeRemaining);
  const beforeFlare = await readOil(page);
  await page.keyboard.press('KeyE');
  await advance(page);
  const pushed = await roomState(page);
  expect(pushed.sporeClouds).toHaveLength(1);
  expect(distance(pushed.sporeClouds[0], pushed.player)).toBeCloseTo(FLARE_RADIUS);
  expect(await readOil(page)).toBeCloseTo(beforeFlare - 8);
  const oil = await readOil(page);
  await advance(page, 10);
  expect(await readOil(page)).toBeCloseTo(oil);
});

function safeRoute(floor: Floor): Room[] {
  // Seeded routes with the fewest chasing Stingers, not a hard-coded exit index.
  const rooms = new Map(floor.rooms.map((room) => [room.id, room]));
  const paths: Room[][] = [];
  function visit(room: Room, path: Room[]): void {
    if (path.includes(room)) return;
    const nextPath = [...path, room];
    if (room.id === floor.endRoomId) paths.push(nextPath);
    else for (const id of room.exits) {
      const next = rooms.get(id);
      if (next) visit(next, nextPath);
    }
  }
  visit(rooms.get(floor.startRoomId)!, []);
  const score = (path: Room[]) => path.reduce((total, room) =>
    total + room.enemies.filter((enemy) => enemy.kind === 'stinger').length, 0);
  paths.sort((a, b) => score(a) - score(b) || a.length - b.length);
  if (!paths[0]) throw new Error('No generated route to the shrine');
  return paths[0];
}

// Steer towards the exposed trigger with short key holds and re-read the
// player's position. This avoids relying on exact velocity or room spawn
// placement. No click or test-only transition is used in this helper.
async function walkExit(page: Page, destinationRoomId: string | null): Promise<void> {
  const initial = await roomState(page);
  const exit = initial.exits.find((candidate) => candidate.destinationRoomId === destinationRoomId);
  expect(exit, 'generated edge has a physical exit').toBeDefined();
  if (!exit) throw new Error('Missing exit');
  // Bound the number of movement bursts so a broken transition fails.
  for (let i = 0; i < 160; i++) {
    await finishRoomFade(page);
    const state = await snapshot(page);
    if (state?.kind !== 'room' || state.roomId !== initial.roomId) {
      if (destinationRoomId === null) expect(state).toEqual({ kind: 'warden' });
      else expect(state).toMatchObject({ kind: 'room', roomId: destinationRoomId });
      return;
    }
    const dx = exit.x - state.player.x;
    const dy = exit.y - state.player.y;
    const diag = Math.min(Math.abs(dx), Math.abs(dy)) > exit.radius / 2;
    const keys: string[] = [];
    if (diag || Math.abs(dx) >= Math.abs(dy)) keys.push(dx >= 0 ? 'ArrowRight' : 'ArrowLeft');
    if (diag || Math.abs(dy) > Math.abs(dx)) keys.push(dy >= 0 ? 'ArrowDown' : 'ArrowUp');
    for (const key of keys) await page.keyboard.down(key);
    try {
      await advance(page, distance(state.player, exit) > 25 ? 8 : 1);
    } finally {
      for (const key of keys) await page.keyboard.up(key);
    }
  }
  throw new Error('Walking did not traverse ' + initial.roomId + ' -> ' + destinationRoomId);
}

test('walks from the seeded start through connected exits to the first shrine and advances the floor', async ({ page }) => {
  test.setTimeout(60_000);
  const world = await start(page, 'int44-59');
  const route = safeRoute(world.floors[0]);
  expect(route[0].id).toBe(world.floors[0].startRoomId);
  expect(route.at(-1)?.type).toBe('shrine');
  for (const room of route.slice(1)) {
    const from = await roomState(page);
    expect(from.roomId).not.toBe(room.id);
    await walkExit(page, room.id);
    const entered = await roomState(page);
    expect(entered).toMatchObject({ floorIndex: 0, roomId: room.id });
    expect(entered.enemies.map((enemy) => enemy.kind).sort()).toEqual(room.enemies.map((enemy) => enemy.kind).sort());
    expect(entered.pollen).toHaveLength(0);
    expect(entered.sporeClouds).toHaveLength(0);
  }
  await expect(page.locator('#room-exits')).toContainText('Floor 1 · shrine');
  await expect(page.getByRole('button', { name: 'Leave shrine' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Leave shrine' })).toBeDisabled();
  await page.locator('#ui-layer').getByTestId('shrine-brighten').click();
  await expect(page.getByRole('button', { name: 'Leave shrine' })).toBeEnabled();
  await page.locator('#game-canvas').focus();
  await walkExit(page, world.floors[1].startRoomId);
  expect(await roomState(page)).toMatchObject({ floorIndex: 1, roomId: world.floors[1].startRoomId });
  await expect(page.locator('#room-exits')).toContainText('Floor 2');
  await expect(page.getByTestId('summary-screen')).toBeHidden();
  expect(await readOil(page)).toBeGreaterThan(0);
});

test('existing ML-09 exit controls still advance all shrines and hand off the final floor to the Warden', async ({ page }) => {
  const world = await start(page, 'int44-59');
  const exits = page.locator('#room-exits');
  for (const [floorIndex, floor] of world.floors.entries()) {
    const route = safeRoute(floor);
    for (let i = 0; i < route.length; i++) {
      const room = route[i];
      expect(await roomState(page)).toMatchObject({ floorIndex, roomId: room.id });
      await expect(exits).toContainText('Floor ' + (floorIndex + 1) + ' · ' + room.type);
      if (room.type === 'shrine') {
        await expect(exits.getByRole('button', { name: 'Leave shrine' })).toBeDisabled();
        await page.locator('#ui-layer').getByTestId('shrine-brighten').click();
        await exits.getByRole('button', { name: 'Leave shrine' }).click();
        await finishRoomFade(page);
      } else {
        const index = room.exits.indexOf(route[i + 1].id);
        expect(index).toBeGreaterThanOrEqual(0);
        await exits.getByRole('button', { name: 'Exit ' + (index + 1), exact: true }).click();
        await finishRoomFade(page);
      }
    }
  }
  expect(await snapshot(page)).toEqual({ kind: 'warden' });
  await advance(page);
  await expect(exits).toBeHidden();
  await expect(page.locator('#game-canvas')).toBeVisible();
  await expect(page.getByTestId('summary-screen')).toBeHidden();
  expect(await readOil(page)).toBeGreaterThan(0);
});

test('plain production bundle has no window.__ml before or after starting a run', async ({ page }) => {
  const outDir = await mkdtemp(join(tmpdir(), 'ml-int44-production-'));
  const env = { ...process.env };
  delete env.VITE_TEST_HOOKS;
  let server: PreviewServer | undefined;
  try {
    await run('npm', ['run', 'build', '--', '--outDir', outDir], { env });
    server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    const url = server.resolvedUrls?.local[0];
    if (!url) throw new Error('No production preview URL');
    expect((await page.goto(url))?.ok()).toBe(true);
    await expect(page.locator('#game-canvas')).toHaveAttribute('style', /width: \d+px/);
    expect(await page.evaluate(() => '__ml' in window)).toBe(false);
    const title = page.getByTestId('title-screen');
    await title.getByTestId('seed-input').fill('int44-59');
    await title.getByTestId('start-run').click();
    await expect(title).toBeHidden();
    await expect(page.locator('#room-exits')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Exit \d+$/ })).toHaveCount(0);
    expect(await page.evaluate(() => '__ml' in window)).toBe(false);
  } finally {
    await server?.close();
    await rm(outDir, { recursive: true, force: true });
  }
});
