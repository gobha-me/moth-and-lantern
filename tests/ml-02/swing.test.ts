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
    const outsideAngle = enemyAt(reach / 2, halfAngle + (Math.PI - halfAngle) / 8);
    const behind = enemyAt(reach / 2, Math.PI);
    const beyondReach = enemyAt(reach * 2, 0);

    swing(player, [inside, outsideAngle, behind, beyondReach]);

    expect(inside.health).toBeLessThan(initialHealth);
    expect(outsideAngle.health).toBe(initialHealth);
    expect(behind.health).toBe(initialHealth);
    expect(beyondReach.health).toBe(initialHealth);
  });
});
