/**
 * #53 / Arete #49: preserve ML-10's atomic choice API with one optional
 * live-cap parameter:
 *   brighten(shrine: ShrineState, cap?: number): boolean
 *   canBrighten(shrine: ShrineState): boolean
 * cap defaults to MAX_OIL; callers holding Steady Flame pass 80.
 * The legacy API names denote the first (non-relic) option, including
 * Move on at cap. Only unresolved shrines accept it. The UI supplies the
 * appropriate label; either variant resolves exactly once.
 * No insufficient-oil behavior flag or positive eligibility gate remains.
 * Zero is covered as an atomic shrine-state boundary, not permission to
 * revive a dead live player. Run-level persistence is covered in e2e.
 */
import { describe, expect, it } from 'vitest';
import { MAX_OIL } from '../../src/player';
import { generateRun } from '../../src/run';
import * as shrine from '../../src/shrine';

const floor = generateRun('shrine-rework-unit').floors[0];
const room = floor.rooms.find(candidate => candidate.id === floor.endRoomId)!;
const STEADY_CAP = 80;

// Backwards-compatible extension; the current one-argument implementation
// accepts this call at runtime but will fail the cap assertions.
const chooseFirst: (state: shrine.ShrineState, cap?: number) => boolean = shrine.brighten;

describe('Arete shrine first-option contract', () => {
  it('retires the insufficient-oil policy flag', () => {
    expect(shrine).not.toHaveProperty('INSUFFICIENT_OIL_BEHAVIOR');
  });

  const cases = [MAX_OIL, STEADY_CAP].flatMap(cap =>
    [0, 1, 24, 25, 38, cap - 1, cap].map(oil => ({ cap, oil })),
  );
  it.each(cases)('resolves at oil $oil / cap $cap without a relic, once only', ({ cap, oil }) => {
    const state = shrine.createShrine(room, oil);
    expect(shrine.isShrineResolved(state)).toBe(false);
    expect(shrine.canBrighten(state)).toBe(true);
    expect(chooseFirst(state, cap)).toBe(true);
    expect(state.oil).toBe(cap);
    expect(state.relicId).toBeNull();
    expect(state.offers).toEqual(room.shrineOffers);
    expect(shrine.isShrineResolved(state)).toBe(true);
    expect(shrine.canBrighten(state)).toBe(false);
    const after = structuredClone(state);
    expect(chooseFirst(state, cap)).toBe(false);
    for (const id of room.shrineOffers) expect(shrine.takeRelic(state, id)).toBe(false);
    expect(state).toEqual(after);
  });

  it.each([MAX_OIL, STEADY_CAP])('taking a relic at cap %i declines Move on and resolves once', cap => {
    const state = shrine.createShrine(room, cap);
    expect(shrine.takeRelic(state, room.shrineOffers[1])).toBe(true);
    expect(state.oil).toBe(cap);
    expect(state.relicId).toBe(room.shrineOffers[1]);
    const after = structuredClone(state);
    expect(shrine.isShrineResolved(state)).toBe(true);
    expect(shrine.canBrighten(state)).toBe(false);
    expect(chooseFirst(state, cap)).toBe(false);
    expect(shrine.takeRelic(state, room.shrineOffers[0])).toBe(false);
    expect(state).toEqual(after);
  });
});
