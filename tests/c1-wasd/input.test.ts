// #62: readKeyboard takes physical KeyboardEvent.code values, as before.
// Its axes remain discrete; stepPlayer normalises them (existing ML-02 contract).
// Ambiguities: no new policy for modifier chords or changes to action bindings;
// duplicate bindings for one direction are aliases, not extra movement speed.

import { describe, expect, it } from 'vitest';
import { readKeyboard } from '../../src/input';
import { createPlayer, stepPlayer } from '../../src/player';

const directions = [
  { keys: ['KeyW'], x: 0, y: -1 },
  { keys: ['KeyA'], x: -1, y: 0 },
  { keys: ['KeyS'], x: 0, y: 1 },
  { keys: ['KeyD'], x: 1, y: 0 },
  { keys: ['ArrowUp'], x: 0, y: -1 },
  { keys: ['ArrowLeft'], x: -1, y: 0 },
  { keys: ['ArrowDown'], x: 0, y: 1 },
  { keys: ['ArrowRight'], x: 1, y: 0 },
  { keys: ['KeyW', 'KeyD'], x: 1, y: -1 },
  { keys: ['KeyW', 'KeyA'], x: -1, y: -1 },
  { keys: ['KeyS', 'KeyA'], x: -1, y: 1 },
  { keys: ['KeyS', 'KeyD'], x: 1, y: 1 },
  { keys: ['ArrowUp', 'ArrowRight'], x: 1, y: -1 },
  { keys: ['ArrowUp', 'ArrowLeft'], x: -1, y: -1 },
  { keys: ['ArrowDown', 'ArrowLeft'], x: -1, y: 1 },
  { keys: ['ArrowDown', 'ArrowRight'], x: 1, y: 1 },
  { keys: ['KeyW', 'ArrowRight'], x: 1, y: -1 },
  { keys: ['ArrowUp', 'KeyA'], x: -1, y: -1 },
  { keys: ['KeyS', 'ArrowLeft'], x: -1, y: 1 },
  { keys: ['ArrowDown', 'KeyD'], x: 1, y: 1 },
  { keys: ['KeyW', 'ArrowUp', 'KeyD'], x: 1, y: -1 },
  { keys: ['KeyD', 'ArrowRight'], x: 1, y: 0 },
];

describe('#62 physical movement keys', () => {
  it.each(directions)('$keys maps to ($x, $y) at normal walking speed', ({ keys, x, y }) => {
    const input = readKeyboard(new Set(keys));
    expect(input).toEqual({ moveX: x, moveY: y });

    const startX = 160;
    const startY = 90;
    const dt = 1 / 60;
    const straight = createPlayer(startX, startY);
    stepPlayer(straight, readKeyboard(new Set(['ArrowRight'])), dt);
    const distance = straight.x - startX;
    expect(distance).toBeGreaterThan(0);

    const player = createPlayer(startX, startY);
    stepPlayer(player, input, dt);
    const length = Math.hypot(x, y);
    expect((player.x - startX) / distance).toBeCloseTo(x / length, 6);
    expect((player.y - startY) / distance).toBeCloseTo(y / length, 6);
  });

  it.each([
    { keys: ['KeyA', 'KeyD'], x: 0, y: 0 },
    { keys: ['KeyW', 'KeyS'], x: 0, y: 0 },
    { keys: ['ArrowLeft', 'KeyD'], x: 0, y: 0 },
    { keys: ['ArrowRight', 'KeyA'], x: 0, y: 0 },
    { keys: ['ArrowUp', 'KeyS'], x: 0, y: 0 },
    { keys: ['ArrowDown', 'KeyW'], x: 0, y: 0 },
    { keys: ['ArrowLeft', 'ArrowRight'], x: 0, y: 0 },
    { keys: ['ArrowUp', 'ArrowDown'], x: 0, y: 0 },
    { keys: ['KeyA', 'KeyD', 'KeyW'], x: 0, y: -1 },
    { keys: ['KeyW', 'ArrowDown', 'KeyD'], x: 1, y: 0 },
    { keys: ['KeyA', 'ArrowLeft', 'KeyD'], x: 0, y: 0 },
    { keys: ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'], x: 0, y: 0 },
    { keys: [], x: 0, y: 0 },
    { keys: ['w', 'a', 's', 'd', 'KeyQ', 'KeyZ', 'ShiftLeft', 'ShiftRight', 'Space', 'KeyE', 'Enter'], x: 0, y: 0 },
  ])('$keys resolves to ($x, $y) without extra movement', ({ keys, x, y }) => {
    expect(readKeyboard(new Set(keys))).toEqual({ moveX: x, moveY: y });
  });

  it('keeps an arrow alias held after its WASD counterpart is released, then stops', () => {
    const held = new Set(['KeyW', 'ArrowUp']);
    expect(readKeyboard(held)).toEqual({ moveX: 0, moveY: -1 });
    held.delete('KeyW');
    expect(readKeyboard(held)).toEqual({ moveX: 0, moveY: -1 });
    held.delete('ArrowUp');
    expect(readKeyboard(held)).toEqual({ moveX: 0, moveY: 0 });
  });
});
