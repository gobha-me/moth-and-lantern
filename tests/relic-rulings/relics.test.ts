/**
 * #51 / Arete 7436782848 — existing gameplay APIs, native pixels, seconds.
 * NIGHTCLOAK_PICKUP_MULTIPLIER = 0.5, STEADY_FLAME_FLOOR_RADIUS = 45,
 * WARDEN_TUNING.brightRadius = 46. The half-radius name here is a test
 * constant, not a mandatory production export. Test collection through
 * collectPollen, not the legacy ML-11a allowsPollenAttraction gate: its
 * third argument can be the supplied pickup radius. The exact treatment
 * of equality, animation/flight time, and division of work between that
 * helper and collection remain open to Arete; probes avoid equality.
 * Pursuit must still use the full effective radius.
 * Glass Wick shield/storage interaction is not re-ruled here; isolate
 * ordinary accepted/blocked hits and existing continuous drain sources.
 */
import { describe, expect, it } from 'vitest';
import { createPlayer, stepPlayer, DASH_IFRAME_SECONDS, HIT_GRACE_SECONDS } from '../../src/player';
import { effectiveLightRadius, lightRadiusForOil } from '../../src/lighting';
import { RELICS, STEADY_FLAME_FLOOR_RADIUS } from '../../src/relics';
import { collectPollen, createEnemy, stepEnemies, stepSporeClouds, type EnemyState } from '../../src/enemies';
import { applyOilEvent, applyContinuousDrain, type OilSource } from '../../src/combat';
import { getWardenPetals, WARDEN_TUNING } from '../../src/warden';

const DT = 1 / 60;
const NIGHTCLOAK_PICKUP_MULTIPLIER = 0.5;
const GLASS = 'glass-wick', NIGHT = 'nightcloak', STEADY = 'steady-flame';

function playerWith(held: readonly string[], oil = 60) {
  return Object.assign(createPlayer(160, 90), { relics: held, oil });
}
function moteAt(player: ReturnType<typeof createPlayer>, distance: number) {
  return { x: player.x + distance, y: player.y };
}

describe('effective radius and dim Warden invariant', () => {
  it('multiplies the base first, then enforces a 45px floor (not a multiplied floor)', () => {
    expect(STEADY_FLAME_FLOOR_RADIUS).toBe(45);
    expect(WARDEN_TUNING.brightRadius).toBe(46);
    expect(lightRadiusForOil(35) * 1.25).toBeLessThan(45);
    expect(effectiveLightRadius(35, [GLASS, STEADY])).toBe(45);
    expect(effectiveLightRadius(35, [STEADY, GLASS])).toBe(45);
    expect(effectiveLightRadius(70, [GLASS, STEADY])).toBeCloseTo(lightRadiusForOil(70) * 1.25, 8);
  });

  it('keeps every subset of the ten relics below 46px at oil 0–35 and opens the Warden', () => {
    expect(RELICS).toHaveLength(10);
    for (let mask = 0; mask < 2 ** RELICS.length; mask++) {
      const held = RELICS.filter((_, index) => mask & (1 << index)).map(r => r.id);
      // Include all integer oil values and half steps, not just a few builds.
      for (let oil = 0; oil <= 35; oil += 0.5) {
        const radius = effectiveLightRadius(oil, held);
        if (!(radius < 46) || getWardenPetals(playerWith(held, oil)) !== 'open') {
          throw new Error(`Warden dim invariant failed: oil ${oil}, [${held}], radius ${radius}`);
        }
      }
    }
  });
});

describe('pollen pickup and wake use the effective radius', () => {
  it.each([[], [GLASS], [STEADY], [GLASS, STEADY]].map(held => ({ held })))('halves only Nightcloak pickup range ($held)', ({ held }) => {
    const oil = 35;
    const radius = effectiveLightRadius(oil, held);
    const pickup = radius * NIGHTCLOAK_PICKUP_MULTIPLIER;
    for (const { inventory, range } of [
      { inventory: held, range: radius },
      { inventory: [...held, NIGHT], range: pickup },
    ]) {
      const player = playerWith(inventory, oil);
      const inside = [moteAt(player, range - 0.25)];
      collectPollen(player, inside);
      expect(inside).toHaveLength(0);
      expect(player.oil).toBe(oil + 4);
      const walker = playerWith(inventory, oil);
      const outside = moteAt(walker, range + 0.25);
      const pollen = [outside];
      collectPollen(walker, pollen);
      expect(pollen).toEqual([outside]);
      expect(walker.oil).toBe(oil);
      // Move just inside collection distance, then collect through the same system.
      stepPlayer(walker, { moveX: 1, moveY: 0 }, DT);
      collectPollen(walker, pollen);
      expect(pollen).toHaveLength(0);
      expect(walker.oil).toBe(oil + 4);
    }
  });

  it('Glass Wick collects and wakes in the expanded annulus while ordinary light does neither', () => {
    const oil = 60;
    const base = lightRadiusForOil(oil);
    const enlarged = effectiveLightRadius(oil, [GLASS]);
    expect(enlarged).toBeCloseTo(base * 1.25);
    const distance = (base + enlarged) / 2;
    for (const held of [[], [GLASS]]) {
      const player = playerWith(held, oil);
      const wing = createEnemy('lurewing', player.x + distance, player.y);
      const outside = moteAt(player, enlarged + 2);
      const pollen = [moteAt(player, distance), outside];
      const state: EnemyState = { enemies: [wing], pollen, sporeClouds: [] };
      stepEnemies(player, state, DT);
      expect(wing.lurewingPhase).toBe(held.length ? 'waking' : 'dormant');
      collectPollen(player, pollen);
      expect(pollen).toHaveLength(held.length ? 1 : 2);
      expect(pollen).toContain(outside);
      expect(player.oil).toBe(oil + (held.length ? 4 : 0));
    }
  });

  it('Nightcloak still allows pursuit and Lurewing wake between half and full effective radius', () => {
    const player = playerWith([GLASS, STEADY, NIGHT], 35);
    const radius = effectiveLightRadius(player.oil, player.relics);
    const inner = radius * 0.75, outer = radius + 2;
    const enemies = [
      createEnemy('stinger', player.x + inner, player.y),
      createEnemy('sporeling', player.x + inner, player.y),
      createEnemy('stinger', player.x + outer, player.y),
      createEnemy('sporeling', player.x + outer, player.y),
      createEnemy('lurewing', player.x + inner, player.y),
      createEnemy('lurewing', player.x + outer, player.y),
    ];
    stepEnemies(player, { enemies, pollen: [], sporeClouds: [] }, DT);
    for (const enemy of enemies.slice(0, 2)) expect(enemy.x).toBeLessThan(player.x + inner);
    for (const enemy of enemies.slice(2, 4)) expect(enemy.x).toBe(player.x + outer);
    expect(enemies[4].lurewingPhase).toBe('waking');
    expect(enemies[5].lurewingPhase).toBe('dormant');
  });
});

describe('Glass Wick discrete-hit cost', () => {
  const hits = [
    ['enemy-contact', 12], ['enemy-projectile', 12], ['boss-hit', 15], ['sporeling-burst', 10],
  ] as const;
  it.each(hits)('%s adds four only on accepted hits, not dash or hit grace', (source, drain) => {
    for (const held of [[], [GLASS]]) {
      const extra = held.length ? 4 : 0;
      const player = playerWith(held, 80);
      stepPlayer(player, { moveX: 1, moveY: 0, dash: true }, DT);
      expect(player.dashRemaining).toBeGreaterThan(0);
      applyOilEvent(player, source);
      expect(player.oil).toBe(80);
      for (let i = 0; i <= Math.ceil(DASH_IFRAME_SECONDS / DT); i++) {
        stepPlayer(player, { moveX: 0, moveY: 0 }, DT);
      }
      expect(player.dashRemaining).toBe(0);
      applyOilEvent(player, source);
      expect(player.oil).toBe(80 - drain - extra);
      expect(player.hitGraceRemaining).toBeGreaterThan(0);
      applyOilEvent(player, source);
      expect(player.oil).toBe(80 - drain - extra);
      for (let i = 0; i <= Math.ceil(HIT_GRACE_SECONDS / DT); i++) {
        stepPlayer(player, { moveX: 0, moveY: 0 }, DT);
      }
      applyOilEvent(player, source);
      expect(player.oil).toBe(80 - 2 * (drain + extra));
    }
  });

  it.each([['thorns', 8], ['acid-dew', 8], ['flare', 8]] as const)('%s costs the ordinary amount', (source, drain) => {
    const player = playerWith([GLASS]);
    applyOilEvent(player, source satisfies OilSource);
    expect(player.oil).toBe(60 - drain);
  });

  it('continuous drain, spore cloud exposure and latched Dewleech do not incur extra hit drain', () => {
    function simulate(held: string[]) {
      const player = playerWith(held);
      applyContinuousDrain(player, 1);
      expect(player.oil).toBe(59);
      const cloud = { kind: 'sporeling' as const, ...moteAt(player, 0), lifetimeRemaining: 3, drain: 4 };
      const leech = createEnemy('dewleech', player.x, player.y);
      leech.latched = true;
      for (let tick = 0; tick < 60; tick++) {
        stepSporeClouds(player, [cloud], DT);
        stepEnemies(player, { enemies: [leech], pollen: [], sporeClouds: [] }, DT);
      }
      return player.oil;
    }
    expect(simulate([])).toBeCloseTo(52, 8);
    expect(simulate([GLASS])).toBeCloseTo(52, 8);
  });
});
