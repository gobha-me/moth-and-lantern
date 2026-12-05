const WALK_SPEED = 75;
const DASH_SPEED = 220;

export const MAX_OIL = 100;
export const DASH_IFRAME_SECONDS = 0.18;

export interface Player {
  x: number;
  y: number;
  oil: number;
  // Live runs share this inventory with the run state; standalone players need no relics.
  relics?: readonly string[];
  runEnded: boolean;
  facingX: number;
  facingY: number;
  dashRemaining: number;
}

interface PlayerInput {
  moveX: number;
  moveY: number;
  dash?: boolean;
}

export function createPlayer(x: number, y: number): Player {
  return { x, y, oil: MAX_OIL, runEnded: false, facingX: 1, facingY: 0, dashRemaining: 0 };
}

export function stepPlayer(player: Player, { moveX, moveY, dash }: PlayerInput, dt: number): void {
  if (player.runEnded) return;

  const length = Math.hypot(moveX, moveY);
  const directionX = length > 0 ? moveX / length : player.facingX;
  const directionY = length > 0 ? moveY / length : player.facingY;

  if (dash && player.dashRemaining === 0) {
    player.facingX = directionX;
    player.facingY = directionY;
    player.dashRemaining = DASH_IFRAME_SECONDS;
  }

  const dashTime = Math.min(dt, player.dashRemaining);
  player.x += player.facingX * DASH_SPEED * dashTime;
  player.y += player.facingY * DASH_SPEED * dashTime;
  player.dashRemaining -= dashTime;

  const walkTime = dt - dashTime;
  if (walkTime > 0 && length > 0) {
    player.facingX = directionX;
    player.facingY = directionY;
    player.x += directionX * WALK_SPEED * walkTime;
    player.y += directionY * WALK_SPEED * walkTime;
  }
}
