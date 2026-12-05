/**
 * ML-10 pure TypeScript contract — src/shrine.ts (no DOM or global run state).
 *
 * import type { Room } from './run';
 * export interface ShrineState {
 *   readonly offers: readonly string[];
 *   oil: number;
 *   relicId: string | null;
 * }
 * export const BRIGHTEN_COST: number; // 25
 * export const INSUFFICIENT_OIL_BEHAVIOR: 'refuse' | 'allow';
 * export function createShrine(room: Room, oil: number): ShrineState;
 * export function brighten(shrine: ShrineState): boolean;
 * export function takeRelic(shrine: ShrineState, id: string): boolean;
 * export function isShrineResolved(shrine: ShrineState): boolean;
 *
 * Input is a generated shrine Room and live arrival oil. Copy its two offers
 * unchanged; do not generate/reroll offers or interpret relic IDs (ML-11).
 * Initial state is unresolved, at arrival oil, with no selected relic.
 * A choice returns true exactly when accepted, updates the state in place,
 * and resolves it. Brighten charges BRIGHTEN_COST then atomically refills to
 * MAX_OIL; it must not kill a player paying exactly the cost. No relic is
 * awarded. takeRelic is free and accepts either offered ID; it leaves oil
 * unchanged. Rejected calls (unoffered ID or any action after resolution)
 * return false without changing oil, offers, relic ID or resolution.
 *
 * Arete decision pending: with 0 < oil < BRIGHTEN_COST, expose the selected
 * behavior as INSUFFICIENT_OIL_BEHAVIOR ('refuse' without resolving, or
 * 'allow' with the same full-refill outcome). Tests follow that declaration;
 * neither policy is preferred. Leaving without a choice, full-oil brighten
 * availability, and invalid non-shrine input are not specified here.
 * This module describes one shrine's award, not the whole run inventory;
 * the live game banks at most one relic per shrine. No simulation ticks are
 * necessary for these atomic choices.
 */

import { describe, expect, it } from 'vitest';
import { MAX_OIL } from '../../src/player';
import { generateRun, type Room } from '../../src/run';
import {
  BRIGHTEN_COST,
  INSUFFICIENT_OIL_BEHAVIOR,
  brighten,
  createShrine,
  isShrineResolved,
  takeRelic,
  type ShrineState,
} from '../../src/shrine';

function shrineRooms(seed: string): Room[] {
  return generateRun(seed).floors.map((floor) => {
    const room = floor.rooms.find((candidate) => candidate.id === floor.endRoomId);
    if (!room || room.type !== 'shrine') throw new Error('Expected a terminal shrine');
    return room;
  });
}

function firstShrine(): Room {
  return shrineRooms('ml10-bloom')[0];
}

function readState(shrine: ShrineState) {
  return {
    oil: shrine.oil,
    offers: [...shrine.offers],
    relicId: shrine.relicId,
    resolved: isShrineResolved(shrine),
  };
}

describe('Bloom shrine choices', () => {
  it('starts unresolved with arrival oil and exactly the two room offers', () => {
    const room = firstShrine();
    const shrine = createShrine(room, 53);
    expect(shrine.offers).toHaveLength(2);
    expect(new Set(shrine.offers).size).toBe(2);
    expect(readState(shrine)).toEqual({
      oil: 53, offers: room.shrineOffers, relicId: null, resolved: false,
    });
    expect(BRIGHTEN_COST).toBe(25);
  });

  it.each([25, 63])('brightens at %i oil to full without granting a relic and refuses further choices', (oil) => {
    const shrine = createShrine(firstShrine(), oil);
    expect(brighten(shrine)).toBe(true);
    expect(shrine.oil).toBe(MAX_OIL);
    expect(shrine.relicId).toBeNull();
    expect(isShrineResolved(shrine)).toBe(true);

    const after = readState(shrine);
    expect(brighten(shrine)).toBe(false);
    for (const id of after.offers) expect(takeRelic(shrine, id)).toBe(false);
    expect(readState(shrine)).toEqual(after);
  });

  it.each([0, 1])('takes offer index %i for free and refuses both another relic and brighten', (index) => {
    const room = firstShrine();
    const shrine = createShrine(room, 63);
    const picked = room.shrineOffers[index];
    expect(takeRelic(shrine, picked)).toBe(true);
    expect(shrine.oil).toBe(63);
    expect(shrine.relicId).toBe(picked);
    expect(isShrineResolved(shrine)).toBe(true);

    const after = readState(shrine);
    expect(brighten(shrine)).toBe(false);
    for (const id of room.shrineOffers) expect(takeRelic(shrine, id)).toBe(false);
    expect(readState(shrine)).toEqual(after);
  });

  it('rejects an unoffered ID without spending oil or consuming the choice', () => {
    const shrine = createShrine(firstShrine(), 47);
    const before = readState(shrine);
    const unoffered = 'not-an-offer';
    expect(shrine.offers).not.toContain(unoffered);
    expect(takeRelic(shrine, unoffered)).toBe(false);
    expect(readState(shrine)).toEqual(before);
    expect(takeRelic(shrine, shrine.offers[0])).toBe(true);
  });

  it('allows a free relic even at one oil, with opaque non-catalogue IDs', () => {
    const room: Room = { ...firstShrine(), shrineOffers: ['opaque-A', 'opaque-B'] };
    const shrine = createShrine(room, 1);
    expect(shrine.offers).toEqual(room.shrineOffers);
    expect(takeRelic(shrine, 'opaque-B')).toBe(true);
    expect(readState(shrine)).toEqual({
      oil: 1, offers: ['opaque-A', 'opaque-B'], relicId: 'opaque-B', resolved: true,
    });
  });

  it.each([1, 24])('honors the declared insufficient-oil policy at %i oil', (oil) => {
    const shrine = createShrine(firstShrine(), oil);
    const before = readState(shrine);
    expect(['refuse', 'allow']).toContain(INSUFFICIENT_OIL_BEHAVIOR);
    if (INSUFFICIENT_OIL_BEHAVIOR === 'refuse') {
      expect(brighten(shrine)).toBe(false);
      expect(readState(shrine)).toEqual(before);
      expect(takeRelic(shrine, shrine.offers[0])).toBe(true);
      expect(shrine.oil).toBe(oil);
    } else {
      expect(brighten(shrine)).toBe(true);
      expect(shrine.oil).toBe(MAX_OIL);
      expect(shrine.relicId).toBeNull();
      expect(isShrineResolved(shrine)).toBe(true);
      expect(takeRelic(shrine, shrine.offers[0])).toBe(false);
    }
  });
});

describe('Seeded Bloom shrine offers', () => {
  it('reads exactly the offers from each of the three terminal rooms on replay, independently of oil or earlier choices', () => {
    const seed = 'ml10-replay';
    const rooms = shrineRooms(seed);
    const replayRooms = shrineRooms(seed);
    expect(rooms).toHaveLength(3);
    for (const [index, room] of rooms.entries()) {
      const originalOffers = [...room.shrineOffers];
      const shrine = createShrine(room, 72);
      expect(shrine.offers).toEqual(originalOffers);
      expect(shrine.offers).toHaveLength(2);
      expect(new Set(shrine.offers).size).toBe(2);
      expect(takeRelic(shrine, shrine.offers[0])).toBe(true);
      // The chosen offer does not rewrite the seed's data or consume the
      // offers of a freshly initialized shrine in another run.
      expect(room.shrineOffers).toEqual(originalOffers);
      expect(createShrine(room, 39).offers).toEqual(originalOffers);
      const replay = createShrine(replayRooms[index], 39);
      expect(replay.offers).toEqual(originalOffers);
      expect(isShrineResolved(replay)).toBe(false);
      expect(replay.relicId).toBeNull();
    }
  });

  it('can vary the offered pairs across seeds, without assuming any specific placeholder IDs', () => {
    const pairs = new Set<string>();
    for (let i = 0; i < 16; i++) {
      const room = shrineRooms(`ml10-variation-${i}`)[0];
      const shrine = createShrine(room, 55);
      expect(shrine.offers).toEqual(room.shrineOffers);
      pairs.add(JSON.stringify([...shrine.offers].sort()));
    }
    expect(pairs.size).toBeGreaterThan(1);
  });
});
