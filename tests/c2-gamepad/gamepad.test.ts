/**
 * C2 (#63) / D3 (#70), DESIGN §7a ml.controls (not #63's old B-dash draft).
 * Proposed exact pure API in src/gamepad.ts:
 *   readGamepad(pad: Gamepad | null, previous?: Gamepad | null): {
 *     stickX: number; stickY: number; // radially corrected, clamped left stick
 *     moveX: number; moveY: number; // digital -1/0/1, D-pad overrides stick
 *     navX: number; navY: number;   // digital held menu directions
 *     dash: boolean; swing: boolean; flare: boolean; pause: boolean;
 *     confirm: boolean; sameSeed: boolean; // rising-edge candidates
 *   }
 * Menu repeat API, also in src/gamepad.ts:
 *   readMenuNavigation(
 *     held: { navX: number; navY: number },
 *     nowMs: number,
 *     previous?: MenuNavigationState | null
 *   ): { navX: number; navY: number; state: MenuNavigationState }
 * MenuNavigationState is opaque to callers, passed back unchanged next
 * sample. Returned navX/navY are emitted steps (0/0 when not due); nowMs is
 * a monotonic controllable clock. No DOM; focus traversal/no-wrap is separate.
 * This seam tests 120ms repeats even when the three-card row hits its edge.
 * previous is a detached prior sample (null/omitted = neutral). No DOM/clock
 * or mutation; caller owns polling, repeat timing, device detection and screen
 * latching. A yields dash/confirm candidates, X swing/sameSeed candidates;
 * main must consume ONLY the action appropriate to the current screen.
 * Shared named mapping in standard.ts: axes 0/1 move; 12–15 D-pad;
 * X(2)/RT(7) swing, A(0)/LT(6) dash, RB(5)/Y(3) flare, Menu(9) pause,
 * A confirm, X same seed; B/LB/L3/R3/View/right stick unbound in play.
 * Ambiguities left open: 8-way sector boundaries, opposing D-pad directions,
 * alias overlap policy, exact normalized saturation magnitude (0.95 vs 1
 * after rescaling); assert radial onset and saturation at raw radius 0.95,
 * not an invented endpoint formula. No behavior for non-standard mapping
 * beyond excluding it from these standard bindings.
 */
import { describe, expect, it } from 'vitest';
import { readGamepad, readMenuNavigation } from '../../src/gamepad';
import { AXIS, BUTTON, DEADZONE, NAV_THRESHOLD, STICK_CLAMP, TRIGGER_THRESHOLD, FIRST_REPEAT_MS, NEXT_REPEAT_MS } from './standard';

function sample({ x = 0, y = 0, rightX = 0, rightY = 0, buttons = {},
  mapping = 'standard', connected = true }: {
  x?: number; y?: number; rightX?: number; rightY?: number;
  buttons?: Record<number, number>; mapping?: GamepadMappingType; connected?: boolean;
} = {}): Gamepad {
  const axes = Array(4).fill(0);
  axes[AXIS.LEFT_X] = x; axes[AXIS.LEFT_Y] = y;
  axes[AXIS.RIGHT_X] = rightX; axes[AXIS.RIGHT_Y] = rightY;
  return {
    id: 'C2 standard controller', index: 0, connected, mapping, timestamp: 0, axes,
    buttons: Array.from({ length: 17 }, (_, index) => {
      const value = buttons[index] ?? 0;
      // Deliberately report analog triggers as not pressed until value=1:
      // the contract requires the game's own >0.5 comparison.
      return { value, pressed: value === 1, touched: value > 0 };
    }),
  } as Gamepad;
}

const neutral = {
  stickX: 0, stickY: 0, moveX: 0, moveY: 0, navX: 0, navY: 0,
  dash: false, swing: false, flare: false, pause: false, confirm: false, sameSeed: false,
};
const actions = { dash: false, swing: false, flare: false, pause: false, confirm: false, sameSeed: false };
const press = (button: number, value = 1) => sample({ buttons: { [button]: value } });

describe('standard gamepad sampling', () => {
  it('neutral, absent, disconnected and non-standard samples do not produce input', () => {
    const held = sample({ x: 1, buttons: { [BUTTON.A]: 1 } });
    for (const pad of [null, sample(), sample({ x: 1, buttons: { [BUTTON.A]: 1 }, connected: false }),
      sample({ x: 1, buttons: { [BUTTON.A]: 1 }, mapping: '' })]) {
      expect(readGamepad(pad, held)).toMatchObject(neutral);
    }
  });

  it('radial deadzone includes its boundary, but a diagonal can exceed it with both axes below 0.25', () => {
    for (const [x, y] of [[0, 0], [DEADZONE, 0], [0, -DEADZONE], [.17, .17]]) {
      expect(readGamepad(sample({ x, y }), null)).toMatchObject(neutral);
    }
    const diagonal = readGamepad(sample({ x: .2, y: -.2 }), null);
    expect(diagonal).toMatchObject({ moveX: 1, moveY: -1 });
    expect(diagonal.stickX).toBeGreaterThan(0);
    expect(diagonal.stickY).toBeCloseTo(-diagonal.stickX);
  });

  it('radial rescaling starts near zero, increases monotonically and saturates at 0.95', () => {
    const magnitude = (x: number, y = 0) => {
      const state = readGamepad(sample({ x, y }), null);
      return Math.hypot(state.stickX, state.stickY);
    };
    const justOutside = magnitude(DEADZONE + .001);
    expect(justOutside).toBeGreaterThan(0);
    expect(justOutside).toBeLessThan(.01);
    expect(magnitude(.5)).toBeGreaterThan(justOutside);
    expect(magnitude(STICK_CLAMP)).toBeGreaterThan(magnitude(.5));
    expect(magnitude(1)).toBeCloseTo(magnitude(STICK_CLAMP), 6);
    expect(magnitude(1, 1)).toBeCloseTo(magnitude(STICK_CLAMP), 6);
    expect(magnitude(.5 / Math.SQRT2, -.5 / Math.SQRT2)).toBeCloseTo(magnitude(.5), 6);
  });

  it.each([[.251, 0, 1, 0], [-.8, 0, -1, 0], [0, .4, 0, 1], [0, -1, 0, -1],
    [.4, .4, 1, 1], [-.4, -.4, -1, -1], [.4, -.4, 1, -1], [-.4, .4, -1, 1]])
  ('digitizes (%s,%s) to (%s,%s) without analog walk speed', (x, y, moveX, moveY) => {
    expect(readGamepad(sample({ x, y }), null)).toMatchObject({ moveX, moveY });
  });

  it.each([[BUTTON.UP, 0, -1], [BUTTON.DOWN, 0, 1], [BUTTON.LEFT, -1, 0], [BUTTON.RIGHT, 1, 0]])
  ('D-pad button %s wins over conflicting left stick for gameplay and navigation', (button, x, y) => {
    const pad = sample({ x: -x, y: -y, buttons: { [button]: 1 } });
    expect(readGamepad(pad, pad)).toMatchObject({ moveX: x, moveY: y, navX: x, navY: y });
  });

  it('D-pad diagonal holds both directions', () => {
    expect(readGamepad(sample({ buttons: { [BUTTON.UP]: 1, [BUTTON.RIGHT]: 1 } }), null))
      .toMatchObject({ moveX: 1, moveY: -1 });
  });

  it('menu stick threshold is strictly above 0.5, independently of movement deadzone', () => {
    expect(readGamepad(sample({ x: NAV_THRESHOLD, y: 0 }), null))
      .toMatchObject({ moveX: 1, navX: 0, navY: 0 });
    expect(readGamepad(sample({ x: NAV_THRESHOLD + .01 }), null)).toMatchObject({ navX: 1, navY: 0 });
    expect(readGamepad(sample({ y: -NAV_THRESHOLD - .01 }), null)).toMatchObject({ navX: 0, navY: -1 });
  });

  const bindings = [
    [BUTTON.A, { dash: true, confirm: true }],
    [BUTTON.X, { swing: true, sameSeed: true }],
    [BUTTON.RB, { flare: true }], [BUTTON.Y, { flare: true }],
    [BUTTON.LT, { dash: true }], [BUTTON.RT, { swing: true }],
    [BUTTON.MENU, { pause: true }],
  ] as const;

  for (const [button, edges] of bindings) {
    it(`button ${button}: only its mapped action candidates, on rising edge only`, () => {
      const held = press(button);
      expect(readGamepad(held, null)).toMatchObject({ ...neutral, ...edges });
      expect(readGamepad(held, press(button))).toMatchObject(neutral);
      expect(readGamepad(sample(), held)).toMatchObject(neutral);
      expect(readGamepad(held, sample())).toMatchObject({ ...neutral, ...edges });
    });
  }

  for (const [trigger, action] of [[BUTTON.LT, 'dash'], [BUTTON.RT, 'swing']] as const) {
    it(`trigger ${trigger} uses value > 0.5, including when pressed is false`, () => {
      const below = press(trigger, TRIGGER_THRESHOLD);
      const above = press(trigger, TRIGGER_THRESHOLD + .01);
      expect(readGamepad(below, null)).toMatchObject(actions);
      expect(readGamepad(above, below)).toMatchObject({ ...actions, [action]: true });
      expect(readGamepad(press(trigger, .9), above)).toMatchObject(actions);
      expect(readGamepad(below, above)).toMatchObject(actions);
      expect(readGamepad(above, below)).toMatchObject({ ...actions, [action]: true });
    });
  }

  it('B, LB, L3, R3, View and the right stick have no run action or movement', () => {
    for (const button of [BUTTON.B, BUTTON.LB, BUTTON.L3, BUTTON.R3, BUTTON.VIEW]) {
      expect(readGamepad(press(button), null)).toMatchObject(neutral);
    }
    expect(readGamepad(sample({ rightX: 1, rightY: -1 }), null)).toMatchObject(neutral);
  });

  it('sampling does not mutate the current or previous Gamepad snapshot', () => {
    const previous = sample({ x: .4 });
    const current = sample({ y: -.7, buttons: { [BUTTON.A]: 1 } });
    for (const pad of [current, previous]) {
      Object.freeze(pad.axes); pad.buttons.forEach(Object.freeze); Object.freeze(pad.buttons); Object.freeze(pad);
    }
    expect(readGamepad(current, previous)).toMatchObject({ moveX: 0, moveY: -1, dash: true });
  });
});

describe('clocked menu repeat', () => {
  it('emits immediately, waits 400ms, then emits every 120ms until released', () => {
    let state: ReturnType<typeof readMenuNavigation>['state'] | null = null;
    const right = { navX: 1, navY: 0 };
    const neutral = { navX: 0, navY: 0 };
    const step = (ms: number, held = right) => {
      const result = readMenuNavigation(held, ms, state);
      state = result.state;
      return { navX: result.navX, navY: result.navY };
    };
    const start = 1000;
    const first = start + FIRST_REPEAT_MS;
    expect(step(start)).toEqual(right);
    expect(step(start + 1)).toEqual(neutral);
    expect(step(first - 1)).toEqual(neutral);
    expect(step(first)).toEqual(right);
    expect(step(first + 1)).toEqual(neutral);
    expect(step(first + NEXT_REPEAT_MS - 1)).toEqual(neutral);
    expect(step(first + NEXT_REPEAT_MS)).toEqual(right);
    expect(step(first + 2 * NEXT_REPEAT_MS - 1)).toEqual(neutral);
    expect(step(first + 2 * NEXT_REPEAT_MS)).toEqual(right);
    expect(step(first + 3 * NEXT_REPEAT_MS, neutral)).toEqual(neutral);
    const repressed = first + 3 * NEXT_REPEAT_MS + 1;
    expect(step(repressed)).toEqual(right);
    expect(step(repressed + FIRST_REPEAT_MS - 1)).toEqual(neutral);
    expect(step(repressed + FIRST_REPEAT_MS)).toEqual(right);
  });
});
