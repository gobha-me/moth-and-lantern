import { MAX_OIL, type Player } from './player';
import type { EnemyKind } from './run';

export type RelicId =
  | 'glass-wick' | 'ember-trail' | 'nightcloak' | 'dew-reservoir' | 'long-chain'
  | 'steady-flame' | 'moth-dust' | 'black-glass' | 'petal-shield' | 'pollen-chorus';

export const RELICS: readonly { id: RelicId; name: string }[] = [
  { id: 'glass-wick', name: 'Glass Wick' },
  { id: 'ember-trail', name: 'Ember Trail' },
  { id: 'nightcloak', name: 'Nightcloak' },
  { id: 'dew-reservoir', name: 'Dew Reservoir' },
  { id: 'long-chain', name: 'Long Chain' },
  { id: 'steady-flame', name: 'Steady Flame' },
  { id: 'moth-dust', name: 'Moth Dust' },
  { id: 'black-glass', name: 'Black Glass' },
  { id: 'petal-shield', name: 'Petal Shield' },
  { id: 'pollen-chorus', name: 'Pollen Chorus' },
];

type Held = readonly string[];

// Keep below WARDEN_TUNING.brightRadius (46 px) at oil 35 or less.
export const STEADY_FLAME_FLOOR_RADIUS = 45;
const PLACEHOLDER_NIGHTCLOAK_CHASE_KINDS: readonly EnemyKind[] = ['stinger', 'sporeling'];
export const NIGHTCLOAK_PICKUP_MULTIPLIER = 0.5;
const SHRINE_CONFLICT_WARNING = 'Steady Flame keeps your light wide, so Nightcloak hides you less.';

export function hasRelic(held: Held, id: string): boolean {
  return held.includes(id);
}

export function lightRadiusMultiplier(held: Held): number {
  return hasRelic(held, 'glass-wick') ? 1.25 : 1;
}

export function lightRadiusFloor(held: Held): number | null {
  return hasRelic(held, 'steady-flame') ? STEADY_FLAME_FLOOR_RADIUS : null;
}

export function oilCap(held: Held): number {
  return hasRelic(held, 'steady-flame') ? 80 : MAX_OIL;
}

export function extraHitDrain(held: Held): number {
  return hasRelic(held, 'glass-wick') ? 4 : 0;
}

export function outgoingDamageMultiplier(held: Held, oil: number): number {
  return hasRelic(held, 'black-glass') && oil < 35 ? 2 : 1;
}

// Placeholder Nightcloak boundary: equality is inside; gates add no new aggro memory.
export function allowsChase(held: Held, kind: EnemyKind, distance: number, radius: number): boolean {
  return !hasRelic(held, 'nightcloak') || !PLACEHOLDER_NIGHTCLOAK_CHASE_KINDS.includes(kind) || distance <= radius;
}

export function allowsPollenAttraction(held: Held, distance: number, radius: number): boolean {
  return !hasRelic(held, 'nightcloak') || distance <= radius;
}

export function shrineWarning(held: Held, offeredId: string): string | null {
  return (offeredId === 'nightcloak' && hasRelic(held, 'steady-flame')) ||
    (offeredId === 'steady-flame' && hasRelic(held, 'nightcloak'))
    ? SHRINE_CONFLICT_WARNING : null;
}

export const dashOilCost = (held: Held): number => hasRelic(held, 'ember-trail') ? 2 : 0;
export const emberTrailSeconds = (held: Held): number => hasRelic(held, 'ember-trail') ? 2 : 0;
export const reservoirCapacity = (held: Held): number => hasRelic(held, 'dew-reservoir') ? 20 : 0;
export const swingReachMultiplier = (held: Held): number => hasRelic(held, 'long-chain') ? 1.5 : 1;
export const extraSwingRecovery = (held: Held): number => hasRelic(held, 'long-chain') ? 0.15 : 0;
export const extraFlareCost = (held: Held): number => hasRelic(held, 'moth-dust') ? 3 : 0;
export const mothDecoySeconds = (held: Held): number => hasRelic(held, 'moth-dust') ? 3 : 0;
export const petalShieldCharges = (held: Held): number => hasRelic(held, 'petal-shield') ? 1 : 0;
export const extraPollenDrops = (held: Held): number => hasRelic(held, 'pollen-chorus') ? 2 : 0;
export const dewdropRestore = (held: Held): number => hasRelic(held, 'pollen-chorus') ? 10 : 20;

export type Point = { x: number; y: number };
export type EmberTrail = { from: Point; to: Point; lifetimeRemaining: number };
export type MothDecoy = Point & { lifetimeRemaining: number };

export interface RelicState {
  storedOil: number;
  petalShieldUsed: boolean;
  swingRecoveryRemaining: number;
  emberTrails: readonly EmberTrail[];
  mothDecoys: readonly MothDecoy[];
}

export function createRelicState(): RelicState {
  return { storedOil: 0, petalShieldUsed: false, swingRecoveryRemaining: 0, emberTrails: [], mothDecoys: [] };
}

export function getRelicState(player: Player): RelicState {
  return player.relicState;
}

export function storeReservoirOil(player: Player, offeredOil: number): number {
  if (!Number.isFinite(offeredOil) || offeredOil <= 0 || player.runEnded) return 0;
  const state = getRelicState(player);
  const accepted = Math.min(offeredOil, Math.max(0, reservoirCapacity(player.relics ?? []) - state.storedOil));
  state.storedOil += accepted;
  return accepted;
}

export function resetPetalShieldForRoom(player: Player): void {
  getRelicState(player).petalShieldUsed = false;
}

export function resetRoomRelicEffects(player: Player): void {
  resetPetalShieldForRoom(player);
  const state = getRelicState(player);
  state.emberTrails = [];
  state.mothDecoys = [];
}

// Unspecified tuning: continuous, non-stacking damage within a capsule around
// the actual dash path; a nearby free Stinger/Sporeling pursues the closest lure.
export const PLACEHOLDER_EMBER_TRAIL_RADIUS = 3;
const PLACEHOLDER_EMBER_TRAIL_DAMAGE_PER_SECOND = 10;
const PLACEHOLDER_MOTH_DECOY_RANGE = 64;
export const MOTH_DECOY_DRAW_SAMPLE_DISTANCE = 12;
const PLACEHOLDER_MOTH_DECOY_CHASE_KINDS: readonly EnemyKind[] = ['stinger', 'sporeling'];

function distanceToTrail(point: Point, { from, to }: EmberTrail): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1,
    ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared));
  return Math.hypot(point.x - from.x - t * dx, point.y - from.y - t * dy);
}

export function stepRoomRelicEffects(player: Player, enemies: readonly (Point & { health: number })[], dt: number): void {
  const state = getRelicState(player);
  for (const enemy of enemies) {
    if (enemy.health <= 0) continue;
    let burningTime = 0;
    for (const trail of state.emberTrails) {
      if (distanceToTrail(enemy, trail) <= PLACEHOLDER_EMBER_TRAIL_RADIUS) {
        burningTime = Math.max(burningTime, Math.min(dt, trail.lifetimeRemaining));
      }
    }
    enemy.health -= burningTime * PLACEHOLDER_EMBER_TRAIL_DAMAGE_PER_SECOND *
      outgoingDamageMultiplier(player.relics ?? [], player.oil);
  }
  const age = <T extends { lifetimeRemaining: number }>(effect: T): boolean => {
    effect.lifetimeRemaining = Math.max(0, effect.lifetimeRemaining - dt);
    return effect.lifetimeRemaining > 1e-9;
  };
  state.emberTrails = state.emberTrails.filter(age);
  state.mothDecoys = state.mothDecoys.filter(age);
}

export function mothDecoyTarget(player: Player, kind: EnemyKind, point: Point): MothDecoy | undefined {
  if (!PLACEHOLDER_MOTH_DECOY_CHASE_KINDS.includes(kind)) return;
  let closest: MothDecoy | undefined;
  let distance = PLACEHOLDER_MOTH_DECOY_RANGE;
  for (const decoy of getRelicState(player).mothDecoys) {
    const candidate = Math.hypot(point.x - decoy.x, point.y - decoy.y);
    if (candidate <= distance) {
      closest = decoy;
      distance = candidate;
    }
  }
  return closest;
}
