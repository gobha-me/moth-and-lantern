import { applyOilEvent } from './combat';
import type { Player } from './player';

// Temporary values until the flare's range, stagger, and knockback are tuned.
export const FLARE_RADIUS = 48;
export const FLARE_STAGGER_SECONDS = 0.35;
const FLARE_KNOCKBACK_DISTANCE = 16;

interface Position {
  x: number;
  y: number;
}

interface FlareEnemy extends Position {
  staggerRemaining: number;
}

export function flare(
  player: Player,
  enemies: readonly FlareEnemy[],
  sporeClouds: Position[],
): void {
  if (player.runEnded) return;

  applyOilEvent(player, 'flare');

  for (let i = sporeClouds.length - 1; i >= 0; i--) {
    const cloud = sporeClouds[i];
    if (Math.hypot(cloud.x - player.x, cloud.y - player.y) <= FLARE_RADIUS) {
      sporeClouds.splice(i, 1);
    }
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
