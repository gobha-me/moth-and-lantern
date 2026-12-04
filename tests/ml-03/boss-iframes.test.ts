import { describe, expect, it } from 'vitest';
import { applyOilEvent } from '../../src/combat';
import { createPlayer, DASH_IFRAME_SECONDS, stepPlayer } from '../../src/player';

const DT = 1 / 60;
const HITS = [
  ['boss-hit', 15],
  ['sporeling-burst', 10],
] as const;

describe('dash i-frames for boss hits and Sporeling bursts', () => {
  it.each(HITS)('blocks %s without losing oil or ending the run', (source, damage) => {
    const player = createPlayer(160, 90);
    const startingOil = damage - 1;
    player.oil = startingOil;

    stepPlayer(player, { moveX: 1, moveY: 0, dash: true }, DT);
    applyOilEvent(player, source);

    expect(player).toMatchObject({ oil: startingOil, runEnded: false });
  });

  it.each(HITS)('lets %s drain %i oil after dash i-frames expire', (source, damage) => {
    const player = createPlayer(160, 90);
    const startingOil = player.oil;

    stepPlayer(player, { moveX: 1, moveY: 0, dash: true }, DT);
    const stepsToExpire = Math.ceil(DASH_IFRAME_SECONDS / DT) + 1;
    for (let step = 0; step < stepsToExpire; step += 1) {
      stepPlayer(player, { moveX: 0, moveY: 0 }, DT);
    }

    applyOilEvent(player, source);

    expect(player.oil).toBe(startingOil - damage);
  });
});
