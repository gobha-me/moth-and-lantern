import { HIT_GRACE_SECONDS, type Player } from './player';
import {
  dewdropRestore, extraFlareCost, extraHitDrain, extraSwingRecovery, getRelicState,
  oilCap, outgoingDamageMultiplier, petalShieldCharges, storeReservoirOil, swingReachMultiplier,
} from './relics';

export const SWING_ARC = { reach: 26, halfAngle: Math.PI / 3 } as const;

// Unspecified base recovery: preserve ungated ordinary swings.
const PLACEHOLDER_BASE_SWING_RECOVERY = 0;
export function swingRecoverySeconds(held: readonly string[]): number {
  return PLACEHOLDER_BASE_SWING_RECOVERY + extraSwingRecovery(held);
}

// Unspecified reservoir deposit and shield edge-case policies.
const PLACEHOLDER_RESERVOIR_OVERFLOW_SOURCES: readonly OilSource[] = ['pollen', 'dewdrop'];
function placeholderShieldStorageDebit(stored: number, drain: number): number {
  return Math.min(stored, drain);
}

const SWING_DAMAGE = 10;
export const ENEMY_HITTABLE_RADIUS = 7;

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

// Glass Wick interaction: only accepted discrete, dash-blockable hits
// count; terrain, continuous exposure/latch drain and voluntary spending do not.
const DISCRETE_HIT_SOURCES: readonly OilSource[] = [
  'enemy-contact', 'enemy-projectile', 'boss-hit', 'sporeling-burst',
];

interface Enemy {
  x: number;
  y: number;
  health: number;
}

// Distance from the centre to the closed finite sector, in facing-local coordinates.
function sectorDistance(forward: number, lateral: number, distance: number, reach: number): number {
  const cosine = Math.cos(SWING_ARC.halfAngle);
  if (forward >= distance * cosine) return Math.max(0, distance - reach);
  const sine = Math.sin(SWING_ARC.halfAngle);
  // Outside the wedge, the nearest point lies on the nearer straight edge.
  // Clamping its projection to [0, reach] includes both the apex and corner.
  const side = Math.abs(lateral);
  const along = Math.max(0, Math.min(reach, forward * cosine + side * sine));
  return Math.hypot(forward - along * cosine, side - along * sine);
}

export function swing(player: Player, enemies: readonly Enemy[], hittableRadius = ENEMY_HITTABLE_RADIUS): void {
  const state = getRelicState(player);
  if (player.runEnded || state.swingRecoveryRemaining > 0) return;
  const held = player.relics ?? [];
  state.swingRecoveryRemaining = swingRecoverySeconds(held);
  const reach = SWING_ARC.reach * swingReachMultiplier(held);
  const damage = SWING_DAMAGE * outgoingDamageMultiplier(held, player.oil);
  for (const enemy of enemies) {
    const dx = enemy.x - player.x;
    const dy = enemy.y - player.y;
    const distance = Math.hypot(dx, dy);
    const forward = dx * player.facingX + dy * player.facingY;

    const lateral = dy * player.facingX - dx * player.facingY;
    // Keep the boss's original point-target predicate exactly. For regular
    // bodies allow only a tiny floating-point tolerance at tangency.
    const hit = hittableRadius === 0
      ? distance <= reach && forward >= distance * Math.cos(SWING_ARC.halfAngle)
      : sectorDistance(forward, lateral, distance, reach) <= hittableRadius + 8 * Number.EPSILON * Math.max(distance, reach);
    if (hit) {
      enemy.health -= damage;
    }
  }
}

export function changeOil(player: Player, amount: number): void {
  if (player.runEnded) return;

  player.oil = Math.max(0, Math.min(oilCap(player.relics ?? []), player.oil + amount));
  player.runEnded = player.oil === 0;
}

// Unspecified entry/shield edge cases: continuous exposure stays live, and
// a shield-absorbed hit counts as a resolved discrete hit for grace.
const PLACEHOLDER_SHIELD_ABSORPTION_ARMS_HIT_GRACE = true;
const PLACEHOLDER_ENTRY_GRACE_BLOCKS_CONTINUOUS_DRAIN = false;

export function applyContinuousDrain(player: Player, drain: number): void {
  if (PLACEHOLDER_ENTRY_GRACE_BLOCKS_CONTINUOUS_DRAIN && player.entryGraceRemaining > 0) return;
  changeOil(player, -drain);
}

export function applyHit(player: Player, damage: number): void {
  if (player.runEnded || player.dashRemaining > 0 ||
      player.entryGraceRemaining > 0 || player.hitGraceRemaining > 0) return;
  const held = player.relics ?? [];
  const state = getRelicState(player);
  const drain = damage + extraHitDrain(held);
  if (drain > 0 && petalShieldCharges(held) && !state.petalShieldUsed) {
    state.petalShieldUsed = true;
    // Placeholder: all existing discrete hits qualify; insufficient storage
    // pays what it can, and the shield absorbs the remainder.
    state.storedOil -= placeholderShieldStorageDebit(state.storedOil, drain);
    if (PLACEHOLDER_SHIELD_ABSORPTION_ARMS_HIT_GRACE) player.hitGraceRemaining = HIT_GRACE_SECONDS;
    return;
  }
  changeOil(player, -drain);
  if (drain > 0) player.hitGraceRemaining = HIT_GRACE_SECONDS;
}

export function applyOilEvent(player: Player, source: OilSource): void {
  const held = player.relics ?? [];
  const amount = source === 'dewdrop' ? dewdropRestore(held)
    : source === 'flare' ? OIL_CHANGES.flare - extraFlareCost(held)
    : OIL_CHANGES[source];
  if (DISCRETE_HIT_SOURCES.includes(source)) {
    applyHit(player, -amount);
    return;
  }

  // Placeholder deposit rule: only otherwise-wasted pickup oil is banked.
  if (PLACEHOLDER_RESERVOIR_OVERFLOW_SOURCES.includes(source)) {
    storeReservoirOil(player, Math.max(0, player.oil + amount - oilCap(held)));
  }
  changeOil(player, amount);
}
