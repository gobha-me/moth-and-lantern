// Expected API in src/flare.ts:
// export const FLARE_RADIUS: number (positive, finite, in world units).
// export const FLARE_STAGGER_SECONDS: number (positive and finite).
// export function flare(
//   player: Player, // from src/player
//   enemies: readonly { x: number; y: number; staggerRemaining: number }[],
//   sporeClouds: { x: number; y: number }[],
// ): void;
// An active run pays once through applyOilEvent(player, 'flare'), even with
// no targets. The oil model clamps oil to zero and ends the run on depletion.
// Range is Euclidean distance from the player to a target's initial position.
// Flare removes in-range spores from sporeClouds, moves in-range enemies
// radially outward in place, and sets their staggerRemaining timer in seconds
// to FLARE_STAGGER_SECONDS when they were not already staggered. Targets
// beyond FLARE_RADIUS are unaffected.

import { describe, expect, it, vi } from 'vitest';
import * as combat from '../../src/combat';
import { FLARE_RADIUS, FLARE_STAGGER_SECONDS, flare } from '../../src/flare';
import { createPlayer } from '../../src/player';

describe('flare', () => {
  it('charges 8 oil through the oil model even with no targets', () => {
    const player = createPlayer(160, 90);
    player.oil = 60;
    const applyOilEvent = vi.spyOn(combat, 'applyOilEvent');

    try {
      flare(player, [], []);

      expect(applyOilEvent).toHaveBeenCalledTimes(1);
      expect(applyOilEvent).toHaveBeenCalledWith(player, 'flare');
      expect(player.oil).toBe(52);
      expect(player.runEnded).toBe(false);
    } finally {
      applyOilEvent.mockRestore();
    }
  });

  it.each([8, 3])('ends the run at zero when starting with %i oil', (startingOil) => {
    const player = createPlayer(160, 90);
    player.oil = startingOil;

    flare(player, [], []);

    expect(player.oil).toBe(0);
    expect(player.runEnded).toBe(true);
  });

  it('clears nearby spore clouds on both sides of the player', () => {
    expect(Number.isFinite(FLARE_RADIUS)).toBe(true);
    expect(FLARE_RADIUS).toBeGreaterThan(0);
    const player = createPlayer(160, 90);
    const ahead = { x: player.x + FLARE_RADIUS / 2, y: player.y };
    const behind = { x: player.x - FLARE_RADIUS / 2, y: player.y };
    const diagonal = {
      x: player.x + FLARE_RADIUS * 0.8,
      y: player.y + FLARE_RADIUS * 0.8,
    };
    const clouds = [ahead, behind, diagonal];
    const diagonalBefore = { ...diagonal };

    flare(player, [], clouds);

    expect(clouds).toEqual([diagonalBefore]);
  });

  it('pushes and staggers nearby enemies while leaving a farther enemy unaffected', () => {
    expect(Number.isFinite(FLARE_STAGGER_SECONDS)).toBe(true);
    expect(FLARE_STAGGER_SECONDS).toBeGreaterThan(0);
    const player = createPlayer(160, 90);
    const startingOil = player.oil;
    const ahead = { x: player.x + FLARE_RADIUS / 2, y: player.y, staggerRemaining: 0 };
    const behind = {
      x: player.x - FLARE_RADIUS / 4,
      y: player.y + FLARE_RADIUS / 4,
      staggerRemaining: 0,
    };
    const distant = {
      x: player.x - FLARE_RADIUS * 0.8,
      y: player.y + FLARE_RADIUS * 0.8,
      staggerRemaining: 0,
    };
    const playerStart = { x: player.x, y: player.y };
    const nearby = [ahead, behind].map((enemy) => ({ enemy, before: { ...enemy } }));
    const distantBefore = { ...distant };

    flare(player, [ahead, behind, distant], []);

    expect(player.oil).toBe(startingOil - 8);
    for (const { enemy, before } of nearby) {
      const beforeX = before.x - playerStart.x;
      const beforeY = before.y - playerStart.y;
      const afterX = enemy.x - playerStart.x;
      const afterY = enemy.y - playerStart.y;
      const beforeDistance = Math.hypot(beforeX, beforeY);
      const afterDistance = Math.hypot(afterX, afterY);

      expect(afterDistance).toBeGreaterThan(beforeDistance);
      expect(afterX / afterDistance).toBeCloseTo(beforeX / beforeDistance, 6);
      expect(afterY / afterDistance).toBeCloseTo(beforeY / beforeDistance, 6);
      expect(enemy.staggerRemaining).toBe(FLARE_STAGGER_SECONDS);
    }
    expect(distant).toEqual(distantBefore);
  });
});
