// Expected exports:
// src/input: readKeyboard(codes: ReadonlySet<string>): { moveX: number; moveY: number }.
// src/player: createPlayer(x: number, y: number): Player (exposes x and y).
// src/player: stepPlayer(player: Player, input: { moveX: number; moveY: number; dash?: boolean }, dt: number): void.

import { describe, expect, it } from 'vitest';
import { readKeyboard } from '../../src/input';
import { createPlayer, stepPlayer } from '../../src/player';

const DT = 1 / 60;
const START_X = 160;
const START_Y = 90;

describe('responsive keyboard controls', () => {
  it('moves on the next step while a key is held and stops on release', () => {
    const player = createPlayer(START_X, START_Y);
    const held = new Set(['ArrowRight']);

    stepPlayer(player, readKeyboard(held), DT);
    const firstX = player.x;
    expect(firstX).toBeGreaterThan(START_X);

    stepPlayer(player, readKeyboard(held), DT);
    const lastX = player.x;
    expect(lastX).toBeGreaterThan(firstX);
    expect(player.y).toBe(START_Y);

    held.delete('ArrowRight');
    stepPlayer(player, readKeyboard(held), DT);
    expect(player.x).toBe(lastX);
    expect(player.y).toBe(START_Y);
  });

  it.each([
    { direction: 'right', keys: ['ArrowRight'], x: 1, y: 0 },
    { direction: 'up', keys: ['ArrowUp'], x: 0, y: -1 },
    { direction: 'left', keys: ['ArrowLeft'], x: -1, y: 0 },
    { direction: 'down', keys: ['ArrowDown'], x: 0, y: 1 },
    { direction: 'up-right', keys: ['ArrowUp', 'ArrowRight'], x: 1, y: -1 },
    { direction: 'up-left', keys: ['ArrowUp', 'ArrowLeft'], x: -1, y: -1 },
    { direction: 'down-left', keys: ['ArrowDown', 'ArrowLeft'], x: -1, y: 1 },
    { direction: 'down-right', keys: ['ArrowDown', 'ArrowRight'], x: 1, y: 1 },
  ])('moves $direction at the same speed as straight movement', ({ keys, x, y }) => {
    const straight = createPlayer(START_X, START_Y);
    stepPlayer(straight, readKeyboard(new Set(['ArrowRight'])), DT);
    const distance = straight.x - START_X;
    expect(distance).toBeGreaterThan(0);

    const player = createPlayer(START_X, START_Y);
    stepPlayer(player, readKeyboard(new Set(keys)), DT);

    const directionLength = Math.hypot(x, y);
    expect((player.x - START_X) / distance).toBeCloseTo(x / directionLength, 6);
    expect((player.y - START_Y) / distance).toBeCloseTo(y / directionLength, 6);
  });
});
