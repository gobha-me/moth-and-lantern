import { changeOil } from './combat';
import { createRelicState, dashOilCost, emberTrailSeconds, type RelicState } from './relics';

const WALK_SPEED = 75;
const DASH_SPEED = 220;

export const PLAYER_HURTBOX_RADIUS = 4;
export const MAX_OIL = 100;
export const DASH_IFRAME_SECONDS = 0.18;
export const ENTRY_GRACE_SECONDS = 0.6;
export const HIT_GRACE_SECONDS = 0.4;

// Placeholder boundary ordering: age before combat, snapping floating-point dust to zero.
const PLACEHOLDER_TIMER_EPSILON = 1e-9;
export function ageGraceTimer(remaining: number, dt: number): number {
  return remaining - dt <= PLACEHOLDER_TIMER_EPSILON ? 0 : remaining - dt;
}

export interface Player {
  x: number;
  y: number;
  oil: number;
  // Live runs share this inventory with the run state; standalone players need no relics.
  relics?: readonly string[];
  relicState: RelicState;
  runEnded: boolean;
  facingX: number;
  facingY: number;
  dashRemaining: number;
  entryGraceRemaining: number;
  hitGraceRemaining: number;
}

interface PlayerInput {
  moveX: number;
  moveY: number;
  dash?: boolean;
}

export function createPlayer(x: number, y: number): Player {
  return { x, y, oil: MAX_OIL, relicState: createRelicState(), runEnded: false, facingX: 1, facingY: 0, dashRemaining: 0,
    entryGraceRemaining: 0, hitGraceRemaining: 0 };
}

export function stepPlayer(player: Player, { moveX, moveY, dash }: PlayerInput, dt: number): void {
  if (player.runEnded) return;

  player.entryGraceRemaining = ageGraceTimer(player.entryGraceRemaining, dt);
  player.hitGraceRemaining = ageGraceTimer(player.hitGraceRemaining, dt);
  const state = player.relicState;
  state.swingRecoveryRemaining = Math.max(0, state.swingRecoveryRemaining - dt);
  if (state.swingRecoveryRemaining < 1e-9) state.swingRecoveryRemaining = 0;
  const held = player.relics ?? [];

  const length = Math.hypot(moveX, moveY);
  const directionX = length > 0 ? moveX / length : player.facingX;
  const directionY = length > 0 ? moveY / length : player.facingY;

  if (dash && player.dashRemaining === 0) {
    player.facingX = directionX;
    player.facingY = directionY;
    player.dashRemaining = DASH_IFRAME_SECONDS;
    const cost = dashOilCost(held);
    if (cost) changeOil(player, -cost);
  }

  const dashTime = Math.min(dt, player.dashRemaining);
  const from = { x: player.x, y: player.y };
  player.x += player.facingX * DASH_SPEED * dashTime;
  player.y += player.facingY * DASH_SPEED * dashTime;
  player.dashRemaining -= dashTime;
  const lifetimeRemaining = emberTrailSeconds(held);
  if (dashTime > 0 && lifetimeRemaining > 0) {
    state.emberTrails = [...state.emberTrails,
      { from, to: { x: player.x, y: player.y }, lifetimeRemaining }];
  }

  const walkTime = dt - dashTime;
  if (walkTime > 0 && length > 0) {
    player.facingX = directionX;
    player.facingY = directionY;
    player.x += directionX * WALK_SPEED * walkTime;
    player.y += directionY * WALK_SPEED * walkTime;
  }
}
