const DEADZONE = 0.25;
const STICK_CLAMP = 0.95;
const NAV_THRESHOLD = 0.5;
const TRIGGER_THRESHOLD = 0.5;
const FIRST_REPEAT_MS = 400;
const NEXT_REPEAT_MS = 120;

const BUTTON = {
  A: 0, X: 2, Y: 3, RB: 5, LT: 6, RT: 7, MENU: 9,
  UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15,
} as const;

export function isStandardGamepad(pad: Gamepad | null): pad is Gamepad {
  return pad !== null && pad.connected && pad.mapping === 'standard';
}

function pressed(pad: Gamepad | null, index: number): boolean {
  if (!isStandardGamepad(pad)) return false;
  const button = pad.buttons[index];
  if (!button) return false;
  return index === BUTTON.LT || index === BUTTON.RT ? button.value > TRIGGER_THRESHOLD : button.pressed;
}

// The browser may update Gamepad objects in place; keep an independent sample.
export function snapshotGamepad(pad: Gamepad): Gamepad {
  return {
    id: pad.id, index: pad.index, connected: pad.connected, mapping: pad.mapping,
    timestamp: pad.timestamp, vibrationActuator: pad.vibrationActuator, axes: Array.from(pad.axes),
    buttons: Array.from(pad.buttons, ({ value, pressed, touched }) => ({ value, pressed, touched })),
  };
}

export function readGamepad(pad: Gamepad | null, previous: Gamepad | null = null) {
  const x = isStandardGamepad(pad) ? pad.axes[0] ?? 0 : 0;
  const y = isStandardGamepad(pad) ? pad.axes[1] ?? 0 : 0;
  const radius = Math.hypot(x, y);
  const scale = radius > DEADZONE
    ? (Math.min(radius, STICK_CLAMP) - DEADZONE) / (STICK_CLAMP - DEADZONE) / radius
    : 0;
  const stickX = scale ? x * scale : 0;
  const stickY = scale ? y * scale : 0;
  // Nearest of eight compass directions, with full digital movement speed.
  const sector = Math.round(Math.atan2(y, x) / (Math.PI / 4));
  const digitalX = scale ? Math.round(Math.cos(sector * Math.PI / 4)) || 0 : 0;
  const digitalY = scale ? Math.round(Math.sin(sector * Math.PI / 4)) || 0 : 0;
  const up = pressed(pad, BUTTON.UP), down = pressed(pad, BUTTON.DOWN);
  const left = pressed(pad, BUTTON.LEFT), right = pressed(pad, BUTTON.RIGHT);
  const dpad = up || down || left || right;
  const dpadX = Number(right) - Number(left);
  const dpadY = Number(down) - Number(up);
  const edge = (button: number) => pressed(pad, button) && !pressed(previous, button);
  return {
    stickX, stickY,
    moveX: dpad ? dpadX : digitalX,
    moveY: dpad ? dpadY : digitalY,
    navX: dpad ? dpadX : Math.abs(x) > NAV_THRESHOLD ? Math.sign(x) : 0,
    navY: dpad ? dpadY : Math.abs(y) > NAV_THRESHOLD ? Math.sign(y) : 0,
    dash: edge(BUTTON.A) || edge(BUTTON.LT),
    swing: edge(BUTTON.X) || edge(BUTTON.RT),
    flare: edge(BUTTON.RB) || edge(BUTTON.Y),
    pause: edge(BUTTON.MENU),
    confirm: edge(BUTTON.A),
    sameSeed: edge(BUTTON.X),
  };
}

export function hasGamepadActivity(pad: Gamepad, previous: Gamepad | null): boolean {
  return pad.buttons.some((_, i) => pressed(pad, i) && !pressed(previous, i)) ||
    [0, 2].some(i => Math.hypot(pad.axes[i] ?? 0, pad.axes[i + 1] ?? 0) > DEADZONE &&
      (pad.axes[i] !== previous?.axes[i] || pad.axes[i + 1] !== previous?.axes[i + 1]));
}

export interface MenuNavigationState {
  navX: number;
  navY: number;
  nextRepeatMs: number;
}

export function readMenuNavigation(
  held: { navX: number; navY: number }, nowMs: number, previous: MenuNavigationState | null = null,
): { navX: number; navY: number; state: MenuNavigationState } {
  const { navX, navY } = held;
  const changed = navX !== previous?.navX || navY !== previous?.navY;
  const active = navX !== 0 || navY !== 0;
  const due = active && (changed || nowMs >= previous!.nextRepeatMs);
  const nextRepeatMs = changed ? nowMs + FIRST_REPEAT_MS
    : due ? nowMs + NEXT_REPEAT_MS : previous!.nextRepeatMs;
  return { navX: due ? navX : 0, navY: due ? navY : 0, state: { navX, navY, nextRepeatMs } };
}
