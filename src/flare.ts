import { applyOilEvent } from './combat';
import { getRelicState, mothDecoySeconds } from './relics';
import type { Player } from './player';

export const FLARE_RADIUS = 48;
export const FLARE_STAGGER_SECONDS = 0.5;
const FLARE_KNOCKBACK_DISTANCE = 24;
const PLACEHOLDER_MOTH_DECOY_OFFSET = 0;

interface Position {
  x: number;
  y: number;
}

interface FlareEnemy extends Position {
  staggerRemaining: number;
}

export interface SporeCloud extends Position {
  kind: 'sporeling' | 'boss-volley';
  lifetimeRemaining: number;
  drain: number;
}

export function flare(
  player: Player,
  enemies: readonly FlareEnemy[],
  sporeClouds: readonly SporeCloud[],
): void {
  if (player.runEnded) return;

  applyOilEvent(player, 'flare');
  const lifetimeRemaining = mothDecoySeconds(player.relics ?? []);
  // Placeholder placement: leave the lure at the flare origin.
  if (lifetimeRemaining > 0) {
    const state = getRelicState(player);
    state.mothDecoys = [...state.mothDecoys, {
      x: player.x + player.facingX * PLACEHOLDER_MOTH_DECOY_OFFSET,
      y: player.y + player.facingY * PLACEHOLDER_MOTH_DECOY_OFFSET,
      lifetimeRemaining,
    }];
  }

  for (const cloud of sporeClouds) {
    const dx = cloud.x - player.x;
    const dy = cloud.y - player.y;
    const distance = Math.hypot(dx, dy);
    if (distance > FLARE_RADIUS) continue;

    const directionX = distance === 0 ? player.facingX : dx / distance;
    const directionY = distance === 0 ? player.facingY : dy / distance;
    cloud.x = player.x + directionX * FLARE_RADIUS;
    cloud.y = player.y + directionY * FLARE_RADIUS;
  }

  for (const enemy of enemies) {
    const dx = enemy.x - player.x;
    const dy = enemy.y - player.y;
    const distance = Math.hypot(dx, dy);
    if (distance > FLARE_RADIUS) continue;

    // An overlapping enemy has no radial direction, so use the player's facing.
    const directionX = distance === 0 ? player.facingX : dx / distance;
    const directionY = distance === 0 ? player.facingY : dy / distance;
    enemy.x += directionX * FLARE_KNOCKBACK_DISTANCE;
    enemy.y += directionY * FLARE_KNOCKBACK_DISTANCE;

    if (enemy.staggerRemaining <= 0) {
      enemy.staggerRemaining = FLARE_STAGGER_SECONDS;
    }
  }
}
