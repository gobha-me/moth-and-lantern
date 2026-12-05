/**
 * C3 (#64), D1 (#68), DESIGN §7a ml.title / ml.controls exact title copy:
 * "Moth & Lantern"
 * "The garden has gone dark. You carry the last lantern, and its light is your life."
 * GOAL: "Reach the shrine on every floor." / "Beat the Moonflower Warden on floor 3."
 * Move: W A S D or ← ↑ ↓ → / Left stick or D-pad
 * Swing: Space / X — "Hit what's in front of you"
 * Dash: Shift / A — "Slip past a hit"
 * Flare: E / RB — "Shove them back. Costs 8 oil"
 * Pause: Esc / Menu
 * "Gamepad: stick · X · A · RB · Menu"
 * "Keyboard: WASD/arrows · Space · Shift · E · Esc"
 * "Press Enter or A to light the lantern" / "Press Enter to light the lantern" /
 * "Press A to light the lantern"; primary "Light the lantern".
 *
 * Reuses the C2 standard-pad addInitScript technique and getInputState()
 * lastDevice hook. Reusable component: src/controls-prompt.ts exports
 * renderControlsRows(root, device), pure getControlsRows(device).
 * Ambiguities: literal placeholder separators (see unit header); both sets
 * shown in the same five rows, with no redundant dimmed line. C3 contract
 * omits the trailing period in the start prompts. No final layout/glyph
 * requirements (#65/#74), no Seeded run… disclosure or hidden seed field;
 * the current form/history remains. No alternate pad glyph family in C3.
 * No-scroll check uses the existing Playwright desktop viewport; other
 * viewport targets and the final title layout belong to C4.
 */
import { expect, test, type Page } from '@playwright/test';
import { BUTTON } from '../tests/c2-gamepad/standard';

type PadWindow = Window & { c3Pad: { axes: number[]; buttons: GamepadButton[] } };
const verbs = ['Move', 'Swing', 'Dash', 'Flare', 'Pause'];
const keyboard = ['W A S D or ← ↑ ↓ →', 'Space', 'Shift', 'E', 'Esc'];
const gamepad = ['Left stick or D-pad', 'X', 'A', 'RB', 'Menu'];
const reasons = ['', "Hit what's in front of you", 'Slip past a hit', 'Shove them back. Costs 8 oil', ''];
const prompts = {
  both: 'Press Enter or A to light the lantern',
  keyboard: 'Press Enter to light the lantern',
  gamepad: 'Press A to light the lantern',
};

async function load(page: Page) {
  await page.addInitScript(() => {
    const axes = [0, 0, 0, 0];
    const buttons = Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false }));
    const pad = { id: 'C3 mock Xbox controller', index: 1, connected: true,
      mapping: 'standard', timestamp: 0, axes, buttons } as Gamepad;
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true, value: () => [null, pad, null, null],
    });
    (window as PadWindow).c3Pad = { axes, buttons };
    window.addEventListener('load', () => {
      const event = new Event('gamepadconnected');
      Object.defineProperty(event, 'gamepad', { value: pad });
      window.dispatchEvent(event);
    }, { once: true });
  });
  const time = new Date();
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 1000));
  expect((await page.goto('/'))?.ok()).toBe(true);
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await expect(page.getByTestId('random-seed')).toBeEnabled();
  await page.clock.runFor(50);
}

async function tap(page: Page, index: number) {
  for (const value of [1, 0]) {
    await page.evaluate(({ index, value }) => {
      Object.assign((window as PadWindow).c3Pad.buttons[index], { value, pressed: !!value, touched: !!value });
    }, { index, value });
    await page.clock.runFor(34);
  }
}

async function stick(page: Page, x: number) {
  await page.evaluate(x => { (window as PadWindow).c3Pad.axes[0] = x; }, x);
  await page.clock.runFor(50);
  await page.evaluate(() => { (window as PadWindow).c3Pad.axes[0] = 0; });
  await page.clock.runFor(34);
}

async function expectDevice(page: Page, device: keyof typeof prompts) {
  const block = page.getByTestId('controls-block');
  await expect(block).toHaveAttribute('data-device', device);
  expect(await page.evaluate(() => window.__ml!.getInputState().lastDevice))
    .toBe(device === 'both' ? null : device);
  await expect(page.getByTestId('start-prompt')).toHaveText(prompts[device]);
  const rows = block.getByTestId(/^controls-row-/);
  await expect(rows).toHaveCount(5);
  for (let i = 0; i < verbs.length; i++) {
    const row = rows.nth(i);
    await expect(row).toHaveAttribute('data-testid', 'controls-row-' + verbs[i].toLowerCase());
    await expect(row).toBeVisible();
    expect(await row.evaluate(el => Number(getComputedStyle(el).opacity))).toBe(1);
    const prompt = device === 'both' ? keyboard[i] + ' / ' + gamepad[i] :
      device === 'keyboard' ? keyboard[i] : gamepad[i];
    await expect(row).toHaveText([verbs[i], prompt, reasons[i]].filter(Boolean).join(' '));
    if (device === 'gamepad') await expect(row).not.toContainText(/W A S D|[←↑↓→]|\b(?:Space|Shift|Esc|E)\b/);
    if (device === 'keyboard') await expect(row).not.toContainText(/Left stick|D-pad|\b(?:X|RB|Menu)\b/);
  }
  const other = block.getByTestId('controls-other-device');
  if (device === 'both') {
    await expect(other).toBeHidden();
  } else {
    await expect(other).toBeVisible();
    await expect(other).toHaveText(device === 'keyboard' ?
      'Gamepad: stick · X · A · RB · Menu' : 'Keyboard: WASD/arrows · Space · Shift · E · Esc');
    expect(await other.evaluate(el => Number(getComputedStyle(el).opacity))).toBeLessThan(1);
  }
}

test('cold title has exact ordered copy, both sets, no obsolete hint, and primary focus', async ({ page }) => {
  await load(page);
  const title = page.getByTestId('title-screen');
  const heading = title.getByRole('heading', { name: 'Moth & Lantern', exact: true });
  const premise = title.getByTestId('title-premise');
  const goal = title.getByTestId('title-goal');
  const controls = title.getByTestId('controls-block');
  const start = title.getByTestId('start-prompt');
  const primary = title.getByTestId('random-seed');
  await expect(heading).toBeVisible();
  await expect(premise).toBeVisible();
  await expect(premise).toHaveText('The garden has gone dark. You carry the last lantern, and its light is your life.');
  await expect(goal).toHaveText('GOAL Reach the shrine on every floor. Beat the Moonflower Warden on floor 3.');
  await expect(goal).toBeVisible();
  await expectDevice(page, 'both');
  await expect(primary).toHaveText('Light the lantern');
  await expect(primary).toBeFocused();
  const ordered = [heading, premise, goal, controls, start, primary];
  await expect(start).toBeVisible();
  for (let i = 1; i < ordered.length; i++) {
    const before = await ordered[i - 1].elementHandle();
    expect(await ordered[i].evaluate((el, prev) =>
      !!(prev!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING), before)).toBe(true);
  }
  await expect(title).not.toContainText(/\bPress E\b|Press Enter to start a random run\./);
  expect(await title.evaluate(el => el.scrollHeight <= el.clientHeight)).toBe(true);
});

test('live device switching follows key, pad button, stick and UI click, not drift or mouse motion', async ({ page }) => {
  await load(page);
  await expectDevice(page, 'both');
  await page.mouse.move(20, 30);
  await stick(page, .1);
  await expectDevice(page, 'both');
  await page.keyboard.press('KeyQ');
  await expectDevice(page, 'keyboard');
  await tap(page, BUTTON.B);
  await expectDevice(page, 'gamepad');
  await page.mouse.move(100, 150);
  await expectDevice(page, 'gamepad');
  await page.keyboard.press('KeyQ');
  await expectDevice(page, 'keyboard');
  await stick(page, .3);
  await expectDevice(page, 'gamepad');
  await page.getByTestId('seed-input').click();
  await expectDevice(page, 'keyboard');
});

test('first pad activity can be a button or a stick, directly from both', async ({ page }) => {
  await load(page);
  await tap(page, BUTTON.B);
  await expectDevice(page, 'gamepad');
  await page.reload();
  await page.clock.runFor(50);
  await expectDevice(page, 'both');
  await stick(page, .3);
  await expectDevice(page, 'gamepad');
});

for (const action of ['Enter', 'A', 'click', 'seed'] as const) {
  test('title starts a run via ' + action, async ({ page }) => {
    await load(page);
    const input = page.getByTestId('seed-input');
    const initial = await input.inputValue();
    if (action === 'Enter') await page.keyboard.press('Enter');
    else if (action === 'A') await tap(page, BUTTON.A);
    else if (action === 'click') await page.getByTestId('random-seed').click();
    else {
      await input.fill('c3-explicit-seed');
      await page.getByTestId('start-run').click();
    }
    await expect(page.getByTestId('title-screen')).toBeHidden();
    const seed = await page.evaluate(() => window.__ml!.getRun()?.seed);
    if (action === 'seed') expect(seed).toBe('c3-explicit-seed');
    else {
      expect(seed).toMatch(/\S/);
      expect(seed).not.toBe(initial);
    }
  });
}

test('title retains the history footer without scrolling after a completed run', async ({ page }) => {
  await load(page);
  await page.keyboard.press('Enter');
  const seed = await page.evaluate(() => window.__ml!.getRun()?.seed);
  for (let i = 0; i < 13; i++) await page.keyboard.press('KeyE');
  await page.clock.runFor(350);
  await expect(page.getByTestId('summary-screen')).toBeVisible();
  await page.reload();
  await page.clock.runFor(50);
  const title = page.getByTestId('title-screen');
  await expectDevice(page, 'both');
  await expect(title.getByTestId('last-seed')).toHaveText(seed!);
  await expect(title.getByTestId('best-floor')).toBeVisible();
  await expect(title.getByTestId('best-time')).toBeVisible();
  expect(await title.evaluate(el => el.scrollHeight <= el.clientHeight)).toBe(true);
});
