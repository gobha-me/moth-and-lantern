/**
 * ML-11a pure TypeScript contract — src/relics.ts (no DOM or mutable run state).
 *
 * export type RelicId = 'glass-wick' | 'ember-trail' | 'nightcloak' |
 *   'dew-reservoir' | 'long-chain' | 'steady-flame' | 'moth-dust' |
 *   'black-glass' | 'petal-shield' | 'pollen-chorus';
 * export const RELICS: readonly { id: RelicId; name: string }[];
 * type Held = readonly string[]; // existing runState.relics, including opaque IDs
 * export function hasRelic(held: Held, id: string): boolean;
 * export function lightRadiusMultiplier(held: Held): number;
 * export const STEADY_FLAME_FLOOR_RADIUS: number; // native pixels, ~25% of short side
 * export function lightRadiusFloor(held: Held): number | null;
 * export function oilCap(held: Held): number;
 * export function extraHitDrain(held: Held): number;
 * export function outgoingDamageMultiplier(held: Held, oil: number): number;
 * export function allowsChase(held: Held, kind: EnemyKind, distance: number, radius: number): boolean;
 * export function allowsPollenAttraction(held: Held, distance: number, radius: number): boolean;
 * export function shrineWarning(held: Held, offeredId: string): string | null;
 *
 * EnemyKind comes from src/run. Distances/radii are native pixels. The first
 * four wave effects are Glass Wick, Nightcloak, Steady Flame and Black Glass.
 * Registry names identify the DESIGN §5 entries, not mandated UI display copy.
 * Helpers take the current inventory, not a global singleton; neutral values
 * are multiplier 1, floor override null, normal cap MAX_OIL, extra drain 0.
 * The existing systems should consume these helpers: effective lantern radius
 * (lighting), oil changes including shrine acquisition/refills (combat/shrine),
 * accepted hits (not flares or other spending), outgoing swing damage (combat),
 * enemy chase and pollen attraction (enemies), and offer-specific warning (UI).
 * The floor is a minimum, not a fixed radius at every oil level; its exact
 * value is tunable and read from the exported constant. No test chooses the
 * order of Glass Wick multiplication and Steady Flame flooring when combined.
 *
 * allowsChase and allowsPollenAttraction are additional Nightcloak gates, not
 * complete AI/collection policies. True means defer to the ordinary rules;
 * e.g. a Lurewing still obeys its own wake condition, and baseline pollen can
 * still collect only within the normal radius. False forbids pursuit/attraction
 * outside the current radius. No new outside-radius pollen flight, movement
 * speed, or aggro memory is prescribed. No exact boundary tick is prescribed.
 *
 * generateRun(seed) continues to provide deterministic, distinct real registry
 * IDs in Room.shrineOffers (two per shrine per ML-10, never more). Whether to
 * include the six later-wave entries in the offer pool is an open Arete
 * decision; they must be registered, but no test requires their effects or
 * their appearance in offers. Cross-shrine duplicates and combined radius
 * rules beyond the individual relics are not specified here.
 */

import { describe, expect, it } from 'vitest';
import { lightRadiusForOil } from '../../src/lighting';
import { MAX_OIL } from '../../src/player';
import { generateRun } from '../../src/run';
import {
  RELICS,
  STEADY_FLAME_FLOOR_RADIUS,
  allowsChase,
  allowsPollenAttraction,
  extraHitDrain,
  hasRelic,
  lightRadiusFloor,
  lightRadiusMultiplier,
  oilCap,
  outgoingDamageMultiplier,
  shrineWarning,
} from '../../src/relics';

const CATALOGUE = [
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
const GLASS = ['glass-wick'] as const;
const NIGHT = ['nightcloak'] as const;
const STEADY = ['steady-flame'] as const;
const BLACK = ['black-glass'] as const;
const EMPTY = [] as const;

describe('ML-11a registry and seeded offers', () => {
  it('registers all ten canonical relics with distinct stable IDs', () => {
    expect(RELICS).toHaveLength(10);
    expect(RELICS.map(({ id, name }) => ({ id, name }))).toEqual(expect.arrayContaining(CATALOGUE));
    expect(new Set(RELICS.map(({ id }) => id)).size).toBe(10);
  });

  it('recognizes membership independently of other inventories and opaque IDs', () => {
    const held = Object.freeze(['nightcloak', 'opaque-legacy-id', 'black-glass']);
    expect(hasRelic(held, 'nightcloak')).toBe(true);
    expect(hasRelic(held, 'black-glass')).toBe(true);
    expect(hasRelic(held, 'glass-wick')).toBe(false);
    expect(hasRelic(held, 'unknown')).toBe(false);
    expect(hasRelic(EMPTY, 'nightcloak')).toBe(false);
    expect(held).toEqual(['nightcloak', 'opaque-legacy-id', 'black-glass']);
  });

  it('offers real, distinct IDs deterministically on each floor, with seed variety', () => {
    const knownIds = new Set(CATALOGUE.map(({ id }) => id));
    const allOffers = new Set<string>();
    const firstPairs = new Set<string>();
    const offersFor = (seed: string) => generateRun(seed).floors.map(floor => {
      const shrine = floor.rooms.find(room => room.id === floor.endRoomId);
      expect(shrine?.type).toBe('shrine');
      return shrine!.shrineOffers;
    });
    for (let i = 0; i < 64; i++) {
      const seed = `ml11a-offers-${i}`;
      const offers = offersFor(seed);
      expect(offers).toHaveLength(3);
      expect(offersFor(seed)).toEqual(offers);
      for (const pair of offers) {
        expect(pair).toHaveLength(2);
        expect(new Set(pair).size).toBe(2);
        for (const id of pair) {
          expect(knownIds.has(id), `unregistered offer ${id} for ${seed}`).toBe(true);
          allOffers.add(id);
        }
      }
      firstPairs.add(JSON.stringify([...offers[0]].sort()));
    }
    expect(firstPairs.size).toBeGreaterThan(1);
    expect([...allOffers]).toEqual(expect.arrayContaining([...GLASS, ...NIGHT, ...STEADY, ...BLACK]));
  });
});

describe('ML-11a light and oil modifiers', () => {
  it('preserves the no-relic baseline', () => {
    expect(lightRadiusMultiplier(EMPTY)).toBe(1);
    expect(lightRadiusFloor(EMPTY)).toBeNull();
    expect(oilCap(EMPTY)).toBe(MAX_OIL);
    expect(extraHitDrain(EMPTY)).toBe(0);
    expect(outgoingDamageMultiplier(EMPTY, 10)).toBe(1);
  });

  it('Glass Wick gives exactly 25% more radius at the same oil and +4 drain per hit', () => {
    expect(lightRadiusMultiplier(GLASS)).toBe(1.25);
    expect(extraHitDrain(GLASS)).toBe(4);
    expect(lightRadiusFloor(GLASS)).toBeNull();
    expect(oilCap(GLASS)).toBe(MAX_OIL);
    expect(outgoingDamageMultiplier(GLASS, 34)).toBe(1);
    expect(lightRadiusMultiplier(NIGHT)).toBe(1);
    expect(extraHitDrain(STEADY)).toBe(0);
  });

  it('Steady Flame raises the minimum radius to its declared tuning and caps oil at 80', () => {
    expect(Number.isFinite(STEADY_FLAME_FLOOR_RADIUS)).toBe(true);
    expect(STEADY_FLAME_FLOOR_RADIUS).toBeGreaterThan(lightRadiusForOil(0));
    expect(STEADY_FLAME_FLOOR_RADIUS).toBeLessThan(lightRadiusForOil(100));
    expect(lightRadiusFloor(STEADY)).toBe(STEADY_FLAME_FLOOR_RADIUS);
    expect(oilCap(STEADY)).toBe(80);
    expect(lightRadiusMultiplier(STEADY)).toBe(1);
    expect(oilCap(BLACK)).toBe(MAX_OIL);
    expect(lightRadiusFloor(BLACK)).toBeNull();
  });

  it.each([
    [1, 2], [20, 2], [34, 2], [34.999, 2], [35, 1], [35.001, 1], [80, 1], [100, 1],
  ])('Black Glass at %s oil has exactly a %s× outgoing damage multiplier', (oil, multiplier) => {
    expect(outgoingDamageMultiplier(BLACK, oil)).toBe(multiplier);
    expect(outgoingDamageMultiplier(EMPTY, oil)).toBe(1);
    expect(outgoingDamageMultiplier(STEADY, oil)).toBe(1);
  });

  it('the independent Nightcloak + Black Glass synergy keeps doubled damage in dim oil', () => {
    const held = Object.freeze(['nightcloak', 'black-glass']);
    expect(outgoingDamageMultiplier(held, 34)).toBe(2);
    expect(outgoingDamageMultiplier(held, 35)).toBe(1);
    expect(allowsChase(held, 'stinger', 51, 50)).toBe(false);
  });
});

describe('Nightcloak gates', () => {
  it.each(['stinger', 'sporeling'] as const)('blocks %s chase outside the current radius, not inside', kind => {
    for (const radius of [32, 60]) {
      expect(allowsChase(NIGHT, kind, radius + 1, radius)).toBe(false);
      expect(allowsChase(NIGHT, kind, radius - 1, radius)).toBe(true);
      expect(allowsChase(EMPTY, kind, radius + 1, radius)).toBe(true);
      expect(allowsChase(BLACK, kind, radius + 1, radius)).toBe(true);
      // Moving the radius across the same enemy changes the gate.
      expect(allowsChase(NIGHT, kind, radius + 1, radius + 2)).toBe(true);
    }
  });

  it.each(['lurewing', 'dewleech'] as const)('does not add a chase restriction to %s', kind => {
    expect(allowsChase(NIGHT, kind, 61, 60)).toBe(true);
  });

  it('forbids outside-radius pollen attraction without blocking inside-radius collection', () => {
    for (const radius of [32, 60]) {
      expect(allowsPollenAttraction(NIGHT, radius + 1, radius)).toBe(false);
      expect(allowsPollenAttraction(NIGHT, radius - 1, radius)).toBe(true);
      expect(allowsPollenAttraction(NIGHT, radius + 1, radius + 2)).toBe(true);
      expect(allowsPollenAttraction(EMPTY, radius - 1, radius)).toBe(true);
    }
    // Deliberately no assertion that ordinary pollen flies from outside.
  });
});

describe('Steady Flame + Nightcloak shrine warning (#51)', () => {
  it.each([
    ['steady-flame', 'nightcloak'], ['nightcloak', 'steady-flame'],
  ])('warns on the %s / %s combination in either acquisition order', (held, offered) => {
    expect(shrineWarning([held], offered)).toBe('Steady Flame keeps your light wide, so Nightcloak hides you less.');
    expect(shrineWarning(EMPTY, offered)).toBeNull();
    expect(shrineWarning([held], held)).toBeNull();
    expect(shrineWarning([held], 'black-glass')).toBeNull();
    expect(shrineWarning(['glass-wick'], offered)).toBeNull();
  });
  it.each([[STEADY, BLACK[0]], [BLACK, STEADY[0]]] as const)(
    'does not warn for the former conflict %s / %s', (held, offered) => {
      expect(shrineWarning(held, offered)).toBeNull();
    },
  );
});
