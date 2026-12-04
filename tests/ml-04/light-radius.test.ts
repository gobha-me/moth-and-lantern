// Expected export from src/lighting.ts: lightRadiusForOil(oil: number): number in native pixels.

import { expect, it } from 'vitest';
import { lightRadiusForOil } from '../../src/lighting';

const SHORT_SIDE = 180;

it('holds the light at about 18% of the short side through 35 oil', () => {
  const floor = lightRadiusForOil(0);
  expect(Math.abs(floor - SHORT_SIDE * 0.18)).toBeLessThanOrEqual(2);

  for (let oil = 1; oil <= 35; oil += 1) {
    expect(lightRadiusForOil(oil), `radius at ${oil} oil`).toBe(floor);
  }
});

it('expands monotonically and linearly from 35 to 100 oil', () => {
  const floor = lightRadiusForOil(35);
  const full = lightRadiusForOil(100);
  let previous = floor;

  for (let oil = 36; oil <= 100; oil += 1) {
    const radius = lightRadiusForOil(oil);
    const linearRadius = floor + (full - floor) * ((oil - 35) / 65);

    expect(radius, `radius at ${oil} oil`).toBeGreaterThanOrEqual(previous);
    expect(Math.abs(radius - linearRadius), `linear radius at ${oil} oil`).toBeLessThanOrEqual(1);
    previous = radius;
  }
});

it('reaches about 38% of the short side at 100 oil', () => {
  expect(Math.abs(lightRadiusForOil(100) - SHORT_SIDE * 0.38)).toBeLessThanOrEqual(2);
});
