import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../src/random';

const referenceOutputs = [
  {
    seed: 0,
    outputs: [
      0.26642920868471265,
      0.0003297457005828619,
      0.2232720274478197,
      0.1462021479383111,
      0.46732782293111086,
    ],
  },
  {
    seed: 1,
    outputs: [
      0.6270739405881613,
      0.002735721180215478,
      0.5274470399599522,
      0.9810509674716741,
      0.9683778982143849,
    ],
  },
  {
    seed: 42,
    outputs: [
      0.6011037519201636,
      0.44829055899754167,
      0.8524657934904099,
      0.6697340414393693,
      0.17481389874592423,
    ],
  },
  {
    seed: 123456789,
    outputs: [
      0.2577907438389957,
      0.9707721115555614,
      0.7853280142880976,
      0.20616457983851433,
      0.30307188746519387,
    ],
  },
];

function referenceMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('mulberry32', () => {
  it.each(referenceOutputs)('matches the first five reference outputs for seed $seed', ({ seed, outputs }) => {
    const random = mulberry32(seed);

    expect(Array.from({ length: outputs.length }, () => random())).toEqual(outputs);
  });

  it.each([0, 123456789])('matches the 32-bit reference for 5,000,000 draws with seed %i', (seed) => {
    const random = mulberry32(seed);
    const reference = referenceMulberry32(seed);
    let mismatches = 0;
    let firstMismatch: number | undefined;

    for (let draw = 1; draw <= 5_000_000; draw += 1) {
      if (random() !== reference()) {
        mismatches += 1;
        firstMismatch ??= draw;
      }
    }

    expect(mismatches, `first mismatch at draw ${firstMismatch}`).toBe(0);
  });

  it('reproduces the same sequence for the same seed', () => {
    const first = mulberry32(42);
    const second = mulberry32(42);

    expect(Array.from({ length: 100 }, () => first())).toEqual(
      Array.from({ length: 100 }, () => second()),
    );
  });
});
