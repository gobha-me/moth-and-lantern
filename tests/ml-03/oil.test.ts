// Expected exports:
// src/player: createPlayer(x: number, y: number): Player. Player exposes oil: number and runEnded: boolean.
// src/player: stepPlayer(player: Player, input: { moveX: number; moveY: number; dash?: boolean }, dt: number): void.
// src/combat: applyHit(player: Player, damage: number): void.
// src/combat: applyOilEvent(player: Player, source: OilSource): void.
// OilSource = 'enemy-contact' | 'enemy-projectile' | 'thorns' | 'acid-dew' |
//   'sporeling-burst' | 'flare' | 'boss-hit' | 'pollen' | 'dewdrop'.

import { describe, expect, it } from 'vitest';
import { applyHit, applyOilEvent } from '../../src/combat';
import { createPlayer, stepPlayer } from '../../src/player';

const DT = 1 / 60;
const DRAINS = [
  ['enemy-contact', -12],
  ['enemy-projectile', -12],
  ['thorns', -8],
  ['acid-dew', -8],
  ['sporeling-burst', -10],
  ['flare', -8],
  ['boss-hit', -15],
] as const;

describe('oil changes match the design table', () => {
  it('starts with 100 oil', () => {
    expect(createPlayer(160, 90).oil).toBe(100);
  });

  it.each([
    ...DRAINS,
    ['pollen', 4],
    ['dewdrop', 20],
  ] as const)('%s changes oil by %i', (source, change) => {
    const player = createPlayer(160, 90);
    player.oil = 60;

    applyOilEvent(player, source);

    expect(player.oil).toBe(60 + change);
  });

  it.each(['pollen', 'dewdrop'] as const)('clamps a %s refill at 100 oil', (source) => {
    const player = createPlayer(160, 90);
    player.oil = 98;

    applyOilEvent(player, source);

    expect(player.oil).toBe(100);
  });

  // Dash i-frames in applyHit also block enemy hits applied by source.
  it.each(['enemy-contact', 'enemy-projectile'] as const)(
    'blocks oil loss from %s during dash i-frames',
    (source) => {
      const player = createPlayer(160, 90);
      stepPlayer(player, { moveX: 1, moveY: 0, dash: true }, DT);

      applyOilEvent(player, source);

      expect(player.oil).toBe(100);
    },
  );
});

describe('oil zero ends the run', () => {
  it('changes runEnded from false to true when a hit takes the last oil', () => {
    const player = createPlayer(160, 90);
    expect(player.runEnded).toBe(false);
    player.oil = 20;

    applyOilEvent(player, 'thorns');
    expect(player.oil).toBe(12);
    expect(player.runEnded).toBe(false);

    applyOilEvent(player, 'enemy-contact');
    expect(player.oil).toBe(0);
    expect(player.runEnded).toBe(true);
  });

  it.each(DRAINS)('clamps %s to zero and ends the run when oil is too low', (source) => {
    const player = createPlayer(160, 90);
    player.oil = 3;

    applyOilEvent(player, source);

    expect(player.oil).toBe(0);
    expect(player.runEnded).toBe(true);
  });

  it('ends the run when numeric applyHit damage exceeds the remaining oil', () => {
    const player = createPlayer(160, 90);
    player.oil = 13;

    applyHit(player, 12);
    expect(player.oil).toBe(1);
    expect(player.runEnded).toBe(false);

    for (let i = 0; i < 25; i++) stepPlayer(player, { moveX: 0, moveY: 0 }, DT);
    applyHit(player, 12);
    expect(player.oil).toBe(0);
    expect(player.runEnded).toBe(true);
  });
});

describe('oil has no passive drain', () => {
  it.each([
    { activity: 'idle', moveX: 0 },
    { activity: 'exploring', moveX: 1 },
  ])('keeps oil unchanged for 3,600 fixed steps while $activity', ({ moveX }) => {
    const player = createPlayer(160, 90);
    player.oil = 57;

    for (let step = 0; step < 3_600; step += 1) {
      stepPlayer(player, { moveX, moveY: 0 }, DT);
    }

    expect(player.oil).toBe(57);
  });
});
