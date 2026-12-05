/**
 * #53 browser contract — VITE_TEST_HOOKS=1, real controls, fixed 1/60 s sim.
 * Preserve #room-exits, shrine-brighten, shrine-relic (data-relic-id),
 * shrine-relic-warning and shrine-reservoir-pour. New testids under #ui-layer:
 * shrine-card (exactly three, ordered first option then the two relics;
 * each wraps its existing actionable button),
 * shrine-card-title, shrine-card-body, shrine-card-consequence (within card),
 * shrine-status (arrival status, replaced with choice confirmation),
 * shrine-leave-reason (visible explanation while Leave shrine is disabled).
 * The choice buttons remain visible, disabled after resolution; unchosen
 * cards visibly say "Not taken". Exact lock-reason text and grey styling
 * are not specified; the selected card's reason can be the status line.
 *
 * New read-only gated hook:
 *   getShrineChoiceLog(): readonly ShrineChoiceEntry[]
 *   type ShrineChoiceEntry = {
 *     roomId: string; oilBefore: number; oilBand: 'low' | 'mid' | 'high';
 *     choice: 'brighten' | 'move-on' | 'relic'; relicId: string | null;
 *   };
 * Each accepted choice records pre-choice oil once, in order, per run.
 * Snapshot must be detached. No log on rejected/repeated choice or entry.
 * ARETE ambiguity: exact band endpoints, absolute vs cap-relative oil,
 * and persistence/export beyond a run are not ruled on. Named provisional
 * test thresholds MID_OIL_MIN=25, MID_OIL_MAX=70 (absolute, inclusive mid)
 * reflect the stated ~25–70 decision range; confirm before tuning.
 *
 * Reuse the gated leaveShrine(roomId) rewind from ML-09 to return via a
 * previously resolved floor's exit; then re-enter a later resolved shrine
 * via ordinary room buttons. It must preserve live oil/inventory/history.
 * No hook may grant a shrine choice in these tests. Use existing encounter
 * fixture only to isolate movement and the existing Long Chain recovery
 * snapshot to detect an actual swing while a panel button has focus.
 *
 * ARETE ambiguities: exact non-relic confirmation wording, reservoir
 * disabled-reason copy, zero-oil live death vs pure shrine boundary,
 * Steady Flame acquisition above 80 vs "Oil stays at X" copy, and wording
 * for relics with conditional effects (use DESIGN §5 as written).
 * No art dimensions, pixel colors, or animation durations are prescribed.
 */
import { finishRoomFade } from './room-transition';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { createArena } from '../src/arena';
import { MAX_OIL } from '../src/player';
import { generateRun, type Floor, type Room, type Run } from '../src/run';

const FRAME_MS = 1000 / 60;
const MID_OIL_MIN = 25;
const MID_OIL_MAX = 70;
const STEADY = 'steady-flame';
const GLASS = 'glass-wick';
const EMBER = 'ember-trail';
const LONG = 'long-chain';
const POLLEN = 'pollen-chorus';
type Point = { x: number; y: number };
type Arena = {
  kind: 'room'; floorIndex: number; roomId: string; player: Point;
  exits: (Point & { radius: number; destinationRoomId: string | null })[];
} | { kind: 'warden' } | null;
type ShrineChoiceEntry = {
  roomId: string; oilBefore: number; oilBand: 'low' | 'mid' | 'high';
  choice: 'brighten' | 'move-on' | 'relic'; relicId: string | null;
};
type Hook = {
  getRun(): Run | null; getOil(): number; getRelics(): readonly string[];
  getArenaState(): Arena; getShrineChoiceLog(): readonly ShrineChoiceEntry[];
  leaveShrine(roomId: string): boolean;
  arrangeRelicTestEncounter(fixture: { enemies: []; pollen: []; dewdrops: [] }): void;
  getRelicState(): { swingRecoveryRemaining: number };
};
const REPLAY_SEED = 'shrine-rework-replay';
const ui = (page: Page) => page.locator('#ui-layer');
const exits = (page: Page) => ui(page).locator('#room-exits');
const first = (page: Page) => ui(page).getByTestId('shrine-brighten');
const relics = (page: Page) => ui(page).getByTestId('shrine-relic');
const offer = (page: Page, id: string) => relics(page).and(page.locator(`[data-relic-id="${id}"]`));
const cards = (page: Page) => ui(page).getByTestId('shrine-card');
const status = (page: Page) => ui(page).getByTestId('shrine-status');
const leave = (page: Page) => exits(page).getByRole('button', { name: 'Leave shrine', exact: true });

function terminal(floor: Floor): Room {
  const room = floor.rooms.find(r => r.id === floor.endRoomId);
  if (room?.type !== 'shrine') throw new Error('No terminal shrine');
  return room;
}

function seedWith(...ids: string[]): string {
  for (let i = 0; i < 1024; i++) {
    const seed = `shrine-rework-${i}`;
    if (ids.every((id, index) => terminal(generateRun(seed).floors[index]).shrineOffers.includes(id))) return seed;
  }
  throw new Error('No seed with offers ' + ids.join(', '));
}

async function tick(page: Page, frames = 1): Promise<void> {
  await page.clock.runFor(Math.ceil(frames * FRAME_MS));
}

function oil(page: Page) {
  return page.evaluate(() => (window as unknown as { __ml: Hook }).__ml.getOil());
}
function held(page: Page) {
  return page.evaluate(() => (window as unknown as { __ml: Hook }).__ml.getRelics());
}
function arena(page: Page) {
  return page.evaluate(() => (window as unknown as { __ml: Hook }).__ml.getArenaState());
}
function log(page: Page) {
  return page.evaluate(() => (window as unknown as { __ml: Hook }).__ml.getShrineChoiceLog());
}
function entry(room: Room, oilBefore: number, choice: ShrineChoiceEntry['choice'], relicId: string | null = null): ShrineChoiceEntry {
  return { roomId: room.id, oilBefore, oilBand: oilBefore < MID_OIL_MIN ? 'low' : oilBefore <= MID_OIL_MAX ? 'mid' : 'high', choice, relicId };
}

async function boot(page: Page, seed = REPLAY_SEED): Promise<Run> {
  const time = new Date();
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 1000));
  await page.goto('/');
  await ui(page).getByTestId('seed-input').fill(seed);
  await ui(page).getByTestId('start-run').click();
  await expect(ui(page).getByTestId('title-screen')).toBeHidden();
  await finishRoomFade(page);
  const world = await page.evaluate(() => (window as unknown as { __ml: Hook }).__ml.getRun());
  expect(world).toEqual(generateRun(seed));
  expect(await oil(page)).toBe(MAX_OIL);
  expect(await held(page)).toEqual([]);
  return world!;
}

function route(floor: Floor): Room[] {
  const queue = [[floor.rooms.find(r => r.id === floor.startRoomId)!]];
  while (queue.length) {
    const path = queue.shift()!;
    const last = path.at(-1)!;
    if (last.id === floor.endRoomId) return path;
    for (const id of last.exits) {
      const next = floor.rooms.find(r => r.id === id);
      if (next && next.type !== 'hazard' && !path.includes(next)) queue.push([...path, next]);
    }
  }
  throw new Error('No non-hazard route to shrine');
}

async function activate(page: Page, button: Locator, key: 'Enter' | 'Space') {
  await expect(button).toBeEnabled();
  await button.focus();
  await expect(button).toBeFocused();
  await page.keyboard.press(key);
}

async function reach(page: Page, world: Run, floorIndex: number, key?: 'Enter' | 'Space'): Promise<Room> {
  const path = route(world.floors[floorIndex]);
  for (const [index, room] of path.entries()) {
    expect(await arena(page)).toMatchObject({ kind: 'room', floorIndex, roomId: room.id });
    if (index + 1 < path.length) {
      const control = exits(page).getByRole('button', { name: `Exit ${room.exits.indexOf(path[index + 1].id) + 1}`, exact: true });
      if (key) await activate(page, control, key);
      else await control.click();
      await finishRoomFade(page);
    }
  }
  return path.at(-1)!;
}

async function spend(page: Page, count: number) {
  const before = await oil(page);
  await page.locator('#game-canvas').focus();
  for (let i = 0; i < count; i++) await page.keyboard.press('KeyE');
  expect(await oil(page)).toBe(before - count * 8);
}
async function emptyEncounter(page: Page) {
  await page.evaluate(() => (window as unknown as { __ml: Hook }).__ml.arrangeRelicTestEncounter({
    enemies: [], pollen: [], dewdrops: [],
  }));
}
async function assertFirstCard(page: Page, at: number, cap: number) {
  const card = cards(page).first();
  await expect(card.getByTestId('shrine-brighten')).toBeVisible();
  await expect(card.getByTestId('shrine-brighten')).toBeEnabled();
  for (const part of ['title', 'body', 'consequence']) await expect(card.getByTestId(`shrine-card-${part}`)).toBeVisible();
  await expect(card.getByTestId('shrine-card-title')).toHaveText(at === cap ? 'Move on' : 'Brighten');
  await expect(card.getByTestId('shrine-card-body')).toHaveText(at === cap ? 'Your light is already full.' : 'Refill your light to full.');
  await expect(card.getByTestId('shrine-card-consequence')).toHaveText(at === cap ? 'Take nothing.' : `Oil ${at} → ${cap} (+${cap - at}). No relic.`);
  await expect(first(page)).toHaveAccessibleName(at === cap ? /Move on.*take nothing/i : /Brighten/i);
}
async function assertLocked(page: Page) {
  await expect(leave(page)).toBeVisible();
  await expect(leave(page)).toBeDisabled();
  await expect(ui(page).getByTestId('shrine-leave-reason')).toBeVisible();
  await expect(ui(page).getByTestId('shrine-leave-reason')).toHaveText(/choos|choice|pick|select|take|resolv/i);
}
async function assertResolved(page: Page, taken: number) {
  await expect(cards(page)).toHaveCount(3);
  for (const [index, button] of [first(page), relics(page).nth(0), relics(page).nth(1)].entries()) {
    await expect(button).toBeVisible();
    await expect(button).toBeDisabled();
    if (index !== taken) await expect(cards(page).nth(index).getByText('Not taken', { exact: true })).toBeVisible();
    else await expect(cards(page).nth(index)).not.toContainText('Not taken');
  }
  await expect(status(page)).toBeVisible();
  await expect(status(page)).toHaveText(/\S/);
  await expect(leave(page)).toBeEnabled();
}

test('20 oil brightens to 100 with no award, and the choice locks', async ({ page }) => {
  const world = await boot(page);
  await spend(page, 10);
  const room = await reach(page, world, 0);
  expect(await oil(page)).toBe(20);
  await expect(first(page)).toBeEnabled();
  await first(page).click();
  await tick(page, 2);
  expect(await arena(page)).toMatchObject({ roomId: room.id });
  expect(await oil(page)).toBe(100);
  expect(await held(page)).toEqual([]);
  await assertResolved(page, 0);
  expect(await log(page)).toEqual([entry(room, 20, 'brighten')]);
});

test('Steady Flame allows low-oil brighten to 80, then Move on at exactly 80', async ({ page }) => {
  const world = await boot(page, seedWith(STEADY));
  await spend(page, 3);
  await reach(page, world, 0);
  await offer(page, STEADY).click();
  await leave(page).click();
  await finishRoomFade(page);
  await spend(page, 7); // 76 - 56 = 20.
  const second = await reach(page, world, 1);
  await assertFirstCard(page, 20, 80);
  await first(page).click();
  expect(await oil(page)).toBe(80);
  expect(await held(page)).toEqual([STEADY]);
  await leave(page).click();
  await finishRoomFade(page);
  const third = await reach(page, world, 2);
  await assertFirstCard(page, 80, 80);
  await first(page).click();
  await assertResolved(page, 0);
  expect(await oil(page)).toBe(80);
  expect(await held(page)).toEqual([STEADY]);
  expect(await log(page)).toEqual([
    entry(terminal(world.floors[0]), 76, 'relic', STEADY),
    entry(second, 20, 'brighten'), entry(third, 80, 'move-on'),
  ]);
  await leave(page).click();
  await finishRoomFade(page);
  expect(await arena(page)).toEqual({ kind: 'warden' });
});

test('at full oil Move on takes nothing, resolves, and unlocks Leave shrine', async ({ page }) => {
  const world = await boot(page);
  const room = await reach(page, world, 0);
  await assertFirstCard(page, 100, 100);
  await assertLocked(page);
  await first(page).click();
  await assertResolved(page, 0);
  expect(await oil(page)).toBe(100);
  expect(await held(page)).toEqual([]);
  expect(await log(page)).toEqual([entry(room, 100, 'move-on')]);
  await leave(page).click();
  await finishRoomFade(page);
  expect(await arena(page)).toMatchObject({ roomId: world.floors[1].startRoomId });
});

test('Leave shrine is visibly locked with a reason until a choice', async ({ page }) => {
  const world = await boot(page);
  const room = await reach(page, world, 0);
  await assertLocked(page);
  // Real pointer interaction, not an invocation of a private callback.
  await leave(page).click({ force: true });
  expect(await arena(page)).toMatchObject({ roomId: room.id });
  await first(page).click();
  await expect(leave(page)).toBeEnabled();
  await leave(page).click();
  await finishRoomFade(page);
  expect(await arena(page)).toMatchObject({ roomId: world.floors[1].startRoomId });
});

test('walking into the actual shrine exit cannot leave before a choice, but can afterwards', async ({ page }) => {
  const world = await boot(page);
  const room = await reach(page, world, 0);
  const initial = await arena(page);
  if (initial?.kind !== 'room') throw new Error('Not in a shrine');
  // A locked exit may be omitted from the live active zones. In that case
  // use the same room arena builder's geometry, not an invented coordinate.
  const destination = world.floors[1].startRoomId;
  const exit = initial.exits.find(e => e.destinationRoomId === destination)
    ?? createArena(room).exits.find(e => e.destinationRoomId === destination)!;
  expect(exit).toBeDefined();
  // Test the zone independently of the Leave button. Steer toward its live
  // coordinates, not a fixed placeholder spawn/door position.
  async function walkToExit() {
    await page.locator('#game-canvas').focus();
    for (let n = 0; n < 360; n++) {
      const state = await arena(page);
      if (state?.kind !== 'room' || state.roomId !== room.id) return;
      const dx = exit.x - state.player.x, dy = exit.y - state.player.y;
      if (Math.hypot(dx, dy) <= exit.radius / 2) { await tick(page, 2); return; }
      const key = Math.abs(dx) >= Math.abs(dy)
        ? (dx > 0 ? 'ArrowRight' : 'ArrowLeft')
        : (dy > 0 ? 'ArrowDown' : 'ArrowUp');
      await page.keyboard.down(key);
      try { await tick(page, Math.hypot(dx, dy) > 24 ? 6 : 1); }
      finally { await page.keyboard.up(key); }
    }
    throw new Error('Could not walk to shrine exit zone');
  }
  await walkToExit();
  const blocked = await arena(page);
  expect(blocked).toMatchObject({ roomId: room.id });
  if (blocked?.kind !== 'room') throw new Error('Expected shrine room');
  expect(Math.hypot(blocked.player.x - exit.x, blocked.player.y - exit.y)).toBeLessThanOrEqual(exit.radius);
  await assertLocked(page);
  await first(page).click();
  await walkToExit();
  await finishRoomFade(page);
  expect(await arena(page)).toMatchObject({ roomId: world.floors[1].startRoomId });
});

test('three ordered cards preview oil 38 and one held relic; Glass Wick confirmation disables alternatives', async ({ page }) => {
  const world = await boot(page, seedWith(EMBER, GLASS));
  await reach(page, world, 0);
  await offer(page, EMBER).click();
  await leave(page).click();
  await finishRoomFade(page);
  // Make exactly 38 through real actions: 7 flares and 3 Ember Trail dashes.
  await emptyEncounter(page);
  await spend(page, 7);
  for (let i = 0; i < 3; i++) {
    await page.keyboard.down('ArrowLeft');
    await page.keyboard.press('ShiftLeft');
    await tick(page, 12);
    await page.keyboard.up('ArrowLeft');
  }
  expect(await oil(page)).toBe(38);
  const room = await reach(page, world, 1);
  await expect(ui(page).getByText('Bloom shrine: choose one', { exact: true })).toBeVisible();
  await expect(status(page)).toHaveText('Oil 38 · Relics 1/3');
  await assertLocked(page);
  await expect(cards(page)).toHaveCount(3);
  await assertFirstCard(page, 38, 100);
  const boxes = await Promise.all((await cards(page).all()).map(card => card.boundingBox()));
  expect(boxes.every(Boolean)).toBe(true);
  for (let i = 1; i < boxes.length; i++) {
    const previous = boxes[i - 1]!, next = boxes[i]!;
    expect(next.x).toBeGreaterThanOrEqual(previous.x + previous.width - 1);
    expect(Math.abs(next.y - previous.y)).toBeLessThanOrEqual(2);
  }
  await expect(relics(page)).toHaveCount(2);
  for (const index of [0, 1]) {
    const card = cards(page).nth(index + 1);
    await expect(card.getByTestId('shrine-relic')).toBeEnabled();
    await expect(card.getByTestId('shrine-relic')).toHaveAttribute('data-relic-id', (await relics(page).nth(index).getAttribute('data-relic-id'))!);
    await expect(card.getByTestId('shrine-card-consequence')).toHaveText('Oil stays at 38.');
  }
  const glassIndex = await relics(page).nth(0).getAttribute('data-relic-id') === GLASS ? 1 : 2;
  await offer(page, GLASS).click();
  expect(await oil(page)).toBe(38);
  expect(await held(page)).toEqual([EMBER, GLASS]);
  await expect(status(page)).toHaveText('You took Glass Wick.');
  await assertResolved(page, glassIndex);
  expect(await log(page)).toEqual([entry(terminal(world.floors[0]), 100, 'relic', EMBER), entry(room, 38, 'relic', GLASS)]);
});

const EFFECTS = [
  ['glass-wick', 'Glass Wick', 'The light radius is 25% bigger at the same oil, but each hit drains 4 more oil.'],
  ['ember-trail', 'Ember Trail', 'Dashing leaves a burning line for 2 s that damages enemies; each dash costs 2 oil.'],
  ['nightcloak', 'Nightcloak', "Stingers and Sporelings outside your radius don't chase you, but pollen only flies to you from within half your radius (walk onto the rest)."],
  ['dew-reservoir', 'Dew Reservoir', "Store up to 20 oil that can't be drained by hits; you can pour it back at any shrine."],
  ['long-chain', 'Long Chain', 'The swing reaches 50% further, but recovers 0.15 s slower.'],
  ['steady-flame', 'Steady Flame', 'The light floor rises (minimum radius about 25%); oil above 80 is capped at 80.'],
  ['moth-dust', 'Moth Dust', 'A flare leaves a glowing decoy for 3 s that draws enemies; the flare costs 3 more oil.'],
  ['black-glass', 'Black Glass', 'Damage dealt while your oil is below 35 is doubled.'],
  ['petal-shield', 'Petal Shield', 'Once per room, the first hit is absorbed; if you hold Dew Reservoir, it drains the stored oil instead.'],
  ['pollen-chorus', 'Pollen Chorus', 'Killed enemies drop +2 pollen, but Dewdrops restore 10 instead of 20.'],
] as const;
for (const [id, name, effect] of EFFECTS) {
  test(`the ${name} card displays its DESIGN §5 effect and oil consequence`, async ({ page }) => {
    const world = await boot(page, seedWith(id));
    await spend(page, 4);
    await reach(page, world, 0);
    await expect(offer(page, id)).toBeVisible();
    const target = cards(page).filter({ has: page.getByTestId('shrine-relic').and(page.locator(`[data-relic-id="${id}"]`)) });
    await expect(target).toHaveCount(1);
    for (const part of ['title', 'body', 'consequence']) await expect(target.getByTestId(`shrine-card-${part}`)).toBeVisible();
    await expect(target.getByTestId('shrine-card-title')).toHaveText(name);
    await expect(target.getByTestId('shrine-card-body')).toHaveText(effect);
    await expect(target.getByTestId('shrine-card-consequence')).toHaveText('Oil stays at 68.');
  });
}

for (const key of ['Enter', 'Space'] as const) {
  test(`${key} activates focused exit, first-option, both relic and Leave shrine buttons`, async ({ page }) => {
    const world = await boot(page);
    await spend(page, 4);
    for (let index = 0; index < 3; index++) {
      const room = await reach(page, world, index, key);
      const before = await held(page);
      if (index === 0) {
        await activate(page, first(page), key);
        expect(await oil(page)).toBe(100);
        expect(await held(page)).toEqual(before);
      } else {
        const button = relics(page).nth(index - 1);
        const id = await button.getAttribute('data-relic-id');
        await activate(page, button, key);
        expect(await held(page)).toEqual([...before, id]);
      }
      expect(await arena(page)).toMatchObject({ roomId: room.id });
      await activate(page, leave(page), key);
      await finishRoomFade(page);
    }
    expect(await arena(page)).toEqual({ kind: 'warden' });
  });
}

for (const pick of [0, 1]) {
  test(`Space held on panel buttons (relic ${pick + 1}) natively activates without swinging the lantern`, async ({ page }) => {
    const world = await boot(page, seedWith(LONG));
    await reach(page, world, 0);
    await offer(page, LONG).click();
    await leave(page).click();
    await finishRoomFade(page);
    await emptyEncounter(page);
    const recovery = () => page.evaluate(() => (window as unknown as { __ml: Hook }).__ml.getRelicState().swingRecoveryRemaining);
    // Positive control: a real canvas Space produces Long Chain's recovery.
    await page.locator('#game-canvas').focus();
    await page.keyboard.press('Space');
    await tick(page, 2);
    expect(await recovery()).toBeGreaterThan(0);
    await tick(page, 12);
    expect(await recovery()).toBe(0);

    async function spaceOn(button: Locator) {
      await button.focus();
      await expect(button).toBeFocused();
      await page.keyboard.down('Space');
      try { await tick(page, 2); expect(await recovery()).toBe(0); }
      finally { await page.keyboard.up('Space'); }
      await tick(page, 2);
      expect(await recovery()).toBe(0);
    }
    const path = route(world.floors[1]);
    for (const [index, room] of path.entries()) {
      expect(await arena(page)).toMatchObject({ roomId: room.id });
      if (index + 1 < path.length) {
        await emptyEncounter(page);
        await spaceOn(exits(page).getByRole('button', { name: `Exit ${room.exits.indexOf(path[index + 1].id) + 1}`, exact: true }));
        await finishRoomFade(page);
      }
    }
    await spaceOn(first(page));
    await expect(leave(page)).toBeEnabled();
    await spaceOn(leave(page));
    await finishRoomFade(page);
    expect(await arena(page)).toMatchObject({ roomId: world.floors[2].startRoomId });
    // Verify the same suppression on an actual relic button (both positions
    // across the parameterized runs), not just the first option.
    await reach(page, world, 2);
    const selected = relics(page).nth(pick);
    const id = await selected.getAttribute('data-relic-id');
    await spaceOn(selected);
    expect(await held(page)).toEqual([LONG, id]);
  });
}

test('a real re-entry after gated rewind cannot award a second relic or refill again', async ({ page }) => {
  const world = await boot(page, seedWith(EMBER, GLASS));
  const firstRoom = await reach(page, world, 0);
  await first(page).click();
  await leave(page).click();
  await finishRoomFade(page);
  await spend(page, 4);
  const secondRoom = await reach(page, world, 1);
  await offer(page, GLASS).click();
  await leave(page).click();
  await finishRoomFade(page);
  await spend(page, 2);
  const thirdRoom = await reach(page, world, 2);
  await first(page).click();
  expect(await oil(page)).toBe(100);
  expect(await held(page)).toEqual([GLASS]);

  // The existing test-only hook moves through the first shrine's exit.
  // Later shrine entries and all choices use the ordinary live controls.
  await page.evaluate(id => (window as unknown as { __ml: Hook }).__ml.leaveShrine(id), firstRoom.id);
  await finishRoomFade(page);
  expect(await arena(page)).toMatchObject({ roomId: world.floors[1].startRoomId });
  await spend(page, 2);
  await reach(page, world, 1);
  expect(await arena(page)).toMatchObject({ roomId: secondRoom.id });
  await expect(leave(page)).toBeEnabled();
  for (const button of [first(page), ...await relics(page).all()]) {
    if (await button.isVisible()) await expect(button).toBeDisabled();
  }
  expect(await oil(page)).toBe(84);
  expect(await held(page)).toEqual([GLASS]);
  await leave(page).click();
  await finishRoomFade(page);
  await reach(page, world, 2);
  expect(await arena(page)).toMatchObject({ roomId: thirdRoom.id });
  await expect(leave(page)).toBeEnabled();
  for (const button of [first(page), ...await relics(page).all()]) {
    if (await button.isVisible()) await expect(button).toBeDisabled();
  }
  expect(await oil(page)).toBe(84);
  expect(await held(page)).toEqual([GLASS]);
});

test('choice log uses arrival oil bands, survives rewind without another pick and resets on a new run', async ({ page }) => {
  const world = await boot(page, seedWith(GLASS, POLLEN));
  expect(await log(page)).toEqual([]);
  await spend(page, 2); // high 84
  const firstRoom = await reach(page, world, 0);
  await offer(page, GLASS).click();
  await leave(page).click();
  await finishRoomFade(page);
  await spend(page, 5); // mid 44
  const secondRoom = await reach(page, world, 1);
  await offer(page, POLLEN).click();
  await leave(page).click();
  await finishRoomFade(page);
  await spend(page, 3); // low 20
  const thirdRoom = await reach(page, world, 2);
  await first(page).click();
  const expected = [entry(firstRoom, 84, 'relic', GLASS), entry(secondRoom, 44, 'relic', POLLEN), entry(thirdRoom, 20, 'brighten')];
  expect(await oil(page)).toBe(100); // Pollen Chorus has no brighten surcharge.
  expect(await log(page)).toEqual(expected);
  // A detached read-only snapshot cannot modify the live log.
  await page.evaluate(() => {
    const snapshot = (window as unknown as { __ml: Hook }).__ml.getShrineChoiceLog();
    try { (snapshot[0] as ShrineChoiceEntry).oilBefore = -1; } catch { /* frozen snapshot is also valid */ }
    try { (snapshot as ShrineChoiceEntry[]).pop(); } catch { /* likewise */ }
  });
  expect(await log(page)).toEqual(expected);
  // Rewind to the first resolved shrine's exit and traverse floor two again.
  await page.evaluate(id => (window as unknown as { __ml: Hook }).__ml.leaveShrine(id), firstRoom.id);
  await finishRoomFade(page);
  expect(await arena(page)).toMatchObject({ roomId: world.floors[1].startRoomId });
  await spend(page, 2);
  await reach(page, world, 1);
  await expect(status(page)).toHaveText('You took Pollen Chorus.');
  for (const button of [first(page), ...await relics(page).all()]) {
    // Resolved re-entry can never present an enabled second choice.
    if (await button.isVisible()) await expect(button).toBeDisabled();
  }
  await expect(leave(page)).toBeEnabled();
  expect(await oil(page)).toBe(84);
  expect(await held(page)).toEqual([GLASS, POLLEN]);
  expect(await log(page)).toEqual(expected);
  await leave(page).click();
  await finishRoomFade(page);
  await reach(page, world, 2);
  await expect(leave(page)).toBeEnabled();
  await expect(first(page)).toBeDisabled();
  expect(await oil(page)).toBe(84); // original refill is not reapplied.
  expect(await log(page)).toEqual(expected);

  // Same-document death/restart, rather than a reload clearing module state.
  await spend(page, 10);
  await page.keyboard.press('KeyE');
  await tick(page, 60);
  await expect(ui(page).getByTestId('summary-screen')).toBeVisible();
  await ui(page).getByTestId('restart-run').click();
  await expect(ui(page).getByTestId('summary-screen')).toBeHidden();
  expect(await oil(page)).toBe(100);
  expect(await held(page)).toEqual([]);
  expect(await log(page)).toEqual([]);
  const next = await page.evaluate(() => (window as unknown as { __ml: Hook }).__ml.getRun());
  expect(next).not.toBeNull();
  const fresh = await reach(page, next!, 0);
  await expect(first(page)).toBeEnabled();
  await first(page).click();
  expect(await log(page)).toEqual([entry(fresh, 100, 'move-on')]);
});
