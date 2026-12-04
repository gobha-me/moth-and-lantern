import type { Player } from './player';

export const SWING_ARC = { reach: 26, halfAngle: Math.PI / 3 } as const;

const SWING_DAMAGE = 10;
const SWING_COSINE = Math.cos(SWING_ARC.halfAngle);

interface Enemy {
  x: number;
  y: number;
  health: number;
}

export function swing(player: Player, enemies: readonly Enemy[]): void {
  for (const enemy of enemies) {
    const dx = enemy.x - player.x;
    const dy = enemy.y - player.y;
    const distance = Math.hypot(dx, dy);
    const forward = dx * player.facingX + dy * player.facingY;

    if (distance <= SWING_ARC.reach && forward >= distance * SWING_COSINE) {
      enemy.health -= SWING_DAMAGE;
    }
  }
}

export function applyHit(player: Player, damage: number): void {
  if (player.dashRemaining === 0) player.oil -= damage;
}
