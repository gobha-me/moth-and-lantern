/**
 * Integration #44 pure-TS contract (src/arena.ts, no DOM).
 *
 * import type { EnemyState } from './enemies';
 * import type { Player } from './player';
 * import type { Room, Run } from './run';
 * export interface ArenaExit {
 *   destinationRoomId: string | null; // null only for the final shrine -> Warden
 *   x: number; y: number; radius: number; // walkable native-pixel trigger circle
 * }
 * export interface Arena extends EnemyState {
 *   roomId: string;
 *   exits: ArenaExit[];
 * }
 * export function createArena(room: Room): Arena;
 * export function stepArena(player: Player, arena: Arena, dt: number): void;
 * export function swingArena(player: Player, arena: Arena): void;
 * export function flareArena(player: Player, arena: Arena): void;
 * export function findArenaExit(player: Player, arena: Arena): ArenaExit | null;
 * export type ExitDestination =
 *   | { kind: 'room'; floorIndex: number; room: Room }
 *   | { kind: 'warden' };
 * export function resolveRoomExit(run: Run, floorIndex: number, roomId: string,
 *   destinationRoomId: string | null): ExitDestination | null;
 *
 * createArena makes fresh enemy instances at (spawn.x * 320, spawn.y * 180),
 * starting with empty pollen/cloud lists and one trigger per outgoing graph
 * edge. A terminal shrine with no outgoing edge has a Warden trigger.
 * stepArena steps enemies and clouds and auto-collects pollen via existing
 * oil/light rules; it does not itself move the player or change rooms.
 * Swing/flare act on the arena's live lists. A kill and its pickup may
 * occur on the same tick. findArenaExit detects a trigger at the player's
 * current position; the caller handles transition and entry placement.
 * resolveRoomExit validates the directed graph and preserves ML-09's shrine
 * exit handoff, without changing the run or arena. The graph, not the trigger
 * placement, decides the next room. All floor indices are zero-based.
 *
 * #47 supersedes the placeholder layout and permits deterministic exclusion nudges.
 * All simulation steps below use the game's fixed 1/60-second tick (#40).
 */
import { describe, expect, it } from 'vitest';
import {
  createArena, findArenaExit, flareArena, resolveRoomExit, stepArena, swingArena,
  type Arena,
} from '../../src/arena';
import { SWING_ARC } from '../../src/combat';
import { createEnemy, SPORELING_TUNING, STINGER_TUNING } from '../../src/enemies';
import { FLARE_RADIUS, FLARE_STAGGER_SECONDS } from '../../src/flare';
import { lightRadiusForOil } from '../../src/lighting';
import { createPlayer, MAX_OIL, type Player } from '../../src/player';
import { generateRun, type EnemySpawn, type Room } from '../../src/run';

const DT = 1 / 60;
const WIDTH = 320;
const HEIGHT = 180;

function roomWith(...enemies: EnemySpawn[]): Room {
  return { id: 'fixture', type: 'combat', enemies, exits: ['next'], entries: [],
    shrineOffers: [], dewdrops: [] };
}

function encounter(kind: EnemySpawn['kind'], distance: number) {
  const player = createPlayer(WIDTH / 2, HEIGHT / 2);
  player.oil = 60;
  const arena = createArena(roomWith({ kind, x: (player.x + distance) / WIDTH, y: player.y / HEIGHT }));
  return { player, arena, enemy: arena.enemies[0] };
}

function ticks(player: Player, arena: Arena, count: number): void {
  for (let i = 0; i < count; i++) stepArena(player, arena, DT);
}

describe('live room construction', () => {
  it('loads exactly the generated enemies, in native playfield coordinates, on every floor', () => {
    const run = generateRun('int44-spawns');
    const original = structuredClone(run);
    for (const floor of run.floors) {
      for (const room of floor.rooms) {
        const arena = createArena(room);
        expect(arena.roomId).toBe(room.id);
        expect(arena.enemies).toHaveLength(room.enemies.length);
        const initialEnemies = structuredClone(arena.enemies);
        for (const [index, spawn] of room.enemies.entries()) {
          const enemy = arena.enemies[index];
          const raw = { x: spawn.x * WIDTH, y: spawn.y * HEIGHT };
          expect(enemy).toMatchObject(createEnemy(spawn.kind, enemy.x, enemy.y));
          const safe = Math.hypot(raw.x - 40, raw.y - 90) >= 56 &&
            arena.exits.every(exit => Math.hypot(raw.x - exit.x, raw.y - exit.y) >= 24);
          if (safe) expect(enemy).toMatchObject(raw);
          expect(Math.hypot(enemy.x - 40, enemy.y - 90)).toBeGreaterThanOrEqual(56);
          for (const exit of arena.exits) expect(Math.hypot(enemy.x - exit.x, enemy.y - exit.y)).toBeGreaterThanOrEqual(24);
        }
        expect(arena.pollen).toEqual([]);
        expect(arena.sporeClouds).toEqual([]);
        // No live mutations leak into the generated world or another room load.
        if (arena.enemies.length) arena.enemies[0].health = 0;
        expect(createArena(room).enemies).toEqual(initialEnemies);
      }
    }
    expect(run).toEqual(original);
  });

  it('steps a chasing Stinger and applies one existing contact hit to a stationary player', () => {
    const { player, arena, enemy } = encounter('stinger', STINGER_TUNING.meleeRadius + 10);
    const initialPosition = { x: player.x, y: player.y };
    const initialDistance = Math.hypot(enemy.x - player.x, enemy.y - player.y);
    const initialOil = player.oil;
    ticks(player, arena, 1);
    expect(Math.hypot(enemy.x - player.x, enemy.y - player.y)).toBeLessThan(initialDistance);
    expect(player.oil).toBe(initialOil);
    const budget = Math.ceil((initialDistance / STINGER_TUNING.speed + STINGER_TUNING.windupSeconds * 2) / DT) + 2;
    for (let i = 0; i < budget && player.oil === initialOil; i++) ticks(player, arena, 1);
    expect(player).toMatchObject(initialPosition);
    expect(player.oil).toBe(initialOil - 12);
  });

  it('does not passively drain oil in an empty room', () => {
    const player = createPlayer(160, 90);
    const arena = createArena(roomWith());
    ticks(player, arena, 60);
    expect(player.oil).toBe(MAX_OIL);
  });
});

describe('live combat and pickups', () => {
  it.each([60, MAX_OIL - 1])('swing kills, creates pollen, and a later pickup restores/clamps oil from %i', (oil) => {
    const { player, arena, enemy } = encounter('stinger', SWING_ARC.reach / 2);
    player.oil = oil;
    const health = enemy.health;
    swingArena(player, arena);
    expect(enemy.health).toBeLessThan(health);

    // Use a one-hit unit fixture rather than assuming the tuning of swing damage.
    enemy.health = 1;
    swingArena(player, arena);
    expect(enemy.health).toBeLessThanOrEqual(0);

    // Leave the drop outside the light before the death-processing tick.
    player.x = enemy.x - lightRadiusForOil(player.oil) - 1;
    ticks(player, arena, 1);
    expect(arena.enemies).toHaveLength(0);
    expect(arena.pollen).toHaveLength(STINGER_TUNING.pollenCount);
    expect(arena.pollen[0]).toMatchObject({ x: enemy.x, y: enemy.y });
    expect(player.oil).toBe(oil);
    const count = arena.pollen.length;
    ticks(player, arena, 3);
    expect(arena.pollen).toHaveLength(count);

    player.x = enemy.x;
    player.y = enemy.y;
    ticks(player, arena, 1);
    const expectedOil = Math.min(MAX_OIL, oil + 4 * count);
    expect(player.oil).toBe(expectedOil);
    expect(arena.pollen).toHaveLength(0);
    ticks(player, arena, 10);
    expect(player.oil).toBe(expectedOil);
    expect(arena.pollen).toHaveLength(0);
  });

  it('flare spends oil and moves/staggers the actual live enemy', () => {
    const { player, arena, enemy } = encounter('stinger', FLARE_RADIUS / 2);
    const oil = player.oil;
    const x = enemy.x;
    flareArena(player, arena);
    expect(player.oil).toBe(oil - 8);
    expect(arena.enemies).toHaveLength(1);
    expect(enemy.x).toBeGreaterThan(x);
    expect(enemy.staggerRemaining).toBeCloseTo(FLARE_STAGGER_SECONDS);
    const displacedX = enemy.x;
    ticks(player, arena, 1);
    expect(enemy.x).toBeCloseTo(displacedX);
    expect(enemy.staggerRemaining).toBeCloseTo(FLARE_STAGGER_SECONDS - DT);
  });

  it('steps a death cloud, drains oil in its footprint, then flares it away without erasing it', () => {
    const { player, arena, enemy } = encounter('sporeling', SWING_ARC.reach / 2);
    enemy.health = 1;
    swingArena(player, arena);
    player.x = enemy.x - Math.max(lightRadiusForOil(player.oil), SPORELING_TUNING.burstRadius, SPORELING_TUNING.cloudRadius) - 1;
    const budget = Math.ceil(SPORELING_TUNING.windupSeconds / DT) + 3;
    for (let i = 0; i < budget && !arena.sporeClouds.length; i++) ticks(player, arena, 1);
    expect(arena.enemies).toHaveLength(0);
    expect(arena.sporeClouds).toHaveLength(1);
    expect(player.oil).toBe(60);

    const [cloud] = arena.sporeClouds;
    // Collect the pollen first, then measure only cloud drain.
    player.x = cloud.x;
    player.y = cloud.y;
    ticks(player, arena, 1);
    expect(arena.pollen).toHaveLength(0);
    const oil = player.oil;
    const lifetime = cloud.lifetimeRemaining;
    ticks(player, arena, 1);
    expect(player.oil).toBeCloseTo(oil - cloud.drain * DT);
    expect(cloud.lifetimeRemaining).toBeCloseTo(lifetime - DT);

    const beforeFlare = player.oil;
    const remaining = cloud.lifetimeRemaining;
    flareArena(player, arena);
    expect(player.oil).toBeCloseTo(beforeFlare - 8);
    expect(arena.sporeClouds).toHaveLength(1);
    expect(Math.hypot(cloud.x - player.x, cloud.y - player.y)).toBeCloseTo(FLARE_RADIUS);
    expect(cloud.lifetimeRemaining).toBeCloseTo(remaining);

    ticks(player, arena, 1);
    expect(player.oil).toBeCloseTo(beforeFlare - 8);
    ticks(player, arena, Math.ceil(remaining / DT) + 1);
    expect(arena.sporeClouds).toHaveLength(0);
    expect(player.oil).toBeCloseTo(beforeFlare - 8);
  });
});

describe('directed room exits and ML-09 floor handoff', () => {
  it('exposes a walkable trigger for each actual exit, including the final shrine', () => {
    const run = generateRun('int44-doors');
    const player = createPlayer(160, 90);
    for (const floor of run.floors) {
      for (const room of floor.rooms) {
        const arena = createArena(room);
        expect(arena.exits.map((exit) => exit.destinationRoomId).sort())
          .toEqual((room.exits.length ? [...room.exits] : [null]).sort());
        for (const exit of arena.exits) {
          expect(exit.x).toBeGreaterThanOrEqual(0);
          expect(exit.x).toBeLessThanOrEqual(WIDTH);
          expect(exit.y).toBeGreaterThanOrEqual(0);
          expect(exit.y).toBeLessThanOrEqual(HEIGHT);
          expect(exit.radius).toBe(16);
          player.x = exit.x;
          player.y = exit.y;
          expect(findArenaExit(player, arena)).toEqual(exit);
        }
      }
    }
  });

  it('rejects unrelated rooms, backwards edges and premature Warden transitions', () => {
    const run = generateRun('int44-doors');
    const floor = run.floors[0];
    const start = floor.rooms.find((room) => room.id === floor.startRoomId)!;
    const next = floor.rooms.find((room) => room.id === start.exits[0])!;
    expect(resolveRoomExit(run, 0, start.id, floor.endRoomId)).toBeNull();
    expect(resolveRoomExit(run, 0, next.id, start.id)).toBeNull();
    expect(resolveRoomExit(run, 0, start.id, null)).toBeNull();
    expect(resolveRoomExit(run, 0, floor.endRoomId, null)).toBeNull();
    expect(resolveRoomExit(run, 0, 'missing-room', next.id)).toBeNull();
  });

  it('follows every floor from start to shrine and loads only the destination room state', () => {
    const run = generateRun('int44-doors');
    for (const [floorIndex, floor] of run.floors.entries()) {
      let room = floor.rooms.find((candidate) => candidate.id === floor.startRoomId)!;
      let arena = createArena(room);
      const visited = new Set<string>();
      while (room.id !== floor.endRoomId) {
        expect(visited.has(room.id)).toBe(false);
        visited.add(room.id);
        const exitId = room.exits[0];
        const next = floor.rooms.find((candidate) => candidate.id === exitId)!;
        expect(next.entries).toContain(room.id);
        // Old pollen and clouds must not leak to the new room.
        arena.pollen.push({ x: 1, y: 2 });
        arena.sporeClouds.push({ kind: 'sporeling', x: 1, y: 2, lifetimeRemaining: 1, drain: 4 });
        const destination = resolveRoomExit(run, floorIndex, room.id, exitId);
        expect(destination).toEqual({ kind: 'room', floorIndex, room: next });
        if (destination?.kind !== 'room') throw new Error('Expected a connected room');
        room = destination.room;
        arena = createArena(room);
        expect(arena.roomId).toBe(next.id);
        expect(arena.enemies).toHaveLength(next.enemies.length);
        expect(arena.pollen).toHaveLength(0);
        expect(arena.sporeClouds).toHaveLength(0);
      }
      expect(room.type).toBe('shrine');
      const nextFloor = run.floors[floorIndex + 1];
      expect(resolveRoomExit(run, floorIndex, room.id, room.exits[0] ?? null))
        .toEqual(nextFloor
          ? { kind: 'room', floorIndex: floorIndex + 1, room: nextFloor.rooms.find((r) => r.id === nextFloor.startRoomId) }
          : { kind: 'warden' });
    }
  });
});
