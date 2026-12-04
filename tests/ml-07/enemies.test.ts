/**
 * ML-07 extends the pure API in src/enemies.ts. Coordinates are native pixels,
 * speeds are pixels per second, and dt and wind-ups are in seconds.
 *
 * EnemyKind is the EnemyKind from src/run.ts (all four kinds). EnemyState keeps
 * the ML-06 shape { enemies: Enemy[]; pollen: PollenMote[]; sporeClouds: SporeCloud[] }.
 * Enemy keeps the ML-06 fields and adds:
 *   lurewingPhase?: 'dormant' | 'waking' | 'diving'; // present on Lurewing
 *   latched?: boolean; // present on Dewleech
 * EnemyTelegraph.kind also accepts 'wake' and 'reach'; remaining is seconds.
 *
 * createEnemy(kind: EnemyKind, x: number, y: number): Enemy
 * stepEnemies(player: Player, state: EnemyState, dt: number): void
 * getDewleechGlow(player: Player, state: EnemyState): DewleechGlow | null
 * type DewleechGlow = { x: number; y: number; radius: number };
 * LUREWING_TUNING: { diveSpeed: number; windupSeconds: number }
 * DEWLEECH_TUNING: { speed: number; latchRadius: number; windupSeconds: number; glowRadius: number }
 *
 * createEnemy starts a Lurewing dormant and a Dewleech unlatched. stepEnemies
 * mutates player and state. A dormant Lurewing stays still in gloom and begins
 * its wake telegraph when its distance from the player is inside the current
 * lightRadiusForOil(player.oil). When the telegraph ends it dives toward the player.
 *
 * A Dewleech approaches, telegraphs a reach in latch range, then latches. Each
 * full second attached drains 3 oil, prorated by dt. Walking leaves it attached.
 * The glow query is pure and returns the player-centered light while attached;
 * an enemy that has never latched contributes no light. Glow after release is
 * unspecified. stepEnemies observes an active dash from stepPlayer or the
 * stagger applied by flare(player, state.enemies, state.sporeClouds) and detaches
 * the leech before applying any further latch drain. Both existing calls retain
 * their signatures. The suite leaves dive recovery, re-latch timing, and damage
 * from other hits open.
 */

import { describe, expect, it } from 'vitest';
import { changeOil } from '../../src/combat';
import {
  createEnemy,
  DEWLEECH_TUNING,
  getDewleechGlow,
  LUREWING_TUNING,
  stepEnemies,
  type EnemyKind,
  type EnemyState,
} from '../../src/enemies';
import { flare } from '../../src/flare';
import { lightRadiusForOil } from '../../src/lighting';
import { createPlayer, DASH_IFRAME_SECONDS, MAX_OIL, stepPlayer } from '../../src/player';
import { generateRun } from '../../src/run';

function encounter(kind: EnemyKind, x = 0, y = 0) {
  const player = createPlayer(0, 0);
  player.oil = 60;
  const enemy = createEnemy(kind, x, y);
  const state: EnemyState = { enemies: [enemy], pollen: [], sporeClouds: [] };
  return { player, enemy, state };
}

function startDewleechReach() {
  const { player, enemy, state } = encounter('dewleech');
  const { windupSeconds } = DEWLEECH_TUNING;
  stepEnemies(player, state, windupSeconds / 4);
  expect(enemy.latched).toBe(false);
  expect(enemy.telegraph?.kind).toBe('reach');
  const remaining = enemy.telegraph?.remaining ?? 0;
  expect(remaining).toBeGreaterThan(0);
  expect(remaining).toBeLessThanOrEqual(windupSeconds);
  return { player, enemy, state, remaining };
}

function latchDewleech() {
  const { player, enemy, state, remaining } = startDewleechReach();
  stepEnemies(player, state, remaining);
  expect(enemy.latched).toBe(true);
  return { player, enemy, state };
}

describe('ML-07 enemy spawns', () => {
  it('creates both new enemy kinds from seeded combat-room placements', () => {
    const spawns = generateRun('ml-07').floors.flatMap(({ rooms }) =>
      rooms.filter(({ type }) => type === 'combat').flatMap(({ enemies }) => enemies),
    );
    const newSpawns = spawns.filter(({ kind }) => kind === 'lurewing' || kind === 'dewleech');
    expect(new Set(newSpawns.map(({ kind }) => kind))).toEqual(new Set(['lurewing', 'dewleech']));

    for (const { kind, x, y } of newSpawns) {
      const enemy = createEnemy(kind, x * 320, y * 180);
      expect(enemy).toMatchObject({ kind, x: x * 320, y: y * 180, staggerRemaining: 0, telegraph: null });
      expect(Number.isFinite(enemy.health) && enemy.health > 0).toBe(true);
    }
  });
});

describe('Lurewing', () => {
  it('stays dormant in dim light and wakes when the radius expands to reach it', () => {
    const dimOil = 35;
    const dimRadius = lightRadiusForOil(dimOil);
    const brightRadius = lightRadiusForOil(MAX_OIL);
    const distance = dimRadius + (brightRadius - dimRadius) / 5;
    // Each axis is inside the dim radius, but the diagonal distance is outside.
    const x = 0.6 * distance;
    const y = 0.8 * distance;
    const { player, enemy, state } = encounter('lurewing', x, y);
    player.oil = dimOil;
    const dt = LUREWING_TUNING.windupSeconds / 4;
    expect(enemy.lurewingPhase).toBe('dormant');

    stepEnemies(player, state, dt);
    stepEnemies(player, state, dt);
    expect(enemy).toMatchObject({ x, y, lurewingPhase: 'dormant', telegraph: null });
    expect(player.oil).toBe(dimOil);

    changeOil(player, MAX_OIL - player.oil);
    stepEnemies(player, state, dt);
    expect(enemy).toMatchObject({ x, y, lurewingPhase: 'waking', telegraph: { kind: 'wake' } });
    expect(player.oil).toBe(MAX_OIL);
  });

  it('telegraphs the wake after the player approaches, then dives toward them', () => {
    const { player, enemy, state } = encounter('lurewing');
    const { diveSpeed, windupSeconds } = LUREWING_TUNING;
    const radius = lightRadiusForOil(player.oil);
    player.x = radius * 2;
    stepEnemies(player, state, windupSeconds / 4);
    expect(enemy.lurewingPhase).toBe('dormant');

    player.x = 0.3 * radius;
    player.y = 0.4 * radius;
    stepEnemies(player, state, windupSeconds / 4);
    expect(enemy.lurewingPhase).toBe('waking');
    expect(enemy.telegraph?.kind).toBe('wake');
    const remaining = enemy.telegraph?.remaining ?? 0;
    expect(remaining).toBeGreaterThan(0);
    expect(remaining).toBeLessThanOrEqual(windupSeconds);

    stepEnemies(player, state, remaining / 2);
    expect(enemy).toMatchObject({ x: 0, y: 0, lurewingPhase: 'waking' });
    expect(player.oil).toBe(60);
    stepEnemies(player, state, remaining / 2);
    expect(enemy.lurewingPhase).toBe('diving');

    const distance = Math.hypot(player.x - enemy.x, player.y - enemy.y);
    stepEnemies(player, state, Math.min(1 / 60, distance / (4 * diveSpeed)));
    expect(Math.hypot(player.x - enemy.x, player.y - enemy.y)).toBeLessThan(distance);
    expect(enemy.x).toBeGreaterThan(0);
    expect(enemy.y).toBeGreaterThan(0);
  });
});

describe('Dewleech', () => {
  it('approaches without draining or glowing outside latch range', () => {
    const dt = 1 / 60;
    const { speed, latchRadius } = DEWLEECH_TUNING;
    const x = latchRadius + 2 * speed * dt;
    const { player, enemy, state } = encounter('dewleech', x);
    expect(enemy.latched).toBe(false);
    expect(getDewleechGlow(player, state)).toBeNull();

    stepEnemies(player, state, dt);
    expect(enemy.x).toBeLessThan(x);
    expect(enemy.x).toBeGreaterThan(latchRadius);
    expect(enemy.latched).toBe(false);
    expect(getDewleechGlow(player, state)).toBeNull();
    expect(player.oil).toBe(60);
  });

  it('glows around the player and drains 3 oil per second while latched', () => {
    const { player, enemy, state, remaining } = startDewleechReach();
    expect(getDewleechGlow(player, state)).toBeNull();
    expect(player.oil).toBe(60);
    stepEnemies(player, state, remaining);
    expect(enemy.latched).toBe(true);
    const oilAtLatch = player.oil;
    const { glowRadius } = DEWLEECH_TUNING;
    expect(glowRadius).toBeGreaterThan(0);
    expect(getDewleechGlow(player, state)).toMatchObject({ x: player.x, y: player.y, radius: glowRadius });

    stepEnemies(player, state, 1);
    expect(player.oil).toBeCloseTo(oilAtLatch - 3, 6);

    let elapsed = 0;
    for (const dt of [0.125, 0.375, 0.5]) {
      stepPlayer(player, { moveX: 0, moveY: 1 }, dt);
      stepEnemies(player, state, dt);
      elapsed += dt;
      expect(enemy.latched).toBe(true);
      expect(player.oil).toBeCloseTo(oilAtLatch - 3 * (1 + elapsed), 6);
      expect(getDewleechGlow(player, state)).toMatchObject({ x: player.x, y: player.y, radius: glowRadius });
    }
  });

  it('ends the run when the latch drain depletes the remaining oil', () => {
    const { player, state } = latchDewleech();
    changeOil(player, 1 - player.oil);

    stepEnemies(player, state, 0.5);

    expect(player.oil).toBe(0);
    expect(player.runEnded).toBe(true);
  });

  it('shakes off on dash initiation and stops draining before the player moves away', () => {
    const { player, enemy, state } = latchDewleech();
    const oilBeforeDash = player.oil;
    // Start a real dash at the current position to isolate the effect of the dash.
    stepPlayer(player, { moveX: 1, moveY: 0, dash: true }, 0);
    expect(player.dashRemaining).toBeGreaterThan(0);
    stepEnemies(player, state, DASH_IFRAME_SECONDS / 4);
    expect(enemy.latched).toBe(false);
    expect(player.oil).toBe(oilBeforeDash);

    stepPlayer(player, { moveX: 0, moveY: 0 }, DASH_IFRAME_SECONDS);
    const { latchRadius, speed } = DEWLEECH_TUNING;
    player.x = enemy.x + latchRadius + speed + 1;
    stepEnemies(player, state, 0.5);
    expect(enemy.latched).toBe(false);
    expect(player.oil).toBe(oilBeforeDash);
  });

  it('shakes off after flare and spends only the existing flare cost', () => {
    const { player, enemy, state } = latchDewleech();
    const oilBeforeFlare = player.oil;

    flare(player, state.enemies, state.sporeClouds);
    expect(enemy.staggerRemaining).toBeGreaterThan(0);
    stepEnemies(player, state, enemy.staggerRemaining / 4);
    expect(enemy.latched).toBe(false);
    expect(player.oil).toBeCloseTo(oilBeforeFlare - 8, 6);
  });
});
