// Expected exports:
// src/player: createPlayer(x: number, y: number): Player (exposes x and y).
// src/player: stepPlayer(player: Player, input: { moveX: number; moveY: number; dash?: boolean }, dt: number): void.
// src/combat: SWING_ARC: { reach: number; halfAngle: number } (halfAngle in radians).
// src/combat: swing(player: Player, enemies: readonly { x: number; y: number; health: number }[]): void (updates health).

import { describe, expect, it } from 'vitest';
import { SWING_ARC, swing } from '../../src/combat';
import { createPlayer, stepPlayer } from '../../src/player';

const DT = 1 / 60;

describe('lantern swing', () => {
  it.each([
    { direction: 'right', moveX: 1, moveY: 0, facingAngle: 0 },
    { direction: 'up', moveX: 0, moveY: -1, facingAngle: -Math.PI / 2 },
  ])('damages enemies within the arc when facing $direction', ({ moveX, moveY, facingAngle }) => {
    const player = createPlayer(160, 90);
    stepPlayer(player, { moveX, moveY }, DT);

    const initialHealth = 100;
    const { reach, halfAngle } = SWING_ARC;
    expect(halfAngle).toBeGreaterThan(0);
    const enemyAt = (distance: number, angleOffset: number) => ({
      x: player.x + distance * Math.cos(facingAngle + angleOffset),
      y: player.y + distance * Math.sin(facingAngle + angleOffset),
      health: initialHealth,
    });
    const inside = enemyAt(reach / 2, halfAngle / 2);
    const outsideAngle = enemyAt(reach / 2, halfAngle + Math.PI / 3);
    const behind = enemyAt(reach / 2, Math.PI);
    const beyondReach = enemyAt(reach * 2, 0);

    swing(player, [inside, outsideAngle, behind, beyondReach]);

    expect(inside.health).toBeLessThan(initialHealth);
    expect(outsideAngle.health).toBe(initialHealth);
    expect(behind.health).toBe(initialHealth);
    expect(beyondReach.health).toBe(initialHealth);
  });
});

it('hits a radius-seven body that overlaps the arc, but not beyond reach+7 or behind', () => {
  const player = createPlayer(0, 0);
  const enemyAt = (r: number, angle: number) => ({ x: r * Math.cos(angle), y: r * Math.sin(angle), health: 100 });
  const targets = [
    enemyAt(SWING_ARC.reach + 7, 0),
    enemyAt(20, SWING_ARC.halfAngle + 0.2),
    enemyAt(SWING_ARC.reach + 7.01, 0),
    enemyAt(12, Math.PI),
    enemyAt(7, Math.PI),
    enemyAt(0, 0),
  ];
  swing(player, targets);
  expect(targets.map(enemy => enemy.health)).toEqual([90, 90, 100, 100, 90, 90]);
});

it.each([{ relics: [] }, { relics: ['long-chain'] }])('intersects the finite sector including both corners ($relics)', ({ relics }) => {
  const player = createPlayer(0, 0);
  player.relics = relics;
  const R = SWING_ARC.reach * (relics.includes('long-chain') ? 1.5 : 1);
  const a = SWING_ARC.halfAngle;
  const polar = (r: number, theta: number) => ({ x: r * Math.cos(theta), y: r * Math.sin(theta), health: 100 });
  const targets = [polar(R + 7, 70 * Math.PI / 180), polar(R + 7, 0), polar(R + 7.01, 0),
    polar(6.99, Math.PI), polar(7.01, Math.PI), polar(0, 0)];
  for (const sign of [-1, 1]) {
    const cornerX = R * Math.cos(a), cornerY = sign * R * Math.sin(a);
    // Outwards from the corner in the normal cone between edge and arc normals.
    const corner = (r: number) => ({
      x: cornerX + r * Math.cos(a + Math.PI / 4),
      y: cornerY + sign * r * Math.sin(a + Math.PI / 4), health: 100,
    });
    const edge = (r: number) => ({
      x: R / 2 * Math.cos(a) - r * Math.sin(a),
      y: sign * (R / 2 * Math.sin(a) + r * Math.cos(a)), health: 100,
    });
    targets.push(corner(7), corner(6.99), corner(7.01), edge(7), edge(6.99), edge(7.01));
  }
  swing(player, targets);
  expect(targets.map(t => t.health)).toEqual([100, 90, 100, 90, 100, 90,
    90, 90, 100, 90, 90, 100, 90, 90, 100, 90, 90, 100]);
});
