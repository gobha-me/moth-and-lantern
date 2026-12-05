import { MAX_OIL } from './player';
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

// Placeholder tuning: 25% of the 180 native-pixel short side.
export const STEADY_FLAME_FLOOR_RADIUS = 45;
const PLACEHOLDER_NIGHTCLOAK_CHASE_KINDS: readonly EnemyKind[] = ['stinger', 'sporeling'];
const SHRINE_CONFLICT_WARNING = 'Black Glass wants you dim';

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
  return (offeredId === 'black-glass' && hasRelic(held, 'steady-flame')) ||
    (offeredId === 'steady-flame' && hasRelic(held, 'black-glass'))
    ? SHRINE_CONFLICT_WARNING : null;
}
