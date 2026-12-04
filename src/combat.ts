import { MAX_OIL, type Player } from './player';

export const SWING_ARC = { reach: 26, halfAngle: Math.PI / 3 } as const;

const SWING_DAMAGE = 10;
const SWING_COSINE = Math.cos(SWING_ARC.halfAngle);

const OIL_CHANGES = {
  'enemy-contact': -12,
  'enemy-projectile': -12,
  thorns: -8,
  'acid-dew': -8,
  'sporeling-burst': -10,
  flare: -8,
  'boss-hit': -15,
  pollen: 4,
  dewdrop: 20,
} as const;

export type OilSource = keyof typeof OIL_CHANGES;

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

export function changeOil(player: Player, amount: number): void {
  if (player.runEnded) return;

  player.oil = Math.max(0, Math.min(MAX_OIL, player.oil + amount));
  player.runEnded = player.oil === 0;
}

export function applyHit(player: Player, damage: number): void {
  if (player.dashRemaining === 0) changeOil(player, -damage);
}

export function applyOilEvent(player: Player, source: OilSource): void {
  const amount = OIL_CHANGES[source];
  if (
    source === 'enemy-contact' ||
    source === 'enemy-projectile' ||
    source === 'boss-hit' ||
    source === 'sporeling-burst'
  ) {
    applyHit(player, -amount);
    return;
  }

  changeOil(player, amount);
}
