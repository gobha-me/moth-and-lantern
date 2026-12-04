/**
 * Expected API in src/run.ts: generateRun(seed: string): Run.
 *
 * Run = { seed: string; floors: Floor[] }
 * Floor = { startRoomId: string; endRoomId: string; rooms: Room[] }
 * Room = {
 *   id: string;
 *   type: 'combat' | 'hazard' | 'shrine' | 'quiet';
 *   exits: string[];
 *   entries: string[];
 *   enemies: { kind: EnemyKind; x: number; y: number }[];
 *   shrineOffers: string[];
 *   dewdrops: { x: number; y: number }[];
 * }
 * EnemyKind = 'stinger' | 'sporeling' | 'lurewing' | 'dewleech'.
 *
 * Echo the original seed and hash the string to an unsigned 32-bit integer
 * to seed the existing mulberry32 in src/random.ts. The hash algorithm is open.
 * All generated data must replay from the seed, including list order.
 *
 * The three floors are in progression order, with 6–8 rooms each plus a
 * terminal shrine, distinct start/end rooms, and combat as the most common type.
 * Combat rooms contain enemy spawns. The floor 1 pool is Stingers and
 * Sporelings, floor 2 adds Lurewings, and floor 3 adds Dewleeches. The new
 * kinds on each floor and mixed groups on floor 3 appear across seeds.
 * Shrine rooms expose at least one offer ID; quiet rooms contain one dewdrop.
 * Coordinates are finite room-local values. Use empty arrays for absent data.
 * Hazard and quiet rooms appear across seeds; their per-floor counts are open.
 *
 * Room IDs are unique across the run. Exits name directed traversal choices;
 * entries record the reciprocal incoming links for those same directed edges.
 * A floor starts with a choice of two or three rooms. Other nonterminal rooms
 * may have one exit for corridors and merges, or two or three for forks.
 * Every room can be reached from its floor start using only that floor's exits.
 * The only inter-floor edge leaves a floor end for the next floor start.
 * The final floor end has no exits and is the handoff to the Warden encounter.
 */

import { describe, expect, it } from 'vitest';
import { generateRun } from '../../src/run';

type Run = ReturnType<typeof generateRun>;
type Floor = Run['floors'][number];
type Room = Floor['rooms'][number];
type EnemyKind = Room['enemies'][number]['kind'];

const ROOM_TYPES = ['combat', 'hazard', 'shrine', 'quiet'] as const;
const ENEMY_POOLS: ReadonlyArray<readonly EnemyKind[]> = [
  ['stinger', 'sporeling'],
  ['stinger', 'sporeling', 'lurewing'],
  ['stinger', 'sporeling', 'lurewing', 'dewleech'],
];

const SEEDS = Array.from({ length: 200 }, (_, index) => {
  const prefix = (Math.imul(index + 1, 0x9e3779b1) >>> 0).toString(36);
  const suffix = (Math.imul(index + 83, 0x85ebca6b) >>> 0).toString(36);
  return `${prefix}-${suffix}`;
});

type LayoutRoom = { room: Room; group: string };

function* roomOrderings(items: readonly LayoutRoom[]): Generator<Room[]> {
  if (items.length === 0) {
    yield [];
    return;
  }

  for (const [index, item] of items.entries()) {
    if (item.group !== items[0].group) break;
    const remaining = [...items.slice(0, index), ...items.slice(index + 1)];
    for (const tail of roomOrderings(remaining)) {
      yield [item.room, ...tail];
    }
  }
}

function floorLayoutKey(floor: Floor): string {
  const start = floor.rooms.find((room) => room.id === floor.startRoomId);
  const end = floor.rooms.find((room) => room.id === floor.endRoomId);
  if (!start || !end || start === end || floor.rooms.length > 9) {
    throw new Error('Layout comparison requires distinct start and end rooms and at most nine rooms');
  }

  // A room's type and adjacency from the fixed start survive any renaming.
  // Assign labels in group order and permute only within each group.
  const interior = floor.rooms
    .filter((room) => room !== start && room !== end)
    .map((room) => ({ room, group: `${room.type}:${start.exits.includes(room.id)}` }))
    .sort((left, right) => left.group.localeCompare(right.group));
  let smallest: string | undefined;

  for (const ordering of roomOrderings(interior)) {
    const rooms = [start, ...ordering, end];
    const labels = new Map(rooms.map((room, index) => [room.id, index]));
    const key = JSON.stringify(rooms.map((room) => [
      room.type,
      room.exits.filter((id) => labels.has(id)).map((id) => labels.get(id)!).sort((a, b) => a - b),
    ]));
    if (smallest === undefined || key < smallest) smallest = key;
  }

  return smallest!;
}

describe('seeded run generation', () => {
  it('replays the complete run after generating other seeds', () => {
    const seeds = [...SEEDS, '', '0', '  Moonflower  ', '蛾-🌙'];
    const originals = seeds.map((seed) => {
      const run = generateRun(seed);
      expect(run.seed).toBe(seed);
      return structuredClone(run);
    });

    for (let index = seeds.length - 1; index >= 0; index -= 1) {
      const seed = seeds[index];
      expect(generateRun(seed), `seed ${JSON.stringify(seed)}`).toStrictEqual(originals[index]);
    }
  });

  it('produces at least 90% distinct room layouts across 200 seeds', () => {
    const layouts = new Set(SEEDS.map((seed) => {
      const { floors } = generateRun(seed);
      return JSON.stringify(floors.map(floorLayoutKey));
    }));

    expect(layouts.size).toBeGreaterThanOrEqual(Math.ceil(SEEDS.length * 0.9));
  });

  it('builds three floors of six to eight rooms plus a shrine with combat as the most common type', () => {
    const seenTypes = new Set<Room['type']>();

    for (const seed of SEEDS) {
      const { floors } = generateRun(seed);
      expect(floors, seed).toHaveLength(3);

      for (const [index, floor] of floors.entries()) {
        const context = `${seed}, floor ${index + 1}`;
        expect(floor.rooms.length, context).toBeGreaterThanOrEqual(7);
        expect(floor.rooms.length, context).toBeLessThanOrEqual(9);
        expect(floor.startRoomId, context).not.toBe(floor.endRoomId);
        const ids = floor.rooms.map((room) => room.id);
        expect(ids, context).toContain(floor.startRoomId);
        expect(ids, context).toContain(floor.endRoomId);

        const counts = { combat: 0, hazard: 0, shrine: 0, quiet: 0 };
        for (const room of floor.rooms) {
          expect(ROOM_TYPES, `${context}, room ${room.id}`).toContain(room.type);
          counts[room.type] += 1;
          seenTypes.add(room.type);
        }

        expect(counts.shrine, context).toBe(1);
        expect(counts.combat, context).toBeGreaterThan(Math.max(counts.hazard, counts.shrine, counts.quiet));
      }
    }

    expect(seenTypes).toEqual(new Set(ROOM_TYPES));
  });

  it('generates enemy spawns, shrine offers, and quiet-room dewdrops', () => {
    const seenEnemies = ENEMY_POOLS.map(() => new Set<EnemyKind>());
    let sawMixedGroupOnFloorThree = false;

    for (const seed of SEEDS) {
      const { floors } = generateRun(seed);
      for (const [index, floor] of floors.entries()) {
        for (const room of floor.rooms) {
          const context = `${seed}, floor ${index + 1}, room ${room.id}`;
          if (room.type === 'combat') {
            expect(room.enemies.length, context).toBeGreaterThan(0);
          } else {
            expect(room.enemies, context).toHaveLength(0);
          }
          expect(room.dewdrops, context).toHaveLength(room.type === 'quiet' ? 1 : 0);
          if (room.type === 'shrine') {
            expect(room.shrineOffers.length, context).toBeGreaterThan(0);
            for (const offer of room.shrineOffers) expect(offer, context).toMatch(/\S/);
          } else {
            expect(room.shrineOffers, context).toHaveLength(0);
          }

          for (const enemy of room.enemies) {
            expect(ENEMY_POOLS[index], context).toContain(enemy.kind);
            seenEnemies[index].add(enemy.kind);
          }
          for (const { x, y } of [...room.enemies, ...room.dewdrops]) {
            expect(Number.isFinite(x) && Number.isFinite(y), context).toBe(true);
          }

          if (index === 2 && new Set(room.enemies.map((enemy) => enemy.kind)).size > 1) {
            sawMixedGroupOnFloorThree = true;
          }
        }
      }
    }

    expect(seenEnemies[0]).toEqual(new Set(ENEMY_POOLS[0]));
    expect(seenEnemies[1]).toContain('lurewing');
    expect(seenEnemies[2]).toContain('dewleech');
    expect(sawMixedGroupOnFloorThree).toBe(true);
  });

  it('offers two or three choices at the start and up to three exits as rooms branch or merge', () => {
    for (const seed of SEEDS) {
      for (const [index, floor] of generateRun(seed).floors.entries()) {
        const floorIds = new Set(floor.rooms.map((room) => room.id));
        for (const room of floor.rooms) {
          if (room.id === floor.endRoomId) continue;

          const context = `${seed}, floor ${index + 1}, room ${room.id}`;
          const choices = new Set(room.exits.filter((id) => floorIds.has(id)));
          const minimum = room.id === floor.startRoomId ? 2 : 1;
          expect(choices.size, context).toBeGreaterThanOrEqual(minimum);
          expect(choices.size, context).toBeLessThanOrEqual(3);
        }
      }
    }
  });

  it('links existing rooms with reciprocal entries and exits', () => {
    for (const seed of SEEDS) {
      const rooms = generateRun(seed).floors.flatMap((floor) => floor.rooms);
      const byId = new Map(rooms.map((room) => [room.id, room]));
      expect(byId.size, seed).toBe(rooms.length);

      for (const room of rooms) {
        const context = `${seed}, room ${room.id}`;
        expect(room.id, context).toMatch(/\S/);
        expect(new Set(room.exits).size, context).toBe(room.exits.length);
        expect(new Set(room.entries).size, context).toBe(room.entries.length);
        expect(room.exits, context).not.toContain(room.id);

        for (const target of room.exits) {
          const edge = `${seed}, exit ${room.id} -> ${target}`;
          expect(byId.has(target), edge).toBe(true);
          expect(byId.get(target)?.entries, edge).toContain(room.id);
        }
        for (const source of room.entries) {
          const edge = `${seed}, entry ${source} -> ${room.id}`;
          expect(byId.has(source), edge).toBe(true);
          expect(byId.get(source)?.exits, edge).toContain(room.id);
        }
      }
    }
  });

  it('reaches every room by following exits from its floor start', () => {
    for (const seed of SEEDS) {
      for (const [index, floor] of generateRun(seed).floors.entries()) {
        const byId = new Map(floor.rooms.map((room) => [room.id, room]));
        const visited = new Set<string>();
        const pending = [floor.startRoomId];
        while (pending.length > 0) {
          const room = byId.get(pending.pop()!);
          if (!room || visited.has(room.id)) continue;

          visited.add(room.id);
          pending.push(...room.exits);
        }

        expect(visited, `${seed}, floor ${index + 1}`).toEqual(new Set(byId.keys()));
      }
    }
  });

  it('connects each floor end to the next floor start in order', () => {
    for (const seed of SEEDS) {
      const { floors } = generateRun(seed);
      for (const [index, floor] of floors.entries()) {
        const floorIds = new Set(floor.rooms.map((room) => room.id));
        const nextFloor = floors[index + 1];

        for (const room of floor.rooms) {
          const context = `${seed}, floor ${index + 1}, room ${room.id}`;
          if (room.id === floor.endRoomId) {
            expect(room.exits, context).toEqual(nextFloor ? [nextFloor.startRoomId] : []);
          } else {
            expect(room.exits.every((id) => floorIds.has(id)), context).toBe(true);
          }
        }
      }
    }
  });
});
