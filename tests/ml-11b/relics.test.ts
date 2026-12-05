/**
 * ML-11b pure TypeScript contract — extend src/relics.ts, not the wave A API.
 *
 * type Held = readonly string[]; // existing player/run inventory
 * export function dashOilCost(held: Held): number;           // 0 or 2
 * export function emberTrailSeconds(held: Held): number;     // 0 or 2 s
 * export function reservoirCapacity(held: Held): number;     // 0 or 20 oil
 * export function swingReachMultiplier(held: Held): number;  // 1 or 1.5
 * export function extraSwingRecovery(held: Held): number;     // 0 or 0.15 s
 * export function extraFlareCost(held: Held): number;         // 0 or 3
 * export function mothDecoySeconds(held: Held): number;       // 0 or 3 s
 * export const MOTH_DECOY_DRAW_SAMPLE_DISTANCE: number;
 *   Named placeholder tuning: a positive near-decoy native-pixel distance
 *   at which a free Sporeling is actively attracted. Tests use this value
 *   for encounter placement, not as a prescribed range or stopping radius.
 * export function petalShieldCharges(held: Held): number;    // 0 or 1 per room
 * export function extraPollenDrops(held: Held): number;       // 0 or 2 motes
 * export function dewdropRestore(held: Held): number;        // 20 without Chorus, 10 with
 *
 * type Point = { x: number; y: number };
 * export interface RelicState {
 *   storedOil: number;
 *   petalShieldUsed: boolean;
 *   swingRecoveryRemaining: number;
 *   emberTrails: readonly { from: Point; to: Point; lifetimeRemaining: number }[];
 *   mothDecoys: readonly (Point & { lifetimeRemaining: number })[];
 * }
 * export function getRelicState(player: Player): RelicState;
 *   Read actual per-player/room simulation state, not recomputed expectations.
 *   The trail segments describe the live burning line (one or many segments,
 *   not a mandated internal geometry); from/to are points on the burning line.
 *   Decoy coordinates describe the actual glowing lure/pursuit target.
 * export function storeReservoirOil(player: Player, offeredOil: number): number;
 *   Admit offered, not-yet-allocated oil to storage, return accepted quantity.
 *   This tests the storage primitive; callers own the source/debit of the oil.
 *   Does NOT decide manual deposit, pickup overflow, acquisition, etc.
 * export function resetPetalShieldForRoom(player: Player): void;
 *   Call on entering a new room. No extra charge within the same room.
 *
 * src/combat.ts:
 * export function swingRecoverySeconds(held: Held): number;
 *   Ordinary recovery tuning + extraSwingRecovery(held). Preserve existing
 *   no-relic behavior (currently ungated); what base recovery should be is
 *   an Arete decision. Swing accepts an attack only when ready and starts
 *   the recovery timer. stepPlayer advances it on fixed ticks.
 *
 * src/shrine.ts (backward-compatible extensions):
 * export function pourReservoirAtShrine(player: Player, room: Room): boolean;
 *   With storage and sufficient active headroom, transfer stored oil back to
 *   active oil, without duplication. Reject non-shrine rooms. No assertion
 *   about UI placement, choice consumption or partial transfer at cap.
 *
 * Existing entry points must consume the modifiers/state: stepPlayer charges
 * once per accepted dash and creates the burning line; stepArena advances
 * room effects and applies trail damage; swing uses reach + recovery; flare
 * charges through the real oil path and creates the decoy; stepEnemies uses
 * its lure and adds pollen on enemy death; applyHit respects shield/storage
 * after dash invulnerability; applyOilEvent(player, 'dewdrop') uses
 * dewdropRestore(held) through the existing changeOil cap logic (base 20,
 * Chorus 10). Other oil sources are unaffected by Chorus. State starts
 * empty on new players. No globals. Distances are
 * native pixels, seconds advance by 1/60. No change to wave A or ML-10 API.
 *
 * Unspecified tuning: tests observe the actual trail/decoy state and do not
 * choose a line width, damage amount/cadence, decoy position/range, or AI
 * policy for all enemy kinds. They require a burning line to hurt an enemy
 * on the line and a nearby chasing enemy to be drawn to the decoy instead
 * of the player. Timer assertions tolerate the fixed-tick expiry boundary.
 * First unblocked contact with Petal Shield + enough stored oil pays the
 * ordinary hit from storage, not active oil; no assertions for insufficient
 * storage, other hit types, or reset semantics beyond entering a new room.
 * Ember + Long Chain are independent effects, not an invented extra bonus.
 * All ten registry IDs now participate in seeded offers, two distinct per
 * shrine; cross-shrine duplicates and RNG algorithm remain unconstrained.
 */

import { describe, expect, it } from 'vitest';
import { createArena, stepArena } from '../../src/arena';
import * as combat from '../../src/combat';
import { createEnemy, SPORELING_TUNING, stepEnemies, type EnemyState } from '../../src/enemies';
import { flare } from '../../src/flare';
import { createPlayer, DASH_IFRAME_SECONDS, MAX_OIL, stepPlayer, type Player } from '../../src/player';
import * as relics from '../../src/relics';
import { generateRun, type EnemyKind } from '../../src/run';
import * as shrine from '../../src/shrine';

const EMBER = 'ember-trail';
const DEW = 'dew-reservoir';
const CHAIN = 'long-chain';
const DUST = 'moth-dust';
const PETAL = 'petal-shield';
const CHORUS = 'pollen-chorus';
const EMPTY = [] as const;
const DT = 1 / 60;
const WORLD = generateRun('ml11b-fixture');
const ROOM = WORLD.floors[0].rooms.find(room => room.id === WORLD.floors[0].startRoomId)!;
const SHRINE = WORLD.floors[0].rooms.find(room => room.id === WORLD.floors[0].endRoomId)!;

function playerWith(held: readonly string[], oil = 60): Player {
  const player = createPlayer(160, 90);
  player.relics = Object.freeze([...held]);
  player.oil = oil;
  return player;
}

function emptyArena() {
  return createArena({ ...ROOM, enemies: [] });
}

function ticks(player: Player, arena: ReturnType<typeof emptyArena>, count: number): void {
  for (let i = 0; i < count; i++) {
    stepPlayer(player, { moveX: 0, moveY: 0 }, DT);
    stepArena(player, arena, DT);
  }
}

function dash(player: Player, arena: ReturnType<typeof emptyArena>): void {
  stepPlayer(player, { moveX: 1, moveY: 0, dash: true }, DT);
  stepArena(player, arena, DT);
  ticks(player, arena, Math.ceil(DASH_IFRAME_SECONDS / DT));
}

describe('ML-11b seeded offers', () => {
  it('offers two distinct registered IDs per shrine, with all ten represented across deterministic seeds', () => {
    const ids = relics.RELICS.map(relic => relic.id);
    expect(new Set(ids).size).toBe(10);
    const seen = new Set<string>();
    const pairs = new Set<string>();
    const offersFor = (seed: string) => generateRun(seed).floors.map(floor => {
      const room = floor.rooms.find(room => room.id === floor.endRoomId);
      expect(room?.type).toBe('shrine');
      return room!.shrineOffers;
    });
    for (let i = 0; i < 128; i++) {
      const seed = `ml11b-offers-${i}`;
      const offers = offersFor(seed);
      expect(offers).toHaveLength(3);
      expect(offersFor(seed)).toEqual(offers);
      for (const pair of offers) {
        expect(pair).toHaveLength(2);
        expect(new Set(pair).size).toBe(2);
        for (const id of pair) {
          expect(ids).toContain(id);
          seen.add(id);
        }
        pairs.add(JSON.stringify([...pair].sort()));
      }
    }
    expect([...seen].sort()).toEqual([...ids].sort());
    expect(pairs.size).toBeGreaterThan(1);
  });
});

describe('ML-11b inventory modifiers', () => {
  it('has neutral defaults, including with unrelated/opaque relic IDs', () => {
    for (const held of [EMPTY, ['glass-wick', 'opaque-id']]) {
      expect(relics.dashOilCost(held)).toBe(0);
      expect(relics.emberTrailSeconds(held)).toBe(0);
      expect(relics.reservoirCapacity(held)).toBe(0);
      expect(relics.swingReachMultiplier(held)).toBe(1);
      expect(relics.extraSwingRecovery(held)).toBe(0);
      expect(relics.extraFlareCost(held)).toBe(0);
      expect(relics.mothDecoySeconds(held)).toBe(0);
      expect(relics.petalShieldCharges(held)).toBe(0);
      expect(relics.extraPollenDrops(held)).toBe(0);
      expect(relics.dewdropRestore(held)).toBe(20);
    }
  });

  it('Ember Trail costs 2 oil per dash and burns for 2 seconds, independently of Long Chain', () => {
    for (const held of [[EMBER], [EMBER, CHAIN]]) {
      expect(relics.dashOilCost(held)).toBe(2);
      expect(relics.emberTrailSeconds(held)).toBe(2);
    }
    expect(relics.dashOilCost([CHAIN])).toBe(0);
  });

  it('Dew Reservoir holds up to 20 oil independently of Petal Shield', () => {
    expect(relics.reservoirCapacity([DEW])).toBe(20);
    expect(relics.reservoirCapacity([DEW, PETAL])).toBe(20);
    expect(relics.reservoirCapacity([PETAL])).toBe(0);
  });

  it('Long Chain extends reach by 50% and recovery by 0.15 seconds, independently of Ember Trail', () => {
    for (const held of [[CHAIN], [CHAIN, EMBER]]) {
      expect(relics.swingReachMultiplier(held)).toBe(1.5);
      expect(relics.extraSwingRecovery(held)).toBe(0.15);
      expect(combat.swingRecoverySeconds(held) - combat.swingRecoverySeconds(EMPTY)).toBeCloseTo(0.15, 10);
    }
    expect(relics.swingReachMultiplier([EMBER])).toBe(1);
  });

  it('Moth Dust adds 3 oil to a flare and its decoy lasts 3 seconds', () => {
    expect(relics.extraFlareCost([DUST])).toBe(3);
    expect(relics.mothDecoySeconds([DUST])).toBe(3);
    expect(relics.dashOilCost([DUST])).toBe(0);
  });

  it('Petal Shield grants one charge per room even with Dew Reservoir', () => {
    expect(relics.petalShieldCharges([PETAL])).toBe(1);
    expect(relics.petalShieldCharges([DEW, PETAL])).toBe(1);
    expect(relics.petalShieldCharges([DEW])).toBe(0);
  });

  it('Pollen Chorus adds two motes and halves only Dewdrop restoration', () => {
    expect(relics.extraPollenDrops([CHORUS])).toBe(2);
    expect(relics.dewdropRestore([CHORUS])).toBe(10);
    expect(relics.extraFlareCost([CHORUS])).toBe(0);
    expect(relics.extraHitDrain([CHORUS])).toBe(0);
  });
});

describe('Ember Trail simulation', () => {
  it('charges per accepted dash, not per tick or repeated request during the dash', () => {
    const player = playerWith([EMBER]);
    stepPlayer(player, { moveX: 1, moveY: 0, dash: true }, DT);
    expect(player.oil).toBe(58);
    stepPlayer(player, { moveX: 1, moveY: 0, dash: true }, DT);
    expect(player.oil).toBe(58);
    const arena = emptyArena();
    ticks(player, arena, Math.ceil(DASH_IFRAME_SECONDS / DT) + 1);
    expect(player.oil).toBe(58);
    dash(player, arena);
    expect(player.oil).toBe(56);

    const ordinary = playerWith(EMPTY);
    dash(ordinary, emptyArena());
    expect(ordinary.oil).toBe(60);
    expect(relics.getRelicState(ordinary).emberTrails).toHaveLength(0);
  });

  it('leaves a burning line, damages an enemy on it without a swing, and expires after two seconds', () => {
    const player = playerWith([EMBER]);
    const arena = emptyArena();
    expect(relics.getRelicState(player).emberTrails).toHaveLength(0);
    const startX = player.x;
    dash(player, arena);
    expect(player.x).toBeGreaterThan(startX);
    const segments = relics.getRelicState(player).emberTrails;
    expect(segments.length).toBeGreaterThan(0);
    const latest = segments.reduce((a, b) => a.lifetimeRemaining > b.lifetimeRemaining ? a : b);
    expect(latest.lifetimeRemaining).toBeGreaterThanOrEqual(2 - DASH_IFRAME_SECONDS - 2 * DT);
    expect(latest.lifetimeRemaining).toBeLessThanOrEqual(2 + 1e-8);
    expect(segments.some(({ from, to }) => Math.hypot(to.x - from.x, to.y - from.y) > 0)).toBe(true);

    // The representation can be subdivided; use a point on a live segment.
    const position = { x: (latest.from.x + latest.to.x) / 2, y: (latest.from.y + latest.to.y) / 2 };
    // A living Sporeling cannot drain oil with contact, so the player
    // remains alive for the whole expiry test regardless of trail tuning.
    const target = createEnemy('sporeling', position.x, position.y);
    target.health = 10000;
    arena.enemies.push(target);
    const before = target.health;
    const untilAlmostExpired = Math.floor(latest.lifetimeRemaining / DT) - 2;
    ticks(player, arena, untilAlmostExpired);
    expect(target.health).toBeLessThan(before);
    expect(relics.getRelicState(player).emberTrails.length).toBeGreaterThan(0);
    ticks(player, arena, 4);
    expect(relics.getRelicState(player).emberTrails).toHaveLength(0);
    target.x = position.x;
    target.y = position.y;
    const after = target.health;
    ticks(player, arena, 12);
    expect(target.health).toBe(after);
  });
});

describe('Dew Reservoir and Petal Shield', () => {
  it('caps stored oil at 20, keeps it separate from active oil and rejects storage without the relic', () => {
    const player = playerWith([DEW]);
    expect(relics.getRelicState(player).storedOil).toBe(0);
    expect(relics.storeReservoirOil(player, 13)).toBe(13);
    expect(relics.storeReservoirOil(player, 12)).toBe(7);
    expect(relics.storeReservoirOil(player, 1)).toBe(0);
    expect(relics.getRelicState(player).storedOil).toBe(20);
    expect(player.oil).toBe(60);

    const ordinary = playerWith(EMPTY);
    expect(relics.storeReservoirOil(ordinary, 20)).toBe(0);
    expect(relics.getRelicState(ordinary).storedOil).toBe(0);
  });

  it('keeps stored oil safe through ordinary hits and transfers it back at a shrine only', () => {
    const player = playerWith([DEW]);
    relics.storeReservoirOil(player, 20);
    combat.applyOilEvent(player, 'enemy-contact');
    ticks(player, emptyArena(), 25); // allow discrete hit grace to expire
    combat.applyOilEvent(player, 'enemy-projectile');
    expect(player.oil).toBe(36);
    expect(relics.getRelicState(player).storedOil).toBe(20);
    expect(shrine.pourReservoirAtShrine(player, ROOM)).toBe(false);
    expect(player.oil).toBe(36);
    expect(relics.getRelicState(player).storedOil).toBe(20);
    expect(shrine.pourReservoirAtShrine(player, SHRINE)).toBe(true);
    expect(player.oil).toBe(56);
    expect(relics.getRelicState(player).storedOil).toBe(0);
    shrine.pourReservoirAtShrine(player, SHRINE);
    expect(player.oil).toBe(56);
  });

  it('absorbs just the first accepted hit in a room, not voluntary flare spending or a dash-blocked hit', () => {
    const player = playerWith([PETAL]);
    expect(relics.getRelicState(player).petalShieldUsed).toBe(false);
    flare(player, [], []);
    expect(player.oil).toBe(52);
    expect(relics.getRelicState(player).petalShieldUsed).toBe(false);
    stepPlayer(player, { moveX: 1, moveY: 0, dash: true }, DT);
    combat.applyHit(player, 12);
    expect(player.oil).toBe(52);
    expect(relics.getRelicState(player).petalShieldUsed).toBe(false);
    ticks(player, emptyArena(), Math.ceil(DASH_IFRAME_SECONDS / DT) + 1);

    combat.applyHit(player, 12);
    expect(player.oil).toBe(52);
    expect(relics.getRelicState(player).petalShieldUsed).toBe(true);
    ticks(player, emptyArena(), 120);
    combat.applyHit(player, 12);
    expect(player.oil).toBe(40);
    expect(relics.getRelicState(player).petalShieldUsed).toBe(true);

    ticks(player, emptyArena(), 25);
    relics.resetPetalShieldForRoom(player);
    expect(relics.getRelicState(player).petalShieldUsed).toBe(false);
    combat.applyHit(player, 12);
    expect(player.oil).toBe(40);
    expect(relics.getRelicState(player).petalShieldUsed).toBe(true);
    expect(relics.getRelicState(playerWith([PETAL])).petalShieldUsed).toBe(false);
  });

  it.each([[DEW, PETAL], [PETAL, DEW]])('routes only the first contact hit to sufficient stored oil (%s + %s)', (first, second) => {
    const player = playerWith([first, second]);
    relics.storeReservoirOil(player, 20);
    combat.applyOilEvent(player, 'enemy-contact');
    expect(player.oil).toBe(60);
    expect(relics.getRelicState(player).storedOil).toBe(8);
    expect(relics.getRelicState(player).petalShieldUsed).toBe(true);
    ticks(player, emptyArena(), 25);
    combat.applyOilEvent(player, 'enemy-contact');
    expect(player.oil).toBe(48);
    expect(relics.getRelicState(player).storedOil).toBe(8);
  });
});

describe('Long Chain combat', () => {
  it('extends the edge of the swing to 150% without widening its arc or changing damage', () => {
    const targets = () => [
      { x: 160 + combat.SWING_ARC.reach * 0.8, y: 90, health: 100 },
      { x: 160 + combat.SWING_ARC.reach * 1.49, y: 90, health: 100 },
      { x: 160 + combat.SWING_ARC.reach * 1.5 + combat.ENEMY_HITTABLE_RADIUS + 0.01, y: 90, health: 100 },
      { x: 160 - combat.SWING_ARC.reach * 0.8, y: 90, health: 100 },
    ];
    const ordinary = targets();
    combat.swing(playerWith(EMPTY), ordinary);
    expect(ordinary[0].health).toBeLessThan(100);
    expect(ordinary.slice(1).map(enemy => enemy.health)).toEqual([100, 100, 100]);
    const extended = targets();
    combat.swing(playerWith([CHAIN, EMBER]), extended);
    expect(extended[0].health).toBe(ordinary[0].health);
    expect(extended[1].health).toBe(ordinary[0].health);
    expect(extended.slice(2).map(enemy => enemy.health)).toEqual([100, 100]);
  });

  it('rejects swings during its additional recovery and permits a swing once recovered', () => {
    const player = playerWith([CHAIN]);
    const arena = emptyArena();
    const target = { x: player.x + combat.SWING_ARC.reach * 0.8, y: player.y, health: 100 };
    combat.swing(player, [target]);
    const once = target.health;
    expect(once).toBeLessThan(100);
    const duration = combat.swingRecoverySeconds([CHAIN]);
    expect(relics.getRelicState(player).swingRecoveryRemaining).toBeCloseTo(duration, 8);
    combat.swing(player, [target]);
    expect(target.health).toBe(once);
    ticks(player, arena, Math.floor(duration / DT) - 1);
    expect(relics.getRelicState(player).swingRecoveryRemaining).toBeGreaterThan(0);
    combat.swing(player, [target]);
    expect(target.health).toBe(once);
    ticks(player, arena, 3);
    expect(relics.getRelicState(player).swingRecoveryRemaining).toBeCloseTo(0, 8);
    combat.swing(player, [target]);
    expect(target.health).toBe(once - (100 - once));
  });
});

describe('Moth Dust simulation', () => {
  it('charges 11 oil per flare, draws an enemy toward the decoy, then expires at three seconds', () => {
    const ordinary = playerWith(EMPTY);
    flare(ordinary, [], []);
    expect(ordinary.oil).toBe(52);
    expect(relics.getRelicState(ordinary).mothDecoys).toHaveLength(0);

    const player = playerWith([DUST]);
    const arena = emptyArena();
    flare(player, arena.enemies, arena.sporeClouds);
    expect(player.oil).toBe(49);
    const decoys = relics.getRelicState(player).mothDecoys;
    expect(decoys).toHaveLength(1);
    const decoy = { ...decoys[0] };
    expect(decoy.lifetimeRemaining).toBeCloseTo(3, 8);

    // Put the player and the lure on opposite sides of a nearby Sporeling.
    // No new flare or stagger can explain movement away from the player.
    const sampleDistance = relics.MOTH_DECOY_DRAW_SAMPLE_DISTANCE;
    expect(Number.isFinite(sampleDistance)).toBe(true);
    expect(sampleDistance).toBeGreaterThan(0);
    player.x = decoy.x + sampleDistance + 35;
    player.y = decoy.y;
    const enemy = createEnemy('sporeling', decoy.x + sampleDistance, decoy.y);
    arena.enemies.push(enemy);
    ticks(player, arena, 6);
    expect(Math.hypot(enemy.x - decoy.x, enemy.y - decoy.y)).toBeLessThan(sampleDistance);
    expect(Math.hypot(enemy.x - player.x, enemy.y - player.y)).toBeGreaterThan(35);
    ticks(player, arena, 172); // total 178 ticks: still within 3 seconds.
    expect(relics.getRelicState(player).mothDecoys.length).toBeGreaterThan(0);
    ticks(player, arena, 4);
    expect(relics.getRelicState(player).mothDecoys).toHaveLength(0);

    flare(player, [], []);
    expect(player.oil).toBe(38);
  });
});

describe('Pollen Chorus', () => {
  it.each(['stinger', 'sporeling', 'lurewing', 'dewleech'] as const)('adds exactly two motes to a killed %s', (kind: EnemyKind) => {
    const drops = (held: readonly string[]) => {
      const player = playerWith(held);
      const enemy = createEnemy(kind, player.x + 100, player.y);
      enemy.health = 0; // Isolate the existing enemy-death/drop path.
      const state: EnemyState = { enemies: [enemy], pollen: [], sporeClouds: [] };
      for (let i = 0; i < Math.ceil(SPORELING_TUNING.windupSeconds / DT) + 2; i++) {
        stepEnemies(player, state, DT);
      }
      expect(state.enemies).toHaveLength(0);
      return state.pollen.length;
    };
    const normal = drops(EMPTY);
    expect(normal).toBeGreaterThan(0);
    expect(drops([CHORUS])).toBe(normal + 2);
  });

  it.each([
    { held: EMPTY }, { held: [CHAIN] }, { held: [PETAL] },
    { held: [CHAIN, PETAL] }, { held: [DUST] }, { held: ['glass-wick'] },
  ])('restores exactly 10 oil from a Dewdrop instead of the ordinary 20 through applyOilEvent ($held)', ({ held }) => {
    const ordinary = playerWith(held, 60);
    const chorus = playerWith([...held, CHORUS], 60);
    combat.applyOilEvent(ordinary, 'dewdrop');
    combat.applyOilEvent(chorus, 'dewdrop');
    expect(ordinary.oil).toBe(80);
    expect(chorus.oil).toBe(70);
    expect(relics.dewdropRestore(held)).toBe(20);
    expect(relics.dewdropRestore([...held, CHORUS])).toBe(10);
  });

  it.each([
    { held: EMPTY, startingOil: 85, ordinaryOil: 100, chorusOil: 95 },
    { held: EMPTY, startingOil: 95, ordinaryOil: 100, chorusOil: 100 },
    { held: EMPTY, startingOil: MAX_OIL, ordinaryOil: 100, chorusOil: 100 },
    { held: ['steady-flame'], startingOil: 50, ordinaryOil: 70, chorusOil: 60 },
    { held: ['steady-flame'], startingOil: 65, ordinaryOil: 80, chorusOil: 75 },
    { held: ['steady-flame'], startingOil: 75, ordinaryOil: 80, chorusOil: 80 },
    { held: ['steady-flame'], startingOil: 80, ordinaryOil: 80, chorusOil: 80 },
  ])('clamps Dewdrop restoration at the current oil cap ($held, oil $startingOil)', ({
    held, startingOil, ordinaryOil, chorusOil,
  }) => {
    const ordinary = playerWith(held, startingOil);
    const chorus = playerWith([...held, CHORUS], startingOil);
    combat.applyOilEvent(ordinary, 'dewdrop');
    combat.applyOilEvent(chorus, 'dewdrop');
    expect(ordinary.oil).toBe(ordinaryOil);
    expect(chorus.oil).toBe(chorusOil);
  });

  it('leaves pollen gain, flare cost and hit drain unchanged', () => {
    for (const chorus of [EMPTY, [CHORUS]]) {
      const player = playerWith(chorus);
      combat.applyOilEvent(player, 'pollen');
      expect(player.oil).toBe(64);
      flare(player, [], []);
      expect(player.oil).toBe(56);
      combat.applyOilEvent(player, 'enemy-contact');
      expect(player.oil).toBe(44);
      ticks(player, emptyArena(), 25); // allow discrete hit grace to expire
      combat.applyOilEvent(player, 'enemy-projectile');
      expect(player.oil).toBe(32);
    }
  });

  it('preserves the existing Glass Wick hit drain', () => {
    const player = playerWith([CHORUS, 'glass-wick']);
    combat.applyOilEvent(player, 'enemy-contact');
    expect(player.oil).toBe(44);
  });

  it('preserves the Moth Dust flare cost', () => {
    const player = playerWith([CHORUS, DUST]);
    flare(player, [], []);
    expect(player.oil).toBe(49);
  });

  it('preserves independent Long Chain and Petal Shield modifiers', () => {
    const held = [CHORUS, CHAIN, PETAL];
    expect(relics.extraPollenDrops(held)).toBe(2);
    expect(relics.dewdropRestore(held)).toBe(10);
    expect(relics.swingReachMultiplier(held)).toBe(1.5);
    expect(relics.extraSwingRecovery(held)).toBe(0.15);
    expect(relics.petalShieldCharges(held)).toBe(1);
  });
});
