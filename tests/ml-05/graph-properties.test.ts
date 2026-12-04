/**
 * Floor properties from Arete's DESIGN §3 decisions.
 *
 * A route is a directed path of distinct rooms from startRoomId to endRoomId,
 * following only exits to rooms on the same floor. Each route visits 4–5 rooms
 * including the start before reaching the shrine. Each floor has 6–8 rooms
 * before counting the shrine.
 *
 * The final merge is the first room in the longest suffix shared by all routes.
 * A qualifying choice point has 2–3 distinct exits used by complete routes
 * before that merge. Each floor has at least two distinct qualifying rooms.
 *
 * The only shrine is the terminal room, so all complete routes visit it. Its
 * only exit leads to the next floor's start, or it has no exits on floor 3 to
 * represent the Warden handoff. No other room can exit the floor.
 *
 * Hazards must occur in the sample. Each hazard is on some routes and can be
 * bypassed. For every route through a hazard, a bypass shares the same prefix
 * through a fork and the same suffix from a rejoin. The two segments between
 * fork and rejoin share no rooms, and the hazard segment visits exactly one
 * fewer room than the bypass segment.
 *
 * A branch is trapping if a room reached from the start cannot reach the end
 * along in-floor exits.
 */

import { describe, expect, it } from 'vitest';
import { generateRun } from '../../src/run';

type Floor = ReturnType<typeof generateRun>['floors'][number];
type Room = Floor['rooms'][number];
type RoomLinks = ReadonlyMap<string, readonly string[]>;

// Use the same deterministic sample as the original ML-05 suite.
const SEEDS = Array.from({ length: 200 }, (_, index) => {
  const prefix = (Math.imul(index + 1, 0x9e3779b1) >>> 0).toString(36);
  const suffix = (Math.imul(index + 83, 0x85ebca6b) >>> 0).toString(36);
  return `${prefix}-${suffix}`;
});

function enumerateRoutes(floor: Floor, exits: RoomLinks): string[][] {
  const routes: string[][] = [];

  function visit(path: string[], roomId: string): void {
    const route = [...path, roomId];
    if (roomId === floor.endRoomId) {
      routes.push(route);
      return;
    }

    for (const target of exits.get(roomId) ?? []) {
      if (!route.includes(target)) visit(route, target);
    }
  }

  visit([], floor.startRoomId);
  return routes;
}

function reachableRooms(startRoomId: string, links: RoomLinks): Set<string> {
  const reached = new Set<string>();

  function visit(roomId: string): void {
    if (reached.has(roomId)) return;
    reached.add(roomId);
    for (const target of links.get(roomId) ?? []) visit(target);
  }

  visit(startRoomId);
  return reached;
}

function sharedSuffixLength(routes: readonly string[][]): number {
  const [firstRoute] = routes;
  let length = 0;
  while (length < firstRoute.length) {
    const offset = -1 - length;
    if (routes.some((route) => route.at(offset) !== firstRoute.at(offset))) break;
    length += 1;
  }
  return length;
}

function skipsOneRoom(route: string[], bypass: string[], hazardId: string): boolean {
  if (bypass.length !== route.length + 1) return false;

  const divergence = route.findIndex((roomId, index) => roomId !== bypass[index]);
  const rejoin = route.length - sharedSuffixLength([route, bypass]);
  const shortcut = route.slice(divergence, rejoin);
  return shortcut.includes(hazardId) && shortcut.every((roomId) => !bypass.includes(roomId));
}

const floors = SEEDS.flatMap((seed) => {
  const run = generateRun(seed);
  return run.floors.map((floor, index) => {
    const roomIds = new Set(floor.rooms.map((room) => room.id));
    const exits = new Map(floor.rooms.map((room) => [
      room.id,
      [...new Set(room.exits.filter((id) => roomIds.has(id)))],
    ]));

    return {
      context: `seed ${JSON.stringify(seed)}, floor ${index + 1}`,
      floorIndex: index,
      floor,
      exits,
      routes: enumerateRoutes(floor, exits),
      hazards: floor.rooms.filter((room) => room.type === 'hazard'),
      nextFloor: run.floors[index + 1],
    };
  });
});

describe('generated floor graph properties', () => {
  it('contains six to eight rooms per floor excluding the shrine', () => {
    for (const { context, floor } of floors) {
      const roomCount = floor.rooms.filter((room) => room.type !== 'shrine').length;
      expect(roomCount, context).toBeGreaterThanOrEqual(6);
      expect(roomCount, context).toBeLessThanOrEqual(8);
    }
  });

  it('visits four or five rooms before the shrine on every complete route', () => {
    for (const { context, routes } of floors) {
      expect(routes.length, context).toBeGreaterThan(0);
      for (const route of routes) {
        const routeContext = `${context}, route ${route.join(' -> ')}`;
        const roomCount = route.length - 1;
        expect(roomCount, routeContext).toBeGreaterThanOrEqual(4);
        expect(roomCount, routeContext).toBeLessThanOrEqual(5);
      }
    }
  });

  it('offers at least two choice points before the final merge', () => {
    for (const { context, routes } of floors) {
      expect(routes.length, context).toBeGreaterThan(0);
      const suffixLength = sharedSuffixLength(routes);
      const routeExits = new Map<string, Set<string>>();
      for (const route of routes) {
        for (let index = 0; index < route.length - suffixLength; index += 1) {
          const roomId = route[index];
          const targets = routeExits.get(roomId) ?? new Set<string>();
          targets.add(route[index + 1]);
          routeExits.set(roomId, targets);
        }
      }
      const choicePoints = [...routeExits.values()].filter(({ size }) => size >= 2 && size <= 3);
      expect(choicePoints.length, context).toBeGreaterThanOrEqual(2);
    }
  });

  it('puts the only shrine at the floor end', () => {
    for (const { context, floor } of floors) {
      const shrines = floor.rooms.filter((room) => room.type === 'shrine');
      expect(shrines.map((room) => room.id), context).toEqual([floor.endRoomId]);
    }
  });

  it('exits only from the floor end to the next start and hands off to the Warden after floor three', () => {
    for (const { context, floor, exits, nextFloor } of floors) {
      for (const room of floor.rooms) {
        const roomContext = `${context}, room ${room.id}`;
        if (room.id === floor.endRoomId) {
          expect(room.exits, roomContext).toEqual(nextFloor ? [nextFloor.startRoomId] : []);
        } else {
          expect(room.exits.every((target) => exits.has(target)), roomContext).toBe(true);
        }
      }
    }
  });

  it('can reach the floor end from every room reachable from the start', () => {
    for (const { context, floor, exits } of floors) {
      const incoming = new Map<string, string[]>();
      for (const [source, targets] of exits) {
        for (const target of targets) {
          const sources = incoming.get(target) ?? [];
          sources.push(source);
          incoming.set(target, sources);
        }
      }

      const reachable = reachableRooms(floor.startRoomId, exits);
      const canReachEnd = reachableRooms(floor.endRoomId, incoming);
      const trapped = [...reachable].filter((roomId) => !canReachEnd.has(roomId));
      expect(trapped, context).toEqual([]);
    }
  });

  it('includes hazards and leaves a complete route around each one', () => {
    expect(floors.some(({ hazards }) => hazards.length > 0)).toBe(true);
    for (const { context, hazards, routes } of floors) {
      for (const hazard of hazards) {
        const hazardContext = `${context}, hazard ${hazard.id}`;
        expect(routes.some((route) => route.includes(hazard.id)), hazardContext).toBe(true);
        expect(routes.some((route) => !route.includes(hazard.id)), hazardContext).toBe(true);
      }
    }
  });

  it('saves exactly one room through a hazard compared with a bypass of the same segment', () => {
    for (const { context, hazards, routes } of floors) {
      for (const hazard of hazards) {
        const bypasses = routes.filter((route) => !route.includes(hazard.id));
        for (const route of routes.filter((path) => path.includes(hazard.id))) {
          const routeContext = `${context}, hazard ${hazard.id}, route ${route.join(' -> ')}`;
          expect(bypasses.some((bypass) => skipsOneRoom(route, bypass, hazard.id)), routeContext).toBe(true);
        }
      }
    }
  });

  it('gives each shrine two distinct offer IDs', () => {
    for (const { context, floor } of floors) {
      for (const room of floor.rooms.filter(({ type }) => type === 'shrine')) {
        const roomContext = `${context}, shrine ${room.id}`;
        expect(room.shrineOffers, roomContext).toHaveLength(2);
        expect(new Set(room.shrineOffers).size, roomContext).toBe(2);
      }
    }
  });

  const seededContent = [
    ['shrine offer pairs', 'shrine', (room: Room) => room.shrineOffers],
    ['enemy spawn positions', 'combat', (room: Room) => room.enemies.map(({ x, y }) => JSON.stringify([x, y]))],
    ['dewdrop positions', 'quiet', (room: Room) => room.dewdrops.map(({ x, y }) => JSON.stringify([x, y]))],
  ] as const;

  it.each(seededContent)('varies %s across seeds', (_, roomType, valuesInRoom) => {
    const samplesByFloor = new Map<number, Set<string>>();
    for (const { floorIndex, floor } of floors) {
      const values = floor.rooms.filter((room) => room.type === roomType).flatMap(valuesInRoom);
      if (values.length === 0) continue;

      // Ignore array order and repeated coordinates when comparing different seeds.
      const key = JSON.stringify([...new Set(values)].sort());
      const samples = samplesByFloor.get(floorIndex) ?? new Set<string>();
      samples.add(key);
      samplesByFloor.set(floorIndex, samples);
    }

    expect([...samplesByFloor.values()].some((samples) => samples.size > 1)).toBe(true);
  });

  it('keeps enemy spawns and dewdrops within normalized room coordinates', () => {
    for (const { context, floor } of floors) {
      for (const room of floor.rooms) {
        for (const { x, y } of [...room.enemies, ...room.dewdrops]) {
          const roomContext = `${context}, room ${room.id}, position (${x}, ${y})`;
          expect(x, roomContext).toBeGreaterThanOrEqual(0);
          expect(x, roomContext).toBeLessThanOrEqual(1);
          expect(y, roomContext).toBeGreaterThanOrEqual(0);
          expect(y, roomContext).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});
