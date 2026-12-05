/**
 * C2 (#63), final D3 (#70) / DESIGN §7a. See tests/c2-gamepad/gamepad.test.ts
 * for the pure API and standard.ts for the single shared named mapping:
 * left stick/D-pad move, X/RT swing, A/LT dash, RB/Y flare, Menu pause edge,
 * A confirm, X same seed; B is NOT dash. Right stick and other buttons unbound.
 *
 * New gated read-only seam: window.__ml.getInputState():
 *   { lastDevice: 'keyboard' | 'gamepad' | null; swingCount: number }
 * (lastDevice unset/undefined initially also accepted). swingCount counts
 * actual executed swings (not queued/requested edges), zero at run start.
 * Base swing recovery is zero, so the existing recovery timer cannot observe
 * an ordinary swing. Existing getArenaState().player, getOil(), getRun(), getRoomFeedback(),
 *   getShrineChoiceLog(), and encounter fixture observe actual simulation.
 * Summary retains restart-run and exposes a same-seed button (proposed
 * data-testid="replay-seed"). No prompt/glyph changes in C2.
 *
 * Ambiguities: C2 did not prescribe title directional layout; C3 now
 * focuses the title primary on load. Test reachability; seed field may
 * receive focus but typing is keyboard-only.
 * A on the summary's replay button vs unconditional new seed is not asserted:
 * X shortcut and A on the primary are tested. C7 owns pause/auto-pause UI,
 * not these tests. The fade itself pauses simulation; one-shot edges sampled
 * during it must be discarded. Shrine initial focus/automatic focus after a
 * choice are not prescribed. Debug Exit N controls are used only as fixture
 * shortcuts in a separate shrine-open latch test, via DOM activation (not
 * pointer/keyboard input). The cold acceptance flow enters doors physically.
 * Pixel probe in plain production measures existing placeholder art, not a
 * new visual requirement. Physical hardware is not covered.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, test, type Page, type Locator } from '@playwright/test';
import { preview, type PreviewServer } from 'vite';
import { AXIS, BUTTON, FIRST_REPEAT_MS, NAV_THRESHOLD, NEXT_REPEAT_MS } from '../tests/c2-gamepad/standard';
import { finishRoomFade } from './room-transition';

type MockPad = {
  axes: number[];
  buttons: GamepadButton[];
  connect(): void;
  disconnect(): void;
  polls: number;
};
type Device = 'keyboard' | 'gamepad' | null | undefined;
type TestWindow = Window & {
  c2Pad: MockPad;
  __ml: NonNullable<Window['__ml']> & { getInputState(): { lastDevice?: Device; swingCount: number } };
};
const FRAME = 17;
const TAP = 2 * FRAME;
const OIL = 100;

async function load(page: Page, { url = '/', connected = true } = {}) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(({ connected }) => {
    const axes = [0, 0, 0, 0];
    const buttons = Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false }));
    // Keep the SAME objects between polls, like an updating browser device.
    // A previous-frame reference alone is insufficient for edge detection.
    const pad = { id: 'C2 mock Xbox controller', index: 1, connected, mapping: 'standard',
      timestamp: 0, axes, buttons } as Gamepad;
    const emit = (type: string) => {
      // GamepadEvent's constructor requires a native Gamepad; mock object
      // carries the equivalent public event payload without modifying game code.
      const event = new Event(type);
      Object.defineProperty(event, 'gamepad', { value: pad });
      window.dispatchEvent(event);
    };
    const controller: MockPad = {
      axes, buttons, polls: 0,
      connect() { pad.connected = true; emit('gamepadconnected'); },
      disconnect() { pad.connected = false; emit('gamepaddisconnected'); },
    };
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => {
        controller.polls++;
        return [null, pad.connected ? pad : null, null, null];
      },
    });
    (window as TestWindow).c2Pad = controller;
    // After listeners have been installed by the module; getGamepads is
    // available even before this notification, from the first cold frame.
    window.addEventListener('load', () => { if (pad.connected) emit('gamepadconnected'); }, { once: true });
  }, { connected });
  const time = new Date();
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 1000));
  expect((await page.goto(url))?.ok()).toBe(true);
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await page.clock.runFor(50);
  return errors;
}

async function button(page: Page, index: number, value: number) {
  await page.evaluate(({ index, value }) => {
    Object.assign((window as TestWindow).c2Pad.buttons[index], {
      value, pressed: value === 1, touched: value > 0,
    });
  }, { index, value });
}
async function stick(page: Page, x: number, y: number, right = false) {
  await page.evaluate(({ x, y, xIndex, yIndex }) => {
    const axes = (window as TestWindow).c2Pad.axes;
    axes[xIndex] = x; axes[yIndex] = y;
  }, { x, y, xIndex: right ? AXIS.RIGHT_X : AXIS.LEFT_X, yIndex: right ? AXIS.RIGHT_Y : AXIS.LEFT_Y });
}
async function tap(page: Page, index: number, value = 1) {
  await button(page, index, value);
  await page.clock.runFor(TAP);
  await button(page, index, 0);
  await page.clock.runFor(TAP);
}
async function stickHold(page: Page, x: number, y: number, ms: number) {
  await stick(page, x, y);
  await page.clock.runFor(ms);
  await stick(page, 0, 0);
  await page.clock.runFor(TAP);
}
const oil = (page: Page) => page.evaluate(() => window.__ml!.getOil());
const seed = (page: Page) => page.evaluate(() => window.__ml!.getRun()?.seed ?? null);
const swing = (page: Page) => page.evaluate(() => (window as TestWindow).__ml.getInputState().swingCount);
const device = (page: Page) => page.evaluate(() => (window as TestWindow).__ml.getInputState().lastDevice);
const polls = (page: Page) => page.evaluate(() => (window as TestWindow).c2Pad.polls);
async function room(page: Page) {
  const state = await page.evaluate(() => window.__ml!.getArenaState());
  if (state?.kind !== 'room') throw Error('Expected active room');
  return state;
}
const player = async (page: Page) => (await room(page)).player;
async function emptyRoom(page: Page) {
  await page.evaluate(() => window.__ml!.arrangeRelicTestEncounter({ enemies: [], pollen: [], dewdrops: [] }));
}
async function startPad(page: Page) {
  await tap(page, BUTTON.A);
  await expect(page.getByTestId('title-screen')).toBeHidden({ timeout: 1200 });
  await finishRoomFade(page);
  await emptyRoom(page);
  expect(await seed(page)).toMatch(/\S/);
}
// Independent regression setup: bypass the new title binding so errors in it
// cannot mask failures in play, fade, disconnect, or last-device handling.
async function startKeyboard(page: Page) {
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('title-screen')).toBeHidden();
  await finishRoomFade(page);
  await emptyRoom(page);
}
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

async function noAction(page: Page, duration = 250) {
  const before = await player(page);
  const beforeOil = await oil(page);
  const beforeSwing = await swing(page);
  await page.clock.runFor(duration);
  expect.soft(await player(page)).toEqual(before);
  expect.soft(await oil(page)).toBe(beforeOil);
  expect.soft(await swing(page)).toBe(beforeSwing);
}

async function reachFocus(page: Page, target: Locator) {
  // Explore directions on the actual DOM rather than injecting focus or
  // prescribing wrap/ordering for the existing title and summary layouts.
  for (let round = 0; round < 3; round++) {
    for (const direction of [BUTTON.UP, BUTTON.RIGHT, BUTTON.DOWN, BUTTON.LEFT]) {
      for (let step = 0; step < 3; step++) {
        if (await target.evaluate(el => document.activeElement === el)) return;
        await tap(page, direction);
      }
    }
  }
  await expect(target).toBeFocused({ timeout: 1000 });
}

async function travelToShrine(page: Page) {
  // Follow the actual graph's first exit; the existing encounter fixture
  // removes combat randomness, but no DOM button or teleport advances rooms.
  const firstFloor = (await page.evaluate(() => window.__ml!.getRun()!)).floors[0];
  for (let i = 0; i < firstFloor.rooms.length; i++) {
    const state = await room(page);
    if (state.roomId === firstFloor.endRoomId) return;
    await emptyRoom(page);
    const door = state.exits[0];
    expect(door).toBeDefined();
    const dy = door.y - state.player.y;
    if (Math.abs(dy) > 2) await stickHold(page, 0, Math.sign(dy), Math.round(Math.abs(dy) / 75 * 1000));
    // Stop polling movement as soon as the next room is reached.
    await stick(page, 1, 0);
    for (let n = 0; n < 40 && (await room(page)).roomId === state.roomId; n++) {
      await page.clock.runFor(100);
    }
    await stick(page, 0, 0);
    expect((await room(page)).roomId, 'pad reaches the physical door').toBe(door.destinationRoomId);
    await finishRoomFade(page);
  }
  throw Error('Did not reach the first shrine');
}
async function debugToShrineApproach(page: Page) {
  const floor = (await page.evaluate(() => window.__ml!.getRun()!)).floors[0];
  for (let n = 0; n < floor.rooms.length; n++) {
    const state = await room(page);
    const last = state.exits.findIndex(exit => exit.destinationRoomId === floor.endRoomId);
    if (last >= 0) {
      await emptyRoom(page);
      return page.getByRole('button', { name: 'Exit ' + (last + 1), exact: true });
    }
    await page.getByRole('button', { name: 'Exit 1', exact: true }).evaluate((el: HTMLButtonElement) => el.click());
    await finishRoomFade(page);
  }
  throw Error('No shrine approach found');
}
async function killWithPad(page: Page) {
  await emptyRoom(page);
  for (let i = 0; i < 20 && await oil(page) > 0; i++) await tap(page, BUTTON.RB);
  expect(await oil(page)).toBe(0);
  await page.clock.runFor(350);
  await expect(page.getByTestId('summary-screen')).toBeVisible({ timeout: 1200 });
}

test('cold pad-only acceptance: start, move, dash, swing, flare, shrine choice/leave, death and random restart', async ({ page }) => {
  const errors = await load(page);
  const initial = await page.getByTestId('seed-input').inputValue();
  await startPad(page);
  const original = await seed(page);
  expect(original).not.toBe(initial);
  expect(await device(page)).toBe('gamepad');
  const before = await player(page);
  await stickHold(page, .8, 0, 200);
  expect((await player(page)).x - before.x).toBeGreaterThan(10);
  const afterStick = await player(page);
  await button(page, BUTTON.DOWN, 1);
  await page.clock.runFor(200);
  await button(page, BUTTON.DOWN, 0);
  await page.clock.runFor(TAP);
  expect((await player(page)).y - afterStick.y).toBeGreaterThan(10);
  const beforeDash = await player(page);
  await tap(page, BUTTON.A);
  expect(distance(await player(page), beforeDash)).toBeGreaterThan(9);
  await page.clock.runFor(200);
  const facing = await player(page);
  await page.evaluate(p => window.__ml!.arrangeRelicTestEncounter({
    enemies: [{ kind: 'stinger', x: p.x + p.facingX * 20, y: p.y + p.facingY * 20, health: 100 }],
    pollen: [], dewdrops: [],
  }), facing);
  const beforeSwing = await swing(page);
  await tap(page, BUTTON.X);
  expect(await swing(page)).toBe(beforeSwing + 1);
  expect((await room(page)).enemies[0].health).toBeLessThan(100);
  await emptyRoom(page);
  await tap(page, BUTTON.RB);
  expect(await oil(page)).toBe(OIL - 8);

  await travelToShrine(page);
  const relic = page.getByTestId('shrine-relic').first();
  await reachFocus(page, relic);
  const id = await relic.getAttribute('data-relic-id');
  await tap(page, BUTTON.A);
  expect(await page.evaluate(() => window.__ml!.getRelics())).toContain(id);
  expect(await page.evaluate(() => window.__ml!.getShrineChoiceLog())).toHaveLength(1);
  const leave = page.getByRole('button', { name: 'Leave shrine' });
  await reachFocus(page, leave);
  await tap(page, BUTTON.A);
  await finishRoomFade(page);
  expect((await room(page)).floorIndex).toBe(1);

  await killWithPad(page);
  await expect(page.getByTestId('summary-seed')).toHaveText(original!);
  await tap(page, BUTTON.A);
  await expect(page.getByTestId('summary-screen')).toBeHidden({ timeout: 1200 });
  expect(await seed(page)).not.toBe(original);
  expect(await oil(page)).toBe(OIL);
  expect(errors).toEqual([]);
});

test('cold title B is inert; A held through start does not dash until released and repressed', async ({ page }) => {
  const errors = await load(page);
  await tap(page, BUTTON.B);
  expect(await seed(page)).toBeNull();
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await button(page, BUTTON.A, 1);
  await page.clock.runFor(TAP);
  await expect(page.getByTestId('title-screen')).toBeHidden({ timeout: 1200 });
  await finishRoomFade(page);
  await emptyRoom(page);
  // The current entry is x=40; a leaked first-frame dash must not displace it.
  expect((await player(page)).x).toBeCloseTo(40, 0);
  await noAction(page, 500);
  await button(page, BUTTON.A, 0);
  await page.clock.runFor(TAP);
  const before = await player(page);
  await button(page, BUTTON.A, 1);
  await page.clock.runFor(250);
  const dashed = await player(page);
  expect(distance(dashed, before)).toBeGreaterThan(25);
  await noAction(page, 500); // held A cannot retrigger once dash ends
  await button(page, BUTTON.A, 0);
  expect(errors).toEqual([]);
});

test('digital stick, radial deadzone/facing, D-pad priority and simultaneous keyboard + pad', async ({ page }) => {
  await load(page);
  await startKeyboard(page);
  const start = await player(page);
  await stickHold(page, .2, .1, 200);
  expect.soft(await player(page)).toEqual(start);
  await stickHold(page, .26, 0, 200);
  const slow = await player(page);
  await stickHold(page, 1, 0, 200);
  const full = await player(page);
  expect.soft(slow.x - start.x).toBeGreaterThan(10);
  expect.soft(Math.abs((slow.x - start.x) - (full.x - slow.x))).toBeLessThanOrEqual(2.5);
  await stickHold(page, 0, -.9, 200);
  const north = await player(page);
  expect.soft(north.y).toBeLessThan(full.y - 10);
  await stickHold(page, .1, .1, 200);
  expect.soft(await player(page)).toEqual(north); // facing must stay north
  await stick(page, 1, 0);
  await button(page, BUTTON.LEFT, 1);
  await page.clock.runFor(200);
  await stick(page, 0, 0); await button(page, BUTTON.LEFT, 0);
  await page.clock.runFor(TAP);
  const west = await player(page);
  expect.soft(west.x).toBeLessThan(north.x - 10);
  expect.soft(west.y).toBeCloseTo(north.y);
  await page.keyboard.down('KeyD');
  await stick(page, 0, 1);
  await page.clock.runFor(200);
  await page.keyboard.up('KeyD'); await stick(page, 0, 0);
  await page.clock.runFor(TAP);
  const diagonal = await player(page);
  expect.soft(diagonal.x - west.x).toBeGreaterThan(8);
  expect.soft(diagonal.y - west.y).toBeGreaterThan(8);
  expect.soft(diagonal.x - west.x).toBeCloseTo(diagonal.y - west.y, 5);
});

test('gameplay aliases, trigger threshold, held flare edge, and unbound controls (including Menu only)', async ({ page }) => {
  await load(page);
  await startKeyboard(page);
  for (const index of [BUTTON.B, BUTTON.LB, BUTTON.L3, BUTTON.R3, BUTTON.VIEW, BUTTON.MENU, BUTTON.LT, BUTTON.RT]) {
    await button(page, index, index === BUTTON.LT || index === BUTTON.RT ? .5 : 1);
    await noAction(page, TAP);
    await button(page, index, 0); await page.clock.runFor(TAP);
  }
  await stick(page, 1, 1, true);
  await noAction(page, TAP);
  await stick(page, 0, 0, true);
  const before = await player(page);
  await tap(page, BUTTON.LT, .51);
  expect.soft(distance(await player(page), before)).toBeGreaterThan(9);
  await page.clock.runFor(250);
  const beforeSwing = await swing(page);
  await tap(page, BUTTON.RT, .51);
  expect.soft(await swing(page)).toBe(beforeSwing + 1);
  // Hold Y for multiple frames; it is a single -8 oil action, not auto-fire.
  await button(page, BUTTON.Y, 1);
  await page.clock.runFor(500);
  expect.soft(await oil(page)).toBe(OIL - 8);
  await button(page, BUTTON.Y, 0); await page.clock.runFor(TAP);
  await tap(page, BUTTON.Y);
  expect.soft(await oil(page)).toBe(OIL - 16);
});

test('shrine opening/closing latch and card repeat timing (no wrap)', async ({ page }) => {
  await load(page);
  await startKeyboard(page);
  const exit = await debugToShrineApproach(page);
  await button(page, BUTTON.A, 1);
  await page.clock.runFor(TAP);
  // Debug-only fixture opens the shrine while a real pad A is already held.
  await exit.evaluate((el: HTMLButtonElement) => el.click());
  await finishRoomFade(page);
  await page.clock.runFor(450);
  expect(await page.evaluate(() => window.__ml!.getShrineChoiceLog())).toEqual([]);
  await button(page, BUTTON.A, 0);
  await page.clock.runFor(TAP);

  const first = page.getByTestId('shrine-brighten');
  const middle = page.getByTestId('shrine-relic').first();
  const last = page.getByTestId('shrine-relic').last();
  await reachFocus(page, first);
  await tap(page, BUTTON.LEFT);
  await expect(first).toBeFocused();
  await stickHold(page, NAV_THRESHOLD, 0, 150);
  await expect(first).toBeFocused();
  await stick(page, NAV_THRESHOLD + .01, 0);
  await page.clock.runFor(TAP);
  await expect(middle).toBeFocused();
  // Account for at most two polling frames of phase uncertainty.
  await page.clock.runFor(FIRST_REPEAT_MS - TAP - 2 * FRAME);
  await expect(middle).toBeFocused();
  await page.clock.runFor(4 * FRAME);
  await expect(last).toBeFocused();
  await page.clock.runFor(3 * NEXT_REPEAT_MS);
  await expect(last).toBeFocused(); // edge stops, including on repeats
  await stick(page, 0, 0); await page.clock.runFor(TAP);
  await tap(page, BUTTON.RIGHT);
  await expect(last).toBeFocused();
  await tap(page, BUTTON.LEFT);
  await expect(middle).toBeFocused();
  await button(page, BUTTON.A, 1);
  await page.clock.runFor(600);
  expect(await page.evaluate(() => window.__ml!.getShrineChoiceLog())).toHaveLength(1);
  expect((await room(page)).floorIndex).toBe(0);
  await button(page, BUTTON.A, 0); await page.clock.runFor(TAP);
  const leave = page.getByRole('button', { name: 'Leave shrine' });
  await reachFocus(page, leave);
  await button(page, BUTTON.A, 1);
  await page.clock.runFor(TAP);
  await finishRoomFade(page);
  expect((await room(page)).floorIndex).toBe(1);
  await emptyRoom(page);
  expect((await player(page)).x).toBeCloseTo(40, 0);
  await noAction(page, 500);
  await button(page, BUTTON.A, 0); await page.clock.runFor(TAP);
  const before = await player(page);
  await tap(page, BUTTON.A);
  expect(distance(await player(page), before)).toBeGreaterThan(9);
});

test('title controls reachable by pad and focused Start with seed confirms that seed', async ({ page }) => {
  await load(page);
  const field = page.getByTestId('seed-input');
  const original = await field.inputValue();
  await reachFocus(page, field);
  expect(await field.inputValue()).toBe(original);
  await reachFocus(page, page.getByTestId('random-seed'));
  await reachFocus(page, page.getByTestId('start-run'));
  await tap(page, BUTTON.A);
  await expect(page.getByTestId('title-screen')).toBeHidden({ timeout: 1200 });
  expect(await seed(page)).toBe(original);
});

test('summary focus navigation, X same-seed replay and held A random restart latch', async ({ page }) => {
  await load(page);
  await startKeyboard(page);
  const original = await seed(page);
  await killWithPad(page);
  await reachFocus(page, page.getByTestId('replay-seed'));
  await reachFocus(page, page.getByTestId('restart-run'));
  await tap(page, BUTTON.X);
  await expect(page.getByTestId('summary-screen')).toBeHidden({ timeout: 1200 });
  expect(await seed(page)).toBe(original);
  // Holding A before death must not implicitly confirm the summary when it
  // appears (or repeat an old dash edge on the next run).
  await button(page, BUTTON.A, 1);
  await page.clock.runFor(TAP);
  await killWithPad(page);
  await page.clock.runFor(500);
  await expect(page.getByTestId('summary-screen')).toBeVisible();
  expect(await seed(page)).toBe(original);
  await button(page, BUTTON.A, 0);
  await page.clock.runFor(TAP);
  await button(page, BUTTON.A, 1);
  await page.clock.runFor(TAP);
  await expect(page.getByTestId('summary-screen')).toBeHidden({ timeout: 1200 });
  expect(await seed(page)).not.toBe(original);
  await finishRoomFade(page);
  await emptyRoom(page);
  expect((await player(page)).x).toBeCloseTo(40, 0);
  await noAction(page, 500);
  await button(page, BUTTON.A, 0);
});

test('disconnect releases held movement, reconnect works, null slots polled every frame', async ({ page }) => {
  const errors = await load(page, { connected: false });
  await startKeyboard(page);
  const beforePolls = await polls(page);
  await page.clock.runFor(100);
  expect.soft(await polls(page) - beforePolls).toBeGreaterThanOrEqual(5);
  await page.evaluate(() => (window as TestWindow).c2Pad.connect());
  const before = await player(page);
  await stick(page, 1, 0);
  await page.clock.runFor(200);
  const moving = await player(page);
  expect.soft(moving.x - before.x).toBeGreaterThan(10);
  await page.evaluate(() => (window as TestWindow).c2Pad.disconnect());
  // Leave the unplugged mock physically held, but getGamepads returns null.
  await noAction(page, 400);
  await stick(page, 0, 0);
  await page.evaluate(() => (window as TestWindow).c2Pad.connect());
  await page.clock.runFor(TAP);
  await stickHold(page, 1, 0, 200);
  expect.soft((await player(page)).x - moving.x).toBeGreaterThan(10);
  expect(errors).toEqual([]);
});

test('last device starts unset, ignores drift/mouse motion, and switches on real input or UI click', async ({ page }) => {
  await load(page);
  expect.soft(await device(page) ?? null).toBeNull();
  await stickHold(page, .1, -.1, 100);
  expect.soft(await device(page) ?? null).toBeNull();
  await tap(page, BUTTON.B); // unbound buttons are still device input
  expect.soft(await device(page)).toBe('gamepad');
  await page.mouse.move(20, 30);
  expect.soft(await device(page)).toBe('gamepad');
  await page.keyboard.press('KeyQ');
  expect.soft(await device(page)).toBe('keyboard');
  await stickHold(page, .3, 0, 100);
  expect.soft(await device(page)).toBe('gamepad');
  await page.getByTestId('random-seed').click();
  expect.soft(await device(page)).toBe('keyboard');
});

test('pad one-shot actions sampled during the paused room fade are discarded, not queued', async ({ page }) => {
  await load(page);
  await startKeyboard(page);
  const startOil = await oil(page);
  await page.getByRole('button', { name: 'Exit 1', exact: true }).evaluate((el: HTMLButtonElement) => el.click());
  const feedback = () => page.evaluate(() => window.__ml!.getRoomFeedback()!);
  expect((await feedback()).fadeRemaining).toBeGreaterThan(0);
  const entry = await player(page);
  const beforeSwing = await swing(page);
  await button(page, BUTTON.A, 1);
  await button(page, BUTTON.X, 1);
  await button(page, BUTTON.RB, 1);
  await page.clock.runFor(TAP);
  expect((await feedback()).fadeRemaining).toBeGreaterThan(0);
  for (const index of [BUTTON.A, BUTTON.X, BUTTON.RB]) await button(page, index, 0);
  await finishRoomFade(page);
  await emptyRoom(page);
  await noAction(page, 250);
  expect(await player(page)).toEqual(entry);
  expect(await oil(page)).toBe(startOil);
  expect(await swing(page)).toBe(beforeSwing);
  // Positive controls: fresh post-fade actions are not suppressed.
  await tap(page, BUTTON.RB);
  expect(await oil(page)).toBe(startOil - 8);
  await tap(page, BUTTON.X);
  expect(await swing(page)).toBe(beforeSwing + 1);
  await tap(page, BUTTON.A);
  expect(distance(await player(page), entry)).toBeGreaterThan(9);
});

test('no controller: keyboard start/movement/flare unchanged and no console errors', async ({ page }) => {
  const errors = await load(page, { connected: false });
  await startKeyboard(page);
  const before = await player(page);
  await page.keyboard.down('KeyD');
  await page.clock.runFor(200);
  await page.keyboard.up('KeyD');
  expect((await player(page)).x - before.x).toBeGreaterThan(10);
  await page.keyboard.press('KeyE');
  expect(await oil(page)).toBe(OIL - 8);
  expect(errors).toEqual([]);
});

// Same pixel measurement as e2e/c1-wasd.spec.ts: intact 8x8 player square.
async function renderedPosition(page: Page) {
  for (let n = 0; n < 12; n++) {
    const point = await page.locator('#game-canvas').evaluate(el => {
      const canvas = el as HTMLCanvasElement;
      const { width, height } = canvas;
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height);
      const matches = (x: number, y: number) => {
        const i = (y * width + x) * 4;
        return data[i] === 230 && data[i + 1] === 221 && data[i + 2] === 203 && data[i + 3] === 255;
      };
      for (let y = 0; y <= height - 8; y++) for (let x = 0; x <= width - 8; x++) {
        if (!matches(x, y)) continue;
        let square = true;
        for (let dy = 0; dy < 8 && square; dy++) for (let dx = 0; dx < 8; dx++) {
          if (!matches(x + dx, y + dy)) { square = false; break; }
        }
        if (square) return { x: x + 4, y: y + 4 };
      }
      return null;
    });
    if (point) return point;
    await page.clock.runFor(FRAME);
  }
  throw Error('Could not locate rendered player square');
}

test('plain production bundle: cold pad start, stick/D-pad movement, no __ml and no errors', async ({ page }) => {
  const outDir = await mkdtemp(join(tmpdir(), 'ml-c2-gamepad-'));
  const env = { ...process.env };
  delete env.VITE_TEST_HOOKS;
  let server: PreviewServer | undefined;
  try {
    await promisify(execFile)('npm', ['run', 'build', '--', '--outDir', outDir], { env });
    server = await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    const url = server.resolvedUrls?.local[0];
    if (!url) throw Error('Vite preview did not report a URL');
    const errors = await load(page, { url });
    expect(await page.evaluate(() => '__ml' in window)).toBe(false);
    await tap(page, BUTTON.A);
    await expect(page.getByTestId('title-screen')).toBeHidden({ timeout: 1200 });
    await page.clock.runFor(250);
    const before = await renderedPosition(page);
    await stickHold(page, 1, 0, 200);
    const after = await renderedPosition(page);
    expect(after.x - before.x).toBeGreaterThan(5);
    await button(page, BUTTON.DOWN, 1);
    await page.clock.runFor(200);
    await button(page, BUTTON.DOWN, 0);
    const down = await renderedPosition(page);
    expect(down.y - after.y).toBeGreaterThan(5);
    expect(await page.evaluate(() => '__ml' in window)).toBe(false);
    expect(errors).toEqual([]);
  } finally {
    if (server) await new Promise<void>((resolve, reject) => server!.httpServer.close(error => error ? reject(error) : resolve()));
    await rm(outDir, { recursive: true, force: true });
  }
});

// Fix-round regressions: inject changes while the clock is stopped so that
// transitions/events occur before requestAnimationFrame can sample the pad.
test('keyboard title start latches all unsampled held pad one-shots', async ({ page }) => {
  await load(page);
  for (const index of [BUTTON.A, BUTTON.X, BUTTON.Y, BUTTON.RB, BUTTON.LT, BUTTON.RT]) {
    await button(page, index, 1);
  }
  await page.keyboard.press('Enter');
  await emptyRoom(page);
  expect((await player(page)).x).toBe(40);
  await noAction(page, 250);
  expect.soft((await player(page)).x).toBe(40);
  expect.soft(await swing(page)).toBe(0);
  expect.soft(await oil(page)).toBe(OIL);

  for (const index of [BUTTON.A, BUTTON.X, BUTTON.Y, BUTTON.RB, BUTTON.LT, BUTTON.RT]) {
    await button(page, index, 0);
  }
  await page.clock.runFor(TAP);
  await tap(page, BUTTON.RB);
  expect(await oil(page)).toBe(OIL - 8);
  await tap(page, BUTTON.X);
  expect(await swing(page)).toBe(1);
  const before = await player(page);
  await tap(page, BUTTON.A);
  expect(distance(await player(page), before)).toBeGreaterThan(5);
});

for (const loss of ['blur', 'hidden'] as const) {
  test(`pad remains suppressed after ${loss} until released; fresh inputs work`, async ({ page }) => {
    await load(page);
    await startKeyboard(page);
    await stick(page, 1, 0);
    await page.clock.runFor(200);
    const before = await player(page);
    expect(before.x).toBeGreaterThan(40);
    await button(page, BUTTON.A, 1);
    await button(page, BUTTON.X, 1);
    await button(page, BUTTON.RB, 1);
    await page.evaluate(loss => {
      if (loss === 'blur') window.dispatchEvent(new Event('blur'));
      else {
        Object.defineProperty(document, 'hidden', { configurable: true, value: true });
        document.dispatchEvent(new Event('visibilitychange'));
      }
    }, loss);
    await noAction(page, 200);

    // Returning focus while the controls are still held must not rearm them.
    await page.evaluate(loss => {
      if (loss === 'blur') window.dispatchEvent(new Event('focus'));
      else {
        Object.defineProperty(document, 'hidden', { configurable: true, value: false });
        document.dispatchEvent(new Event('visibilitychange'));
      }
    }, loss);
    await noAction(page, 200);
    await stick(page, 0, 0);
    for (const index of [BUTTON.A, BUTTON.X, BUTTON.RB]) await button(page, index, 0);
    await page.clock.runFor(TAP);
    const rearmed = await player(page);
    await stickHold(page, 1, 0, 200);
    expect((await player(page)).x - rearmed.x).toBeGreaterThan(10);
    const beforeSwing = await swing(page);
    const beforeOil = await oil(page);
    await tap(page, BUTTON.X);
    expect(await swing(page)).toBe(beforeSwing + 1);
    await tap(page, BUTTON.RB);
    expect(await oil(page)).toBe(beforeOil - 8);
  });
}

async function expectOutlined(control: Locator) {
  await expect(control).toBeFocused({ timeout: 500 });
  expect(await control.evaluate(el => getComputedStyle(el).outlineStyle)).toBe('solid');
}

test('gamepad title establishes visible primary focus even on inert B', async ({ page }) => {
  await load(page);
  await expect(page.getByTestId('random-seed')).toBeFocused();
  await tap(page, BUTTON.B);
  await expectOutlined(page.getByTestId('random-seed'));
  await tap(page, BUTTON.A);
  await expect(page.getByTestId('title-screen')).toBeHidden();
});

test('gamepad shrine establishes visible card focus, then Leave shrine focus after choosing', async ({ page }) => {
  await load(page);
  await startPad(page);
  const exit = await debugToShrineApproach(page);
  await exit.evaluate((el: HTMLButtonElement) => el.click());
  await finishRoomFade(page);
  const first = page.getByTestId('shrine-brighten');
  await expectOutlined(first);
  await tap(page, BUTTON.A);
  expect(await page.evaluate(() => window.__ml!.getShrineChoiceLog())).toHaveLength(1);
  await expectOutlined(page.getByRole('button', { name: 'Leave shrine' }));
  await tap(page, BUTTON.A);
  await finishRoomFade(page);
  expect((await room(page)).floorIndex).toBe(1);
  await killWithPad(page);
  await expectOutlined(page.getByTestId('restart-run'));
});

test('same-slot pad lifecycle resets history but latches inputs held at reconnection', async ({ page }) => {
  await load(page);
  await startKeyboard(page);
  await page.evaluate(a => {
    const pad = (window as TestWindow).c2Pad;
    pad.disconnect();
    Object.assign(pad.buttons[a], { value: 1, pressed: true, touched: true });
    // No frame observes the unplugged slot or the held A until reconnect.
    pad.connect();
  }, BUTTON.A);
  await noAction(page, 250);
  await button(page, BUTTON.A, 0);
  await page.clock.runFor(TAP);
  const before = await player(page);
  await tap(page, BUTTON.A);
  expect(distance(await player(page), before)).toBeGreaterThan(5);

  // X was held in the old device's last sample. A new neutral connection
  // must accept a fresh X pressed before the first poll of the new device.
  await button(page, BUTTON.X, 1);
  await page.clock.runFor(TAP);
  const beforeSwing = await swing(page);
  await page.evaluate(x => {
    const pad = (window as TestWindow).c2Pad;
    pad.disconnect();
    Object.assign(pad.buttons[x], { value: 0, pressed: false, touched: false });
    pad.connect();
    Object.assign(pad.buttons[x], { value: 1, pressed: true, touched: true });
  }, BUTTON.X);
  await page.clock.runFor(TAP);
  expect(await swing(page)).toBe(beforeSwing + 1);
});

test('unsampled pad A cannot carry through a keyboard shrine choice or leave', async ({ page }) => {
  await load(page);
  await startKeyboard(page);
  const exit = await debugToShrineApproach(page);
  // Hold A before the opening transition without letting a poll see it.
  await button(page, BUTTON.A, 1);
  await exit.evaluate((el: HTMLButtonElement) => el.click());
  await finishRoomFade(page);
  await page.clock.runFor(250);
  expect(await page.evaluate(() => window.__ml!.getShrineChoiceLog())).toEqual([]);
  await button(page, BUTTON.A, 0);
  await page.clock.runFor(TAP);

  const first = page.getByTestId('shrine-brighten');
  await first.focus();
  await button(page, BUTTON.A, 1);
  await page.keyboard.press('Enter');
  await page.clock.runFor(300);
  expect(await page.evaluate(() => window.__ml!.getShrineChoiceLog())).toHaveLength(1);
  expect((await room(page)).floorIndex).toBe(0);
  await expect(page.locator('#game-canvas')).toBeFocused();
  await button(page, BUTTON.A, 0);
  await page.clock.runFor(TAP);
  const leave = page.getByRole('button', { name: 'Leave shrine' });
  await leave.focus();
  await button(page, BUTTON.A, 1);
  await page.keyboard.press('Enter');
  await finishRoomFade(page);
  await emptyRoom(page);
  expect((await room(page)).floorIndex).toBe(1);
  await noAction(page, 250);
  expect((await player(page)).x).toBe(40);
  await button(page, BUTTON.A, 0);
  await page.clock.runFor(TAP);
  await tap(page, BUTTON.A);
  expect((await player(page)).x).toBeGreaterThan(45);
});

test('keyboard summary restart latches unsampled A and X until released', async ({ page }) => {
  await load(page);
  await startKeyboard(page);
  await killWithPad(page);
  const originalSeed = await seed(page);
  await button(page, BUTTON.A, 1);
  await button(page, BUTTON.X, 1);
  await page.keyboard.press('Enter');
  expect(await seed(page)).not.toBe(originalSeed);
  await emptyRoom(page);
  expect((await player(page)).x).toBe(40);
  await noAction(page, 250);
  await button(page, BUTTON.A, 0);
  await button(page, BUTTON.X, 0);
  await page.clock.runFor(TAP);
  await tap(page, BUTTON.X);
  expect(await swing(page)).toBe(1);
  await tap(page, BUTTON.A);
  expect((await player(page)).x).toBeGreaterThan(45);
});
