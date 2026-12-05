/**
 * ML-11a browser contract (see tests/ml-11a/relics.test.ts for pure API).
 * Play the actual seeded run, choose relics using ML-10 shrine controls, and
 * inspect the live game via the existing getOil/getRelics/getRun/getArenaState.
 * No fixture may grant relics, change oil, apply a hit, or calculate damage.
 * Add ONLY under the existing DEV / VITE_TEST_HOOKS=1 gate:
 *
 *   getLightRadius(): number
 *     Native-pixel base lantern radius actually used by the last live render
 *     (not an independent calculation of what the radius ought to be, and
 *     not the outer falloff band or the temporary Dewleech glow).
 *   arrangeRelicTestEncounter(fixture: {
 *     enemies: { kind: EnemyKind; x: number; y: number; health?: number }[];
 *     pollen: { x: number; y: number }[];
 *   }): void
 *     In an active non-shrine room only, replace enemies with fresh real
 *     createEnemy instances at the given native coordinates (optional health
 *     override), replace pollen, clear spore clouds. Do not change position,
 *     facing, oil, relics, world, or exits; normal frame stepping, damage,
 *     collection and rendering still do all gameplay. This isolates the
 *     measured behavior from unrelated randomly placed opponents.
 *
 * A warning on a specific offer has data-testid="shrine-relic-warning" and
 * data-relic-id equal to the warned offer ID. It is visible and contains the
 * DESIGN §5 line "Steady Flame keeps your light wide, so Nightcloak hides you less."
 * Preserve #53: amber warning below the offer button within its card.
 * A plain production build must not register window.__ml at all.
 * Clock remains paused except for advances in 1/60 s frame intervals.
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
import { lightRadiusForOil } from '../src/lighting';
import { generateRun, type EnemyKind, type Floor, type Room, type Run } from '../src/run';

const GLASS = 'glass-wick';
const NIGHT = 'nightcloak';
const STEADY = 'steady-flame';
const BLACK = 'black-glass';
const WARNING = 'Steady Flame keeps your light wide, so Nightcloak hides you less.';
const FRAME_MS = 1000 / 60;
const run = promisify(execFile);

type Point = { x: number; y: number };
type RoomSnapshot = {
  kind: 'room'; floorIndex: number; roomId: string;
  player: Point & { facingX: number; facingY: number };
  enemies: Enemy[]; pollen: PollenMote[];
};
type ArenaSnapshot = RoomSnapshot | { kind: 'warden' } | null;
type Fixture = {
  enemies: (Point & { kind: EnemyKind; health?: number })[];
  pollen: PollenMote[];
};
type Hook = {
  getOil(): number;
  getRelics(): readonly string[];
  getRun(): Run | null;
  getArenaState(): ArenaSnapshot;
  getLightRadius(): number;
  arrangeRelicTestEncounter(fixture: Fixture): void;
};

function seededOffer(floor: Floor): Room {
  const shrine = floor.rooms.find(room => room.id === floor.endRoomId);
  if (shrine?.type !== 'shrine') throw new Error('Missing generated terminal shrine');
  return shrine;
}

// Do not lock down a particular RNG implementation, offer order, or whether
// later-wave IDs appear in the catalogue's actual offer pool.
function seedWithOffers(...ids: string[]): string {
  for (let i = 0; i < 512; i++) {
    const seed = `ml11a-browser-${i}`;
    const world = generateRun(seed);
    if (ids.every((id, floorIndex) => seededOffer(world.floors[floorIndex]).shrineOffers.includes(id))) return seed;
  }
  throw new Error(`No seeded shrine sequence found for ${ids.join(' then ')}`);
}

async function advance(page: Page, frames = 2): Promise<void> {
  await page.clock.runFor(Math.ceil(frames * FRAME_MS));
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

function radius(page: Page): Promise<number> {
  return page.evaluate(() => {
    const hook = (window as unknown as { __ml: Hook }).__ml;
    if (typeof hook.getLightRadius !== 'function') throw new Error('Missing test-only getLightRadius');
    return hook.getLightRadius();
  });
}

async function arrange(page: Page, fixture: Fixture): Promise<void> {
  await page.evaluate(fixture => {
    const hook = (window as unknown as { __ml: Hook }).__ml;
    if (typeof hook.arrangeRelicTestEncounter !== 'function') {
      throw new Error('Missing test-only arrangeRelicTestEncounter');
    }
    hook.arrangeRelicTestEncounter(fixture);
  }, fixture);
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

function routeToShrine(floor: Floor): Room[] {
  const byId = new Map(floor.rooms.map(room => [room.id, room]));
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
  throw new Error('No non-hazard route to terminal shrine');
}

async function reachShrine(page: Page, world: Run, floorIndex: number, withHooks = true): Promise<Room> {
  const route = routeToShrine(world.floors[floorIndex]);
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

function warning(page: Page, id: string) {
  return page.getByTestId('shrine-relic-warning').and(page.locator(`[data-relic-id="${id}"]`));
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

async function spendFlares(page: Page, count: number): Promise<void> {
  const before = await oil(page);
  for (let i = 0; i < count; i++) await page.keyboard.press('KeyE');
  expect(await oil(page)).toBeCloseTo(before - count * 8);
}

function offset(point: Point, dx: number, dy = 0): Point {
  return { x: point.x + dx, y: point.y + dy };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

test('Glass Wick expands the rendered lantern at unchanged oil and adds four drain to a live hit, not a flare', async ({ page }) => {
  const world = await boot(page, seedWithOffers(GLASS));
  await spendFlares(page, 4); // 68 oil, away from either extreme.
  await reachShrine(page, world, 0);
  await advance(page);
  const originalOil = await oil(page);
  const originalRadius = await radius(page);
  expect(originalRadius).toBeCloseTo(lightRadiusForOil(originalOil));
  await takeRelic(page, GLASS);
  await leaveShrine(page, world, 0);
  await arrange(page, { enemies: [], pollen: [] });
  await advance(page);
  expect(await oil(page)).toBe(originalOil);
  expect(await radius(page)).toBeCloseTo(originalRadius * 1.25);

  await advance(page, 38); // empty encounter: expire entry grace before measuring accepted hit
  const { player } = await roomState(page);
  await arrange(page, {
    enemies: [{ kind: 'stinger', ...offset(player, STINGER_TUNING.meleeRadius / 2) }], pollen: [],
  });
  // Stop on the first accepted contact hit rather than imposing a cooldown.
  const budget = Math.ceil(STINGER_TUNING.windupSeconds * 60) + 8;
  for (let i = 0; i < budget && await oil(page) === originalOil; i += 2) await advance(page);
  expect(await oil(page)).toBe(originalOil - 12 - 4);
  await spendFlares(page, 1);
});

test('Steady Flame caps live pollen refills and shrine brightening, and raises the dim render floor', async ({ page }) => {
  const world = await boot(page, seedWithOffers(STEADY));
  await spendFlares(page, 3); // 76 oil; two +4 motes would otherwise reach 84.
  await reachShrine(page, world, 0);
  await takeRelic(page, STEADY);
  expect(await oil(page)).toBe(76);
  await leaveShrine(page, world, 0);
  const { player } = await roomState(page);
  await arrange(page, { enemies: [], pollen: [offset(player, 8), offset(player, -8)] });
  await advance(page);
  expect((await roomState(page)).pollen).toHaveLength(0);
  expect(await oil(page)).toBe(80);

  await spendFlares(page, 1);
  await reachShrine(page, world, 1);
  await expect(page.getByTestId('shrine-brighten')).toBeEnabled();
  await page.getByTestId('shrine-brighten').click();
  expect(await oil(page)).toBe(80);
  expect(await relics(page)).toEqual([STEADY]);
  await leaveShrine(page, world, 1);
  await arrange(page, { enemies: [], pollen: [] });
  await advance(page);
  const brightRadius = await radius(page);
  await spendFlares(page, 7); // 24 oil, below ordinary floor threshold.
  await advance(page);
  const dimRadius = await radius(page);
  expect(dimRadius).toBeGreaterThan(lightRadiusForOil(24));
  expect(dimRadius).toBeLessThan(brightRadius);
  await spendFlares(page, 1);
  await advance(page);
  expect(await radius(page)).toBeCloseTo(dimRadius);
});

async function swingDamage(page: Page): Promise<number> {
  const { player } = await roomState(page);
  // Fresh, durable Stinger in the real facing arc, with no death pollen or
  // incoming hits during the measured swing. Only Space causes the damage.
  const reach = SWING_ARC.reach * 0.8;
  await arrange(page, {
    enemies: [{ kind: 'stinger', health: 100, ...offset(player, reach * player.facingX, reach * player.facingY) }],
    pollen: [],
  });
  const before = (await roomState(page)).enemies[0].health;
  const beforeOil = await oil(page);
  await page.keyboard.press('Space');
  await advance(page);
  const after = await roomState(page);
  expect(after.enemies).toHaveLength(1);
  expect(await oil(page)).toBe(beforeOil);
  return before - after.enemies[0].health;
}

test('Black Glass doubles actual swing damage below 35 but not above it', async ({ page }) => {
  const world = await boot(page, seedWithOffers(BLACK));
  await spendFlares(page, 9);
  expect(await oil(page)).toBe(28);
  const ordinaryDamage = await swingDamage(page);
  expect(ordinaryDamage).toBeGreaterThan(0);
  // Return above the threshold through real pollen collection, so both
  // the dim no-relic control and the bright held-relic control are measured.
  const { player } = await roomState(page);
  await arrange(page, { enemies: [], pollen: [offset(player, 6), offset(player, -6)] });
  await advance(page);
  expect(await oil(page)).toBe(36);
  expect(await swingDamage(page)).toBe(ordinaryDamage);
  await reachShrine(page, world, 0);
  await takeRelic(page, BLACK);
  await leaveShrine(page, world, 0);
  expect(await oil(page)).toBe(36);
  expect(await swingDamage(page)).toBe(ordinaryDamage);
  await spendFlares(page, 1);
  expect(await oil(page)).toBe(28);
  expect(await swingDamage(page)).toBe(ordinaryDamage * 2);
});

test('Nightcloak prevents out-of-radius pursuit and pollen attraction but preserves in-radius behavior', async ({ page }) => {
  const world = await boot(page, seedWithOffers(NIGHT));
  await spendFlares(page, 4);
  const currentRadius = lightRadiusForOil(await oil(page));
  const initial = await roomState(page);
  const outside = (player: Point) => [
    { kind: 'stinger' as const, ...offset(player, currentRadius + 12) },
    { kind: 'sporeling' as const, ...offset(player, -currentRadius - 12) },
  ];
  await arrange(page, { enemies: outside(initial.player), pollen: [] });
  const ordinary = await roomState(page);
  await advance(page, 12);
  const chasing = await roomState(page);
  expect(chasing.enemies).toHaveLength(2);
  for (const enemy of chasing.enemies) {
    const old = ordinary.enemies.find(candidate => candidate.kind === enemy.kind)!;
    expect(distance(enemy, chasing.player)).toBeLessThan(distance(old, ordinary.player));
  }
  await reachShrine(page, world, 0);
  await takeRelic(page, NIGHT);
  await leaveShrine(page, world, 0);
  const { player } = await roomState(page);
  await arrange(page, { enemies: outside(player), pollen: [] });
  const concealed = await roomState(page);
  await advance(page, 12);
  const hidden = await roomState(page);
  expect(await radius(page)).toBeCloseTo(currentRadius);
  expect(hidden.enemies).toHaveLength(2);
  for (const enemy of hidden.enemies) {
    const old = concealed.enemies.find(candidate => candidate.kind === enemy.kind)!;
    expect(distance(enemy, hidden.player)).toBeGreaterThanOrEqual(distance(old, concealed.player) - 1e-6);
  }

  await arrange(page, { enemies: [
    { kind: 'stinger', ...offset(player, (currentRadius + STINGER_TUNING.meleeRadius) / 2) },
    { kind: 'sporeling', ...offset(player, -currentRadius * 0.75) },
  ], pollen: [] });
  const inside = await roomState(page);
  await advance(page, 6);
  const approaching = await roomState(page);
  expect(approaching.enemies).toHaveLength(2);
  for (const enemy of approaching.enemies) {
    const old = inside.enemies.find(candidate => candidate.kind === enemy.kind)!;
    expect(distance(enemy, approaching.player)).toBeLessThan(distance(old, inside.player));
  }

  const outsideMote = offset(player, currentRadius + 20);
  const beforeOil = await oil(page);
  await arrange(page, { enemies: [], pollen: [outsideMote, offset(player, 6)] });
  await advance(page, 12);
  expect(await oil(page)).toBe(beforeOil + 4);
  expect((await roomState(page)).pollen).toEqual([outsideMote]);
});

for (const [held, offered, warns] of [
  [STEADY, NIGHT, true], [NIGHT, STEADY, true],
  [STEADY, BLACK, false], [BLACK, STEADY, false],
] as const) {
  test(`shrine ${warns ? "warns only on" : "does not warn on"} offered ${offered} when ${held} is already held`, async ({ page }) => {
    const world = await boot(page, seedWithOffers(held, offered));
    const first = await reachShrine(page, world, 0);
    for (const id of first.shrineOffers) await expect(warning(page, id)).toBeHidden();
    await expect(page.locator('#ui-layer').getByText(WARNING, { exact: false })).toBeHidden();
    await takeRelic(page, held);
    await leaveShrine(page, world, 0);
    await arrange(page, { enemies: [], pollen: [] });
    await advance(page);
    // Selecting Steady Flame from full oil must enforce the cap, not just
    // limit future refills. The reverse order starts with ordinary full oil.
    expect(await oil(page)).toBe(held === STEADY ? 80 : 100);
    await reachShrine(page, world, 1);
    const target = offer(page, offered);
    await expect(target).toBeEnabled();
    if (warns) {
      const card = page.getByTestId('shrine-card').filter({ has: target });
      const note = card.getByTestId('shrine-relic-warning');
      await expect(note).toHaveCount(1);
      await expect(warning(page, offered)).toBeVisible();
      await expect(note).toHaveText(WARNING);
      await expect(note).toHaveCSS('color', 'rgb(255, 202, 131)');
      const buttonBox = (await target.boundingBox())!;
      const warningBox = (await note.boundingBox())!;
      expect(warningBox.y).toBeGreaterThanOrEqual(buttonBox.y + buttonBox.height - 1);
      await expect(page.getByTestId('shrine-relic-warning')).toHaveCount(1);
    } else {
      // Only the former conflict is forbidden; a simultaneously offered
      // Nightcloak can still legitimately warn when Steady Flame is held.
      await expect(warning(page, offered)).toBeHidden();
    }
    // The warning informs rather than forbids this legitimate combination.
    await takeRelic(page, offered);
    expect(await relics(page)).toEqual([held, offered]);
  });
}

test('plain production bundle has no window.__ml at title, during play, or at the shrine', async ({ page }) => {
  const outDir = await mkdtemp(join(tmpdir(), 'ml11a-production-'));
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
    const seed = 'ml11a-plain';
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
