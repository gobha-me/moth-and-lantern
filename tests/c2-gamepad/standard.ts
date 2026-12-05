// #70 / DESIGN §7a: Standard Gamepad positional indices, shared by both suites.
export const BUTTON = {
  A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7,
  VIEW: 8, MENU: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15,
} as const;
export const AXIS = { LEFT_X: 0, LEFT_Y: 1, RIGHT_X: 2, RIGHT_Y: 3 } as const;
export const DEADZONE = 0.25;
export const STICK_CLAMP = 0.95;
export const NAV_THRESHOLD = 0.5;
export const TRIGGER_THRESHOLD = 0.5;
export const FIRST_REPEAT_MS = 400;
export const NEXT_REPEAT_MS = 120;
