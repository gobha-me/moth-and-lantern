// Expected API in src/flare.ts:
// export const FLARE_RADIUS: number; // 48 native px, about 27% of the 180 px short side
// export const FLARE_STAGGER_SECONDS: number; // 0.5 seconds
// export function flare(
//   player: Player, // from src/player
//   enemies: readonly { x: number; y: number; staggerRemaining: number }[],
//   sporeClouds: readonly SporeCloud[],
// ): void;
// SporeCloud is the shared shape below for Sporeling clouds and boss volleys.
// Flare uses the initial Euclidean distance and includes the radius boundary.
// It pushes enemies outward by 24 native px and sets a new stagger to 0.5 s.
// An active stagger keeps its timer. Exact overlap uses the player's facing.
// Flare moves clouds in place to the radius, preserving lifetime and drain.
// A cloud already on the boundary still receives the position update.
// Each call in an active run pays once through applyOilEvent(player, 'flare'),
// even with no targets or immediately after another flare. A flare that ends
// the run still resolves its targets. Later calls have no effect.
// Route KeyE through the keyboard handler in src/main.ts to this function.
// The browser test in e2e/ml-08-flare.spec.ts reads live oil via window.__ml.getOil().

import { describe, expect, it, vi } from 'vitest';
import * as combat from '../../src/combat';
import { FLARE_RADIUS, FLARE_STAGGER_SECONDS, flare } from '../../src/flare';
import { createPlayer } from '../../src/player';

interface SporeCloud {
  x: number;
  y: number;
  kind: 'sporeling' | 'boss-volley';
  lifetimeRemaining: number;
  drain: number;
}

const KNOCKBACK = 24;

describe('flare', () => {
  it('has a radius of 48 native px at a 180 px short side (about 27%)', () => {
    expect(FLARE_RADIUS).toBe(48);
  });

  it('has a stagger duration of 0.5 seconds', () => {
    expect(FLARE_STAGGER_SECONDS).toBe(0.5);
  });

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

  it('spends 8 oil on each of two consecutive flares with oil remaining', () => {
    const player = createPlayer(160, 90);
    player.oil = 17;

    flare(player, [], []);
    expect(player.oil).toBe(9);

    flare(player, [], []);
    expect(player.oil).toBe(1);
    expect(player.runEnded).toBe(false);
  });

  it.each([8, 3])('resolves targets and ends the run at zero from %i oil', (startingOil) => {
    const player = createPlayer(160, 90);
    player.oil = startingOil;
    const enemy = { x: 170, y: 90, staggerRemaining: 0 };
    const cloud: SporeCloud = { x: 150, y: 90, kind: 'sporeling', lifetimeRemaining: 1.25, drain: 2 };
    const clouds = [cloud];

    flare(player, [enemy], clouds);

    expect.soft(player.oil).toBe(0);
    expect.soft(player.runEnded).toBe(true);
    expect.soft(enemy).toEqual({ x: 170 + KNOCKBACK, y: 90, staggerRemaining: FLARE_STAGGER_SECONDS });
    expect.soft(clouds[0]).toBe(cloud);
    expect(cloud.x).toBe(160 - FLARE_RADIUS);
  });

  it('leaves targets untouched when called after oil depletion ends the run', () => {
    const player = createPlayer(160, 90);
    player.oil = 8;
    flare(player, [], []);
    expect(player.runEnded).toBe(true);

    const enemy = { x: 170, y: 90, staggerRemaining: 0 };
    const cloud: SporeCloud = { x: 150, y: 90, kind: 'boss-volley', lifetimeRemaining: 2.75, drain: 4 };
    const clouds = [cloud];
    const enemyBefore = { ...enemy };
    const cloudBefore = { ...cloud };

    flare(player, [enemy], clouds);

    expect(player.oil).toBe(0);
    expect(player.runEnded).toBe(true);
    expect(enemy).toEqual(enemyBefore);
    expect(clouds).toHaveLength(1);
    expect(clouds[0]).toBe(cloud);
    expect(cloud).toEqual(cloudBefore);
  });

  it('pushes an enemy 24 px radially and staggers it, leaving a farther enemy untouched', () => {
    const player = createPlayer(160, 90);
    const enemy = { x: 151, y: 102, staggerRemaining: 0 };
    const distant = { x: 200, y: 130, staggerRemaining: 0 };
    const distantBefore = { ...distant };

    flare(player, [enemy, distant], []);

    // The initial offset (-9, 12) has length 15 and unit direction (-0.6, 0.8).
    expect.soft(enemy.x).toBeCloseTo(151 - 0.6 * KNOCKBACK, 6);
    expect.soft(enemy.y).toBeCloseTo(102 + 0.8 * KNOCKBACK, 6);
    expect.soft(enemy.staggerRemaining).toBe(FLARE_STAGGER_SECONDS);
    expect(distant).toEqual(distantBefore);
  });

  it('hits an enemy exactly at the radius', () => {
    const player = createPlayer(160, 90);
    const enemy = { x: 160 + FLARE_RADIUS, y: 90, staggerRemaining: 0 };

    flare(player, [enemy], []);

    expect.soft(enemy.x).toBe(160 + FLARE_RADIUS + KNOCKBACK);
    expect(enemy.staggerRemaining).toBe(FLARE_STAGGER_SECONDS);
  });

  it.each([0.2, 0.75])('pushes an enemy while retaining its active %f s stagger', (staggerRemaining) => {
    const player = createPlayer(160, 90);
    const enemy = { x: 150, y: 90, staggerRemaining };

    flare(player, [enemy], []);

    expect.soft(enemy.x).toBe(150 - KNOCKBACK);
    expect(enemy.staggerRemaining).toBe(staggerRemaining);
  });

  it('uses the player facing for an exactly overlapping enemy and cloud', () => {
    const player = createPlayer(160, 90);
    player.facingX = 0;
    player.facingY = -1;
    const enemy = { x: 160, y: 90, staggerRemaining: 0 };
    const cloud: SporeCloud = { x: 160, y: 90, kind: 'sporeling', lifetimeRemaining: 1.25, drain: 2 };
    const clouds = [cloud];

    flare(player, [enemy], clouds);

    expect.soft(enemy).toEqual({ x: 160, y: 90 - KNOCKBACK, staggerRemaining: FLARE_STAGGER_SECONDS });
    expect.soft(clouds[0]).toBe(cloud);
    expect(cloud).toMatchObject({ x: 160, y: 90 - FLARE_RADIUS });
  });

  // The lifetime and drain values are fixture state used to check preservation.
  it.each([
    { kind: 'sporeling', direction: 1, lifetimeRemaining: 1.25, drain: 2 },
    { kind: 'boss-volley', direction: -1, lifetimeRemaining: 2.75, drain: 4 },
  ] as const)('pushes a $kind cloud to the edge and preserves its lifetime and drain', ({
    kind, direction, lifetimeRemaining, drain,
  }) => {
    const player = createPlayer(160, 90);
    const cloud: SporeCloud = {
      x: 160 + 9 * direction,
      y: 90 + 12 * direction,
      kind,
      lifetimeRemaining,
      drain,
    };
    const distant = { ...cloud, x: 200, y: 130 };
    const distantBefore = { ...distant };
    const clouds = [cloud, distant];

    flare(player, [], clouds);

    expect.soft(clouds).toHaveLength(2);
    expect.soft(clouds).toContain(cloud);
    expect.soft(clouds).toContain(distant);
    expect.soft(cloud.x).toBeCloseTo(160 + 0.6 * direction * FLARE_RADIUS, 6);
    expect.soft(cloud.y).toBeCloseTo(90 + 0.8 * direction * FLARE_RADIUS, 6);
    expect.soft(cloud).toMatchObject({ kind, lifetimeRemaining, drain });
    expect(distant).toEqual(distantBefore);
  });

  it('includes a cloud exactly at the radius in the position update', () => {
    const player = createPlayer(160, 90);
    const atEdge: SporeCloud = {
      x: 160 + FLARE_RADIUS, y: 90, kind: 'boss-volley', lifetimeRemaining: 2.75, drain: 4,
    };
    const before = { ...atEdge };
    // A push at the edge leaves the coordinates unchanged. Observe the write
    // to distinguish an inclusive radius check from a strict one.
    const writePosition = vi.fn();
    const cloud = new Proxy(atEdge, {
      set(target, property, value) {
        if (property === 'x' || property === 'y') writePosition();
        return Reflect.set(target, property, value);
      },
    });
    const clouds = [cloud];

    flare(player, [], clouds);

    expect.soft(clouds[0]).toBe(cloud);
    expect.soft(writePosition).toHaveBeenCalled();
    expect(cloud).toEqual(before);
  });
});
