import { mulberry32 } from './random';

export type RoomType = 'combat' | 'hazard' | 'shrine' | 'quiet';
export type EnemyKind = 'stinger' | 'sporeling' | 'lurewing' | 'dewleech';

/** Room-local coordinates normalized from 0 to 1 on each axis. */
export interface RoomPosition {
  x: number;
  y: number;
}

export interface EnemySpawn extends RoomPosition {
  kind: EnemyKind;
}

export interface Room {
  id: string;
  type: RoomType;
  exits: string[];
  entries: string[];
  enemies: EnemySpawn[];
  shrineOffers: string[];
  dewdrops: RoomPosition[];
}

export interface Floor {
  startRoomId: string;
  endRoomId: string;
  rooms: Room[];
}

export interface Run {
  seed: string;
  floors: Floor[];
}

const ENEMY_KINDS: readonly EnemyKind[] = ['stinger', 'sporeling', 'lurewing', 'dewleech'];
const SHRINE_OFFER_IDS = [
  'relic-placeholder-1',
  'relic-placeholder-2',
  'relic-placeholder-3',
  'relic-placeholder-4',
];

function hashSeed(seed: string): number {
  // FNV-1a over the string's UTF-16 code units.
  let hash = 0x811c9dc5;
  for (let index = 0; index < seed.length; index += 1) {
    hash = Math.imul(hash ^ seed.charCodeAt(index), 0x01000193);
  }
  return hash >>> 0;
}

function randomIndex(random: () => number, length: number): number {
  return Math.floor(random() * length);
}

function randomPosition(random: () => number): RoomPosition {
  return { x: 0.125 + random() * 0.75, y: 0.125 + random() * 0.75 };
}

function connectRooms(from: Room, to: Room): void {
  from.exits.push(to.id);
  to.entries.push(from.id);
}

function generateFloor(floorIndex: number, random: () => number): Floor {
  const roomCount = 5 + randomIndex(random, 3);
  const firstChoiceCount = 2 + randomIndex(random, 2);
  const roomTypes: RoomType[] = ['combat', 'hazard', 'shrine', 'quiet'];
  while (roomTypes.length < roomCount) roomTypes.push('combat');

  // Keep the entrance combat and shuffle the remaining room types.
  for (let index = roomTypes.length - 1; index > 1; index -= 1) {
    const swapIndex = 1 + randomIndex(random, index);
    [roomTypes[index], roomTypes[swapIndex]] = [roomTypes[swapIndex], roomTypes[index]];
  }

  const rooms = roomTypes.map((type, index): Room => {
    const room: Room = {
      id: `floor-${floorIndex + 1}-room-${index + 1}`,
      type,
      exits: [],
      entries: [],
      enemies: [],
      shrineOffers: [],
      dewdrops: [],
    };

    if (type === 'combat') {
      const enemyCount = 1 + floorIndex + randomIndex(random, 3);
      room.enemies = Array.from({ length: enemyCount }, () => ({
        kind: ENEMY_KINDS[randomIndex(random, 2 + floorIndex)],
        ...randomPosition(random),
      }));
    } else if (type === 'shrine') {
      const first = randomIndex(random, SHRINE_OFFER_IDS.length);
      const offset = 1 + randomIndex(random, SHRINE_OFFER_IDS.length - 1);
      const second = (first + offset) % SHRINE_OFFER_IDS.length;
      room.shrineOffers.push(SHRINE_OFFER_IDS[first], SHRINE_OFFER_IDS[second]);
    } else if (type === 'quiet') {
      room.dewdrops.push(randomPosition(random));
    }

    return room;
  });

  const start = rooms[0];
  const end = rooms[rooms.length - 1];
  const firstChoices = rooms.slice(1, 1 + firstChoiceCount);
  const laterChoices = rooms.slice(1 + firstChoiceCount, -1);
  // Paths advance through each set of choices before converging at the end.
  const layers = [[start], firstChoices, laterChoices, [end]].filter((layer) => layer.length > 0);
  for (let index = 1; index < layers.length; index += 1) {
    for (const from of layers[index - 1]) {
      for (const to of layers[index]) connectRooms(from, to);
    }
  }

  return { startRoomId: start.id, endRoomId: end.id, rooms };
}

export function generateRun(seed: string): Run {
  const random = mulberry32(hashSeed(seed));
  const floors = Array.from({ length: 3 }, (_, index) => generateFloor(index, random));

  // The last floor end has no exit and hands off to the Warden encounter.
  for (let index = 1; index < floors.length; index += 1) {
    const previousRooms = floors[index - 1].rooms;
    connectRooms(previousRooms[previousRooms.length - 1], floors[index].rooms[0]);
  }

  return { seed, floors };
}
