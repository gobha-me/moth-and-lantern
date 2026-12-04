/**
 * Expected exports from src/enemies.ts. Positions are native pixels,
 * times are seconds, and all step functions mutate the supplied state in place.
 *
 * type EnemyKind = Extract<RunEnemyKind, 'stinger' | 'sporeling'>; // src/run
 * type EnemyTelegraph = { kind: 'lunge' | 'swell'; remaining: number };
 * type Enemy = { kind: EnemyKind; x: number; y: number; health: number;
 *   staggerRemaining: number; telegraph: EnemyTelegraph | null };
 * type PollenMote = { x: number; y: number };
 * type EnemyState = { enemies: Enemy[]; pollen: PollenMote[]; sporeClouds: SporeCloud[] };
 * // Player is from src/player. SporeCloud is the existing src/flare type.
 *
 * const STINGER_TUNING: { speed: number; meleeRadius: number; windupSeconds: number };
 * const SPORELING_TUNING: { windupSeconds: number; burstRadius: number;
 *   cloudRadius: number; cloudLifetimeSeconds: number; cloudDrainPerSecond: number };
 * function createEnemy(kind: EnemyKind, x: number, y: number): Enemy;
 * function stepEnemies(player: Player, state: EnemyState, dt: number): void;
 * function stepSporeClouds(player: Player, clouds: SporeCloud[], dt: number): void;
 * function collectPollen(player: Player, pollen: PollenMote[]): void;
 *
 * The factory takes converted room coordinates and starts an unstaggered living
 * enemy with no telegraph. Enemy objects can be passed directly to swing and flare.
 * Stingers chase in a straight line and expose a timed lunge within melee range.
 * At resolution, the telegraph clears and they deal one enemy-contact hit (-12)
 * if the player is in range.
 * Flare stagger temporarily prevents a living enemy from moving or attacking.
 * Living Sporelings drift more slowly than Stingers. Lethal damage starts a visible
 * swell in place without dealing damage. When it ends, the Sporeling bursts once
 * (-10 within burstRadius) and spawns one sporeling cloud there. These two hit events
 * obey the existing dash i-frames. Each defeated enemy is removed and drops pollen
 * once, after the swell for a Sporeling.
 *
 * collectPollen uses lightRadiusForOil and removes the motes it collects (+4 each).
 * stepSporeClouds uses each Sporeling cloud's current coordinates, remaining
 * lifetime and drain (oil per second). Lifetime elapses even out of range, damage
 * is limited to the part of dt when the cloud is alive, and expired clouds are
 * removed. The same cloud objects can be passed to flare to shift the drain area.
 * Speeds, health, ranges, wind-up durations, cloud tuning and drop count are tunable.
 */

import { describe, expect, it } from 'vitest';
import { SWING_ARC, swing } from '../../src/combat';
import {
  collectPollen,
  createEnemy,
  SPORELING_TUNING,
  stepEnemies,
  stepSporeClouds,
  STINGER_TUNING,
  type EnemyKind,
  type EnemyState,
} from '../../src/enemies';
import { FLARE_RADIUS, flare } from '../../src/flare';
import { lightRadiusForOil } from '../../src/lighting';
import { createPlayer, DASH_IFRAME_SECONDS, MAX_OIL } from '../../src/player';
import { generateRun } from '../../src/run';

function encounter(kind: EnemyKind, enemyX = SWING_ARC.reach / 2, enemyY = 0) {
  const player = createPlayer(0, 0);
  player.oil = 60;
  const enemy = createEnemy(kind, enemyX, enemyY);
  const state: EnemyState = { enemies: [enemy], pollen: [], sporeClouds: [] };
  return { player, enemy, state };
}

function startSwell() {
  const { player, enemy, state } = encounter('sporeling');
  enemy.health = 1; // Arrange a lethal swing regardless of the spawn health.
  swing(player, state.enemies);
  expect(enemy.health).toBeLessThanOrEqual(0);

  player.x = enemy.x;
  stepEnemies(player, state, SPORELING_TUNING.windupSeconds / 4);
  expect(enemy.telegraph?.kind).toBe('swell');
  const remaining = enemy.telegraph?.remaining ?? 0;
  expect(remaining).toBeGreaterThan(0);
  expect(remaining).toBeLessThanOrEqual(SPORELING_TUNING.windupSeconds);
  return { player, enemy, state, remaining };
}

function burstCloud() {
  const { player, state, remaining } = startSwell();
  stepEnemies(player, state, remaining * 1.01);
  expect(state.sporeClouds).toHaveLength(1);
  return { player, clouds: state.sporeClouds, cloud: state.sporeClouds[0] };
}

describe('ML-06 enemy placement and movement', () => {
  it('places both kinds from seeded combat-room spawns in native coordinates', () => {
    const { rooms } = generateRun('ml-06').floors[0];
    const spawns = rooms.filter((room) => room.type === 'combat').flatMap((room) => room.enemies);
    expect(new Set(spawns.map(({ kind }) => kind))).toEqual(new Set(['stinger', 'sporeling']));

    for (const { kind, x, y } of spawns) {
      if (kind !== 'stinger' && kind !== 'sporeling') continue;
      // Fixture room dimensions convert the run generator's normalized coordinates.
      const enemy = createEnemy(kind, x * 320, y * 180);
      expect(enemy).toMatchObject({ kind, x: x * 320, y: y * 180, staggerRemaining: 0, telegraph: null });
      expect(Number.isFinite(enemy.health)).toBe(true);
      expect(enemy.health).toBeGreaterThan(0);
    }
  });

  it('chases directly toward the player while the Sporeling drifts more slowly', () => {
    const dt = 0.25;
    const distance = STINGER_TUNING.meleeRadius + 2 * STINGER_TUNING.speed * dt;
    const x = distance * 0.6;
    const y = distance * 0.8;
    const stinger = encounter('stinger', x, y);
    const sporeling = encounter('sporeling', x, y);

    stepEnemies(stinger.player, stinger.state, dt);
    stepEnemies(sporeling.player, sporeling.state, dt);

    const stingerTravel = STINGER_TUNING.speed * dt;
    expect(stinger.enemy.x).toBeCloseTo(x - stingerTravel * 0.6, 6);
    expect(stinger.enemy.y).toBeCloseTo(y - stingerTravel * 0.8, 6);
    const chase = Math.hypot(stinger.enemy.x - x, stinger.enemy.y - y);
    const drift = Math.hypot(sporeling.enemy.x - x, sporeling.enemy.y - y);
    expect(drift).toBeGreaterThan(0);
    expect(drift).toBeLessThan(chase);
    expect(stinger.player.oil).toBe(60);
    expect(sporeling.player.oil).toBe(60);
  });
});

describe('Stinger melee and death', () => {
  it.each([
    { scenario: 'melee contact', evade: false, dashing: false, damage: 12 },
    { scenario: 'stepping out of melee range', evade: true, dashing: false, damage: 0 },
    { scenario: 'dash i-frames', evade: false, dashing: true, damage: 0 },
  ])('resolves a telegraphed lunge with $scenario', ({ evade, dashing, damage }) => {
    const { player, enemy, state } = encounter('stinger', 0);
    stepEnemies(player, state, STINGER_TUNING.windupSeconds / 4);

    expect(enemy.telegraph?.kind).toBe('lunge');
    const remaining = enemy.telegraph?.remaining ?? 0;
    expect(remaining).toBeGreaterThan(0);
    expect(remaining).toBeLessThanOrEqual(STINGER_TUNING.windupSeconds);
    expect(player.oil).toBe(60);

    stepEnemies(player, state, remaining / 2);
    expect(enemy.telegraph?.kind).toBe('lunge');
    expect(enemy.telegraph?.remaining).toBeCloseTo(remaining / 2, 6);
    expect(player.oil).toBe(60);

    if (evade) player.x = enemy.x + STINGER_TUNING.meleeRadius + STINGER_TUNING.speed * remaining + 1;
    if (dashing) player.dashRemaining = DASH_IFRAME_SECONDS;
    stepEnemies(player, state, remaining * 0.51);
    expect(enemy.telegraph).toBeNull();
    expect(player.oil).toBe(60 - damage);
  });

  it('respects the stagger applied by the existing flare', () => {
    const { player, enemy, state } = encounter('stinger', FLARE_RADIUS / 2);
    flare(player, state.enemies, state.sporeClouds);
    const { x, y, staggerRemaining } = enemy;
    expect(staggerRemaining).toBeGreaterThan(0);

    stepEnemies(player, state, staggerRemaining / 2);

    expect(enemy).toMatchObject({ x, y, telegraph: null });
    expect(enemy.staggerRemaining).toBeCloseTo(staggerRemaining / 2);
    expect(player.oil).toBe(52);
  });

  it('drops pollen once when killed by a swing', () => {
    const { player, enemy, state } = encounter('stinger');
    enemy.health = 1;
    swing(player, state.enemies);
    expect(enemy.health).toBeLessThanOrEqual(0);

    stepEnemies(player, state, STINGER_TUNING.windupSeconds);
    expect(state.enemies).toHaveLength(0);
    expect(state.sporeClouds).toHaveLength(0);
    expect(state.pollen.length).toBeGreaterThan(0);
    expect(player.oil).toBe(60);

    const drops = state.pollen.slice();
    stepEnemies(player, state, STINGER_TUNING.windupSeconds);
    expect(state.pollen).toEqual(drops);

    player.x = drops[0].x;
    player.y = drops[0].y;
    collectPollen(player, state.pollen);
    const collected = drops.length - state.pollen.length;
    expect(collected).toBeGreaterThan(0);
    expect(player.oil).toBe(Math.min(MAX_OIL, 60 + 4 * collected));
  });
});

describe('Sporeling death burst and cloud', () => {
  it.each([
    { scenario: 'nearby', retreat: false, dashing: false, damage: 10 },
    { scenario: 'outside the burst', retreat: true, dashing: false, damage: 0 },
    { scenario: 'during dash i-frames', retreat: false, dashing: true, damage: 0 },
  ])('swell warns before one burst with the player $scenario', ({ retreat, dashing, damage }) => {
    const { player, enemy, state, remaining } = startSwell();
    const deathPosition = { x: enemy.x, y: enemy.y };
    expect(state.sporeClouds).toHaveLength(0);
    expect(state.pollen).toHaveLength(0);
    expect(player.oil).toBe(60);

    if (retreat) player.x = enemy.x + SPORELING_TUNING.burstRadius + 1;
    if (dashing) player.dashRemaining = DASH_IFRAME_SECONDS;
    stepEnemies(player, state, remaining / 2);
    expect(enemy.telegraph?.kind).toBe('swell');
    expect(enemy.telegraph?.remaining).toBeCloseTo(remaining / 2, 6);
    expect(state.sporeClouds).toHaveLength(0);
    expect(player.oil).toBe(60);

    stepEnemies(player, state, remaining * 0.51);
    expect(player.oil).toBe(60 - damage);
    expect(state.enemies).toHaveLength(0);
    expect(state.pollen.length).toBeGreaterThan(0);
    expect(state.sporeClouds).toHaveLength(1);
    const [cloud] = state.sporeClouds;
    expect(cloud).toMatchObject({
      ...deathPosition,
      kind: 'sporeling',
      lifetimeRemaining: SPORELING_TUNING.cloudLifetimeSeconds,
      drain: SPORELING_TUNING.cloudDrainPerSecond,
    });
    expect(cloud.lifetimeRemaining).toBeGreaterThan(0);
    expect(cloud.drain).toBeGreaterThan(0);

    const drops = state.pollen.slice();
    stepEnemies(player, state, remaining);
    expect(state.pollen).toEqual(drops);
    expect(state.sporeClouds).toEqual([cloud]);
    expect(player.oil).toBe(60 - damage);
  });

  it('ages outside the drain radius and drains only for the remaining lifetime', () => {
    const { player, clouds, cloud } = burstCloud();
    const startingOil = player.oil;
    const dt = Math.min(cloud.lifetimeRemaining / 2, 1 / cloud.drain);
    cloud.lifetimeRemaining = 2 * dt;
    player.x = cloud.x + SPORELING_TUNING.cloudRadius + 1;

    stepSporeClouds(player, clouds, dt);
    expect(player.oil).toBe(startingOil);
    expect(clouds).toHaveLength(1);
    expect(cloud.lifetimeRemaining).toBeCloseTo(dt);

    player.x = cloud.x;
    const expectedOil = startingOil - cloud.drain * dt;
    stepSporeClouds(player, clouds, dt * 2);
    expect(player.oil).toBeCloseTo(expectedOil);
    expect(clouds).toHaveLength(0);
    stepSporeClouds(player, clouds, dt);
    expect(player.oil).toBeCloseTo(expectedOil);
  });

  it('moves the active drain area to the flare edge and preserves cloud lifetime and drain', () => {
    const { player, clouds, cloud } = burstCloud();
    const { x, y, lifetimeRemaining, drain } = cloud;
    const oilBeforeFlare = player.oil;
    flare(player, [], clouds);

    expect(player.oil).toBe(oilBeforeFlare - 8);
    expect(clouds).toHaveLength(1);
    expect(clouds[0]).toBe(cloud);
    expect(cloud).toMatchObject({ x: x + FLARE_RADIUS, y, lifetimeRemaining, drain });

    // Probe a point inside the old footprint and outside the shifted footprint.
    const radius = SPORELING_TUNING.cloudRadius;
    player.x = x - (radius - Math.min(radius, FLARE_RADIUS) / 2);
    const dt = Math.min(lifetimeRemaining / 4, 1 / drain);
    stepSporeClouds(player, clouds, dt);
    expect(player.oil).toBe(oilBeforeFlare - 8);

    player.x = cloud.x;
    stepSporeClouds(player, clouds, dt);
    expect(player.oil).toBeCloseTo(oilBeforeFlare - 8 - dt * drain);
  });
});

describe('pollen pickup', () => {
  it('auto-collects motes inside the current light radius for 4 oil each', () => {
    const player = createPlayer(0, 0);
    player.oil = 35;
    const inside = { x: lightRadiusForOil(player.oil) / 2, y: 0 };
    const afterRefillRadius = lightRadiusForOil(39);
    const brighterRadius = lightRadiusForOil(80);
    const outside = { x: (afterRefillRadius + brighterRadius) / 2, y: 0 };
    const pollen = [inside, outside];

    collectPollen(player, pollen);
    expect(player.oil).toBe(39);
    expect(pollen).toEqual([outside]);

    collectPollen(player, pollen);
    expect(player.oil).toBe(39);
    player.oil = 80;
    collectPollen(player, pollen);
    expect(player.oil).toBe(84);
    expect(pollen).toHaveLength(0);
  });
});
