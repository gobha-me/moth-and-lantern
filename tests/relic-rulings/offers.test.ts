/**
 * #51 offer API (backwards-compatible):
 *   createShrine(room: Room, oil: number, held?: readonly string[]): ShrineState
 *   takeRelic(shrine: ShrineState, id: string, held?: readonly string[]): boolean
 * Optional arguments default to an empty inventory for ML-05/10/11 callers.
 * Room.shrineOffers remains the two-card empty-inventory preview. The
 * generated room must carry enough deterministic per-shrine information to
 * draw the same seeded order and filter held IDs at opening; implementation
 * may choose the RNG/hash/storage. No mutation of generated Room/held input.
 * takeRelic checks current held inventory even if it differs from opening
 * inventory, and rejecting an already-held offer must not resolve/spend.
 * The actual UI must call these APIs with live inventory. Resolved shrine
 * re-entry must preserve #53's original choice/cards, not grant another.
 * ARETE ambiguities: fewer than two eligible IDs (unreachable in a normal
 * three-shrine run), exact shuffle algorithm and seed compatibility after
 * pool changes, and summary copy for pool changes; not asserted here.
 */
import { describe, expect, it } from 'vitest';
import { generateRun, type Room } from '../../src/run';
import { RELICS } from '../../src/relics';
import { createShrine, takeRelic, brighten, type ShrineState } from '../../src/shrine';

const open: (room: Room, oil: number, held?: readonly string[]) => ShrineState = createShrine;
const take: (shrine: ShrineState, id: string, held?: readonly string[]) => boolean = takeRelic;
const pool = RELICS.map(r => r.id);
const roomsFor = (seed: string) => generateRun(seed).floors.map(f => f.rooms.find(r => r.id === f.endRoomId)!);
const seeds = Array.from({ length: 96 }, (_, i) => `relic-rulings-${i}`);

describe('per-shrine seeded offers filtered at opening', () => {
  it('draws two distinct implemented relics, never held; skipped relics can recur', () => {
    const seen = new Set<string>();
    let skippedReturns = false;
    for (const seed of seeds) {
      const held: string[] = [];
      const skipped = new Set<string>();
      const rooms = roomsFor(seed);
      const before = structuredClone(rooms);
      for (const room of rooms) {
        const shrine = open(room, 60, Object.freeze([...held]));
        expect(shrine.offers, seed).toHaveLength(2);
        expect(new Set(shrine.offers).size, seed).toBe(2);
        for (const id of shrine.offers) {
          expect(pool, seed).toContain(id);
          expect(held, seed).not.toContain(id);
          seen.add(id);
          if (skipped.has(id)) skippedReturns = true;
        }
        const [pick, skip] = shrine.offers;
        expect(take(shrine, pick, held)).toBe(true);
        held.push(pick);
        skipped.add(skip);
      }
      expect(rooms).toEqual(before);
      expect(new Set(held).size).toBe(3);
    }
    expect([...seen].sort()).toEqual([...pool].sort());
    expect(skippedReturns).toBe(true);
  });

  it('replays the same choices, filters the pre-existing shuffle rather than reshuffling survivors', () => {
    let choiceChangesLaterOffers = false;
    for (const seed of seeds) {
      const [first, second] = roomsFor(seed);
      const baseline = open(second, 60, []).offers;
      const firstOffers = open(first, 60, []).offers;
      const [a, b] = firstOffers;
      const afterChoice = (id: string | null) => {
        const [r1, r2] = roomsFor(seed);
        const shrine = open(r1, 60, []);
        const held: string[] = [];
        if (id === null) expect(brighten(shrine)).toBe(true);
        else { expect(take(shrine, id, held)).toBe(true); held.push(id); }
        return open(r2, 60, held).offers;
      };
      expect(afterChoice(null)).toEqual(baseline);
      const left = afterChoice(a), right = afterChoice(b);
      expect(afterChoice(a)).toEqual(left);
      expect(afterChoice(b)).toEqual(right);
      for (const [id, offers] of [[a, left], [b, right]] as const) {
        expect(offers).not.toContain(id);
        expect(offers.slice(0, baseline.filter(x => x !== id).length)).toEqual(baseline.filter(x => x !== id));
      }
      if (JSON.stringify(left) !== JSON.stringify(right)) choiceChangesLaterOffers = true;
      // Recover the next two ranks by filtering the initial pair. Removing
      // only one earlier rank must promote the same next eligible ID.
      const next = open(second, 60, baseline).offers;
      expect(next).toHaveLength(2);
      expect(next.every(id => !baseline.includes(id))).toBe(true);
      expect(open(second, 60, [baseline[0]]).offers).toEqual([baseline[1], next[0]]);
      expect(open(second, 60, [baseline[1]]).offers).toEqual([baseline[0], next[0]]);
    }
    expect(choiceChangesLaterOffers).toBe(true);
  });

  it('takeRelic rejects a stale offered id now held, atomically, without blocking the other choice', () => {
    const shrine = open(roomsFor('duplicate-guard')[0], 60, []);
    const [alreadyHeld, fresh] = shrine.offers;
    const held = Object.freeze([alreadyHeld]);
    const before = structuredClone(shrine);
    expect(take(shrine, alreadyHeld, held)).toBe(false);
    expect(shrine).toEqual(before);
    expect(take(shrine, fresh, held)).toBe(true);
    expect(shrine.relicId).toBe(fresh);
    expect(shrine.resolved).toBe(true);
    expect(shrine.oil).toBe(60);
    expect(held).toEqual([alreadyHeld]);
  });
});
