// Expected exports:
// src/player: createPlayer(x: number, y: number): Player (exposes oil as health).
// src/player: stepPlayer(player: Player, input: { moveX: number; moveY: number; dash?: boolean }, dt: number): void.
// src/player: DASH_IFRAME_SECONDS: number (invulnerability duration in seconds).
// src/combat: applyHit(player: Player, damage: number): void (updates oil when the hit lands).

import { describe, expect, it } from 'vitest';
import { applyHit } from '../../src/combat';
import { createPlayer, DASH_IFRAME_SECONDS, stepPlayer } from '../../src/player';

const DT = 1 / 60;

describe('dash invulnerability', () => {
  it('blocks an incoming hit during the dash i-frames and takes it after they expire', () => {
    const player = createPlayer(160, 90);
    const damage = 5;

    stepPlayer(player, { moveX: 1, moveY: 0, dash: true }, DT);
    const oilDuringDash = player.oil;
    applyHit(player, damage);
    expect(player.oil).toBe(oilDuringDash);

    expect(Number.isFinite(DASH_IFRAME_SECONDS)).toBe(true);
    expect(DASH_IFRAME_SECONDS).toBeGreaterThan(0);
    const stepsToExpire = Math.ceil(DASH_IFRAME_SECONDS / DT) + 1;
    for (let step = 0; step < stepsToExpire; step += 1) {
      stepPlayer(player, { moveX: 0, moveY: 0 }, DT);
    }

    const oilAfterDash = player.oil;
    applyHit(player, damage);
    expect(player.oil).toBeLessThan(oilAfterDash);
  });
});
