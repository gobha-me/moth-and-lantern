/**
 * ML-09 pure TypeScript contract in src/warden.ts.
 *
 * export interface Warden {
 *   x: number; y: number; health: number; sporeClouds: SporeCloud[];
 * }
 * export const WARDEN_TUNING: Readonly<{
 *   health: number;
 *   brightRadius: number;
 *   firstVolleySeconds: number;
 *   volleyIntervalSeconds: number;
 *   cloudLifetimeSeconds: number;
 *   cloudDrainPerSecond: number;
 * }>;
 * export function createWarden(x: number, y: number): Warden;
 * export function getWardenPetals(player: Player): 'closed' | 'open';
 * export function swingAtWarden(player: Player, warden: Warden): void;
 * export function stepWarden(player: Player, warden: Warden, dt: number): void;
 * export function getWardenOutcome(player: Player, warden: Warden):
 *   'fighting' | 'won' | 'lost';
 *
 * Player and SporeCloud come from src/player.ts and src/flare.ts. Coordinates
 * and radii use native pixels. Time and dt use seconds. Petals follow the
 * current lightRadiusForOil(player.oil) on each query and swing. There are
 * playable light radii above and below brightRadius. Above it, petals close
 * and block damage. Below it, petals open and use normal swing reach, arc and
 * damage. The state exactly at the threshold is unspecified.
 *
 * Create the Warden at full tuned health with no clouds. stepWarden mutates
 * the encounter and player. While fighting with the player dim, emit the
 * first volley within firstVolleySeconds and repeat within volleyIntervalSeconds
 * of the previous launch. Those limits include any wind-up. Active clouds use
 * kind 'boss-volley', carry the tuned lifetime and oil drain, and expire as
 * they age. A dim player occupying a live cloud can lose oil. Pass the actual
 * mutable cloud array to the existing flare API to push volleys in place.
 * Direct boss hits use the existing 'boss-hit' oil event and its dash i-frames.
 *
 * Defeating the Warden with oil remaining yields 'won'. Oil depletion with the
 * Warden alive yields 'lost'. Leaving floor three's terminal shrine enters
 * the encounter. The runtime uses its 'won' outcome to show a visible screen
 * marked [data-run-outcome="won"] in the ML-12 #ui-layer (see browser spec).
 * The death summary keeps its ML-12 hooks. Screen copy, layout and reuse of
 * summary markup are open.
 */

import { describe, expect, it } from 'vitest';
import { applyOilEvent, changeOil, SWING_ARC, swing } from '../../src/combat';
import { flare, FLARE_RADIUS } from '../../src/flare';
import { lightRadiusForOil } from '../../src/lighting';
import { createPlayer, DASH_IFRAME_SECONDS, MAX_OIL, stepPlayer, type Player } from '../../src/player';
import {
  createWarden,
  getWardenOutcome,
  getWardenPetals,
  stepWarden,
  swingAtWarden,
  WARDEN_TUNING,
  type Warden,
} from '../../src/warden';

function dimOil(): number {
  const oils = Array.from({ length: MAX_OIL }, (_, index) => index + 1);
  const oil = oils.filter((candidate) => lightRadiusForOil(candidate) < WARDEN_TUNING.brightRadius).at(-1);
  if (oil === undefined) throw new Error('Expected a playable light radius below brightRadius');
  return oil;
}

function fight() {
  const player = createPlayer(0, 0);
  const warden = createWarden(SWING_ARC.reach / 2, 0);
  return { player, warden };
}

function advanceToVolley(player: Player, warden: Warden, withinSeconds: number) {
  expect(withinSeconds).toBeGreaterThan(0);
  expect(Number.isFinite(withinSeconds)).toBe(true);
  expect(WARDEN_TUNING.cloudLifetimeSeconds).toBeGreaterThan(0);
  const previousClouds = new Set(warden.sporeClouds);
  const stepCount = Math.ceil(withinSeconds / Math.min(1 / 60, WARDEN_TUNING.cloudLifetimeSeconds / 2));
  const dt = withinSeconds / stepCount;

  for (let step = 1; step <= stepCount; step += 1) {
    // Allow for floating-point accumulation at the exact timing boundary.
    stepWarden(player, warden, step === stepCount ? dt + 1e-9 : dt);
    const newCloud = warden.sporeClouds.find((cloud) => !previousClouds.has(cloud));
    if (newCloud) return newCloud;
  }
  throw new Error('Expected the Warden to emit another volley within the tuned time');
}

function firstVolley() {
  const warden = createWarden(0, 0);
  const player = createPlayer(FLARE_RADIUS * 2, 0);
  changeOil(player, dimOil() - player.oil);
  expect(warden.sporeClouds).toEqual([]);
  const cloud = advanceToVolley(player, warden, WARDEN_TUNING.firstVolleySeconds);
  return { player, warden, cloud };
}

describe('Moonflower Warden petals', () => {
  it('blocks a bright swing, takes a dim swing and closes again when oil returns', () => {
    const { player, warden } = fight();
    const { health, brightRadius } = WARDEN_TUNING;
    const regularTarget = { x: warden.x, y: warden.y, health };
    swing(player, [regularTarget]);

    expect(Number.isFinite(health) && health > 0).toBe(true);
    expect(warden.health).toBe(health);
    expect(lightRadiusForOil(player.oil)).toBeGreaterThan(brightRadius);
    expect(getWardenPetals(player)).toBe('closed');
    swingAtWarden(player, warden);
    expect(warden.health).toBe(health);

    changeOil(player, dimOil() - player.oil);
    expect(getWardenPetals(player)).toBe('open');
    swingAtWarden(player, warden);
    expect(Math.max(0, warden.health)).toBeCloseTo(Math.max(0, regularTarget.health));

    changeOil(player, MAX_OIL);
    expect(getWardenPetals(player)).toBe('closed');
  });

  it('requires a dim player to reach and face the Warden to land a swing', () => {
    const { player, warden } = fight();
    changeOil(player, dimOil() - player.oil);
    const startingHealth = warden.health;
    player.facingX = -1;
    swingAtWarden(player, warden);
    expect(warden.health).toBe(startingHealth);

    player.facingX = 1;
    player.x = warden.x - 2 * SWING_ARC.reach;
    swingAtWarden(player, warden);
    expect(warden.health).toBe(startingHealth);
  });

  it('reacts to the 15-oil boss hit once dash i-frames expire', () => {
    const { player } = fight();
    const startingOil = Math.min(MAX_OIL, dimOil() + 15);
    changeOil(player, startingOil - player.oil);
    expect(getWardenPetals(player)).toBe('closed');

    stepPlayer(player, { moveX: 1, moveY: 0, dash: true }, 0);
    applyOilEvent(player, 'boss-hit');
    expect(player.oil).toBe(startingOil);
    expect(getWardenPetals(player)).toBe('closed');

    stepPlayer(player, { moveX: 0, moveY: 0 }, DASH_IFRAME_SECONDS);
    applyOilEvent(player, 'boss-hit');
    expect(player.oil).toBe(startingOil - 15);
    expect(player.runEnded).toBe(false);
    expect(getWardenPetals(player)).toBe('open');
  });
});

describe('Moonflower Warden volleys', () => {
  it('emits recurring live boss-volley clouds with the tuned lifetime and drain', () => {
    const { player, warden, cloud } = firstVolley();
    expect(cloud.lifetimeRemaining).toBeGreaterThan(0);
    expect(cloud.lifetimeRemaining).toBeLessThanOrEqual(WARDEN_TUNING.cloudLifetimeSeconds);
    const next = advanceToVolley(player, warden, WARDEN_TUNING.volleyIntervalSeconds);

    for (const emitted of [cloud, next]) {
      expect(emitted).toMatchObject({ kind: 'boss-volley', drain: WARDEN_TUNING.cloudDrainPerSecond });
      expect(emitted.drain).toBeGreaterThan(0);
    }
    expect(next.lifetimeRemaining).toBeGreaterThan(0);
    expect(next.lifetimeRemaining).toBeLessThanOrEqual(WARDEN_TUNING.cloudLifetimeSeconds);
  });

  it('can cost oil when a dim player stands in a live volley cloud', () => {
    const { player, warden, cloud } = firstVolley();
    player.x = cloud.x;
    player.y = cloud.y;
    const oilBefore = player.oil;
    const dt = Math.min(cloud.lifetimeRemaining / 2, 1 / 60);
    expect(getWardenPetals(player)).toBe('open');

    stepWarden(player, warden, dt);

    expect(player.oil).toBeLessThan(oilBefore);
  });

  it('ages a volley cloud until its remaining lifetime runs out', () => {
    const { player, warden, cloud } = firstVolley();
    player.x = cloud.x + FLARE_RADIUS * 2;
    player.y = cloud.y;
    const lifetime = cloud.lifetimeRemaining;

    stepWarden(player, warden, lifetime / 2);
    expect(warden.sporeClouds).toContain(cloud);
    expect(cloud.lifetimeRemaining).toBeCloseTo(lifetime / 2);

    stepWarden(player, warden, cloud.lifetimeRemaining);
    expect(warden.sporeClouds).not.toContain(cloud);
  });

  it('lets flare push an emitted cloud to the edge while preserving its lifetime and drain', () => {
    const { player, warden, cloud } = firstVolley();
    // Offset the player from a real emitted cloud to exercise the radial push.
    player.x = cloud.x - FLARE_RADIUS / 4;
    player.y = cloud.y;
    changeOil(player, MAX_OIL);
    const { lifetimeRemaining, drain } = cloud;
    const cloudCount = warden.sporeClouds.length;

    flare(player, [], warden.sporeClouds);

    expect(player.oil).toBe(MAX_OIL - 8);
    expect(warden.sporeClouds).toHaveLength(cloudCount);
    expect(warden.sporeClouds.some((activeCloud) => activeCloud === cloud)).toBe(true);
    expect(cloud.x).toBeCloseTo(player.x + FLARE_RADIUS);
    expect(cloud.y).toBeCloseTo(player.y);
    expect(cloud).toMatchObject({ kind: 'boss-volley', lifetimeRemaining, drain });
  });
});

describe('Moonflower Warden outcome', () => {
  it('can be beaten from full health with repeated dim swings while oil remains', () => {
    const { player, warden } = fight();
    changeOil(player, dimOil() - player.oil);
    const regularTarget = { x: warden.x, y: warden.y, health: WARDEN_TUNING.health };
    swing(player, [regularTarget]);
    const damage = WARDEN_TUNING.health - regularTarget.health;
    expect(damage).toBeGreaterThan(0);
    expect(warden.health).toBe(WARDEN_TUNING.health);
    const swingsToWin = Math.ceil(warden.health / damage);

    for (let attack = 0; attack < swingsToWin; attack += 1) {
      expect(getWardenOutcome(player, warden)).toBe('fighting');
      swingAtWarden(player, warden);
    }

    expect(warden.health).toBeLessThanOrEqual(0);
    expect(player.oil).toBeGreaterThan(0);
    expect(player.runEnded).toBe(false);
    expect(getWardenOutcome(player, warden)).toBe('won');
  });

  it('reports loss if oil runs out while the Warden is alive', () => {
    const { player, warden } = fight();
    changeOil(player, -player.oil);
    expect(warden.health).toBeGreaterThan(0);
    expect(getWardenOutcome(player, warden)).toBe('lost');
  });
});

it.each([false, true])('keeps Warden point-target geometry (Long Chain: %s)', longChain => {
  const reach = SWING_ARC.reach * (longChain ? 1.5 : 1);
  const a = SWING_ARC.halfAngle;
  for (const [r, theta, hit] of [
    [reach, 0, true], [reach + 0.01, 0, false], [13, a, true], [reach / 2, a - 0.01, true],
    [reach / 2, a + 0.01, false], [6, Math.PI, false], [0, 0, true],
  ] as const) {
    const player = createPlayer(0, 0);
    if (longChain) player.relics = ['long-chain'];
    changeOil(player, dimOil() - player.oil);
    const warden = createWarden(r * Math.cos(theta), r * Math.sin(theta));
    swingAtWarden(player, warden);
    expect(warden.health, `r=${r}, angle=${theta}`).toBe(WARDEN_TUNING.health - (hit ? 10 : 0));
  }
});
