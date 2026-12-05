import { mulberry32 } from './random';
import { RELICS } from './relics';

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
  /** Remaining ranks of the shrine's seeded offer shuffle, after the preview pair. */
  shrineOfferReserve?: string[];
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
// All ten catalogue relics are implemented. Skipped offers may recur.
const SHRINE_OFFER_IDS = RELICS.map(relic => relic.id);
const EXTRA_ROOM_PATHS = [
  null,
  ['start', 'fork'],
  ['fork', 'approach'],
  ['bypass', 'end'],
] as const;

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

function generateFloor(floorIndex: number, random: () => number, seed: string): Floor {
  const extraRoomPath = EXTRA_ROOM_PATHS[randomIndex(random, EXTRA_ROOM_PATHS.length)];
  const roomTypes: RoomType[] = ['combat', 'combat', 'hazard', 'combat', 'combat', 'combat', 'combat'];
  const quietCandidates = [1, 3, 4, 5, 6];
  if (extraRoomPath) {
    quietCandidates.push(roomTypes.length);
    roomTypes.push('combat');
  }
  roomTypes[quietCandidates[randomIndex(random, quietCandidates.length)]] = 'quiet';
  roomTypes.push('shrine');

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
      // Keep the original two seeded ranks and world RNG consumption. Shuffle
      // the remaining ranks locally so filtering never changes the room layout
      // or the order of candidates at any other shrine.
      const reserve = SHRINE_OFFER_IDS.filter(id => !room.shrineOffers.includes(id));
      const shrineRandom = mulberry32(hashSeed(`${seed}:${room.id}:offers`));
      for (let i = reserve.length - 1; i > 0; i--) {
        const j = randomIndex(shrineRandom, i + 1);
        [reserve[i], reserve[j]] = [reserve[j], reserve[i]];
      }
      room.shrineOfferReserve = reserve;
    } else if (type === 'quiet') {
      room.dewdrops.push(randomPosition(random));
    }

    return room;
  });

  const [start, fork, hazard, bypass, approach, firstEntrance, secondEntrance] = rooms;
  const end = rooms[rooms.length - 1];
  for (const entrance of [firstEntrance, secondEntrance]) {
    connectRooms(start, entrance);
    connectRooms(entrance, fork);
  }

  // The fork can reach the shrine through one hazard or two safe rooms.
  connectRooms(fork, hazard);
  connectRooms(fork, bypass);
  connectRooms(hazard, end);
  connectRooms(bypass, approach);
  connectRooms(approach, end);

  // An extra room runs parallel to an entrance or one room on the safe bypass.
  if (extraRoomPath) {
    const [from, to] = extraRoomPath;
    const junctions = { start, fork, bypass, approach, end };
    const extraRoom = rooms[rooms.length - 2];
    connectRooms(junctions[from], extraRoom);
    connectRooms(extraRoom, junctions[to]);
  }

  return { startRoomId: start.id, endRoomId: end.id, rooms };
}

export function generateRun(seed: string): Run {
  const random = mulberry32(hashSeed(seed));
  const floors = Array.from({ length: 3 }, (_, index) => generateFloor(index, random, seed));

  // The last floor end has no exit and hands off to the Warden encounter.
  for (let index = 1; index < floors.length; index += 1) {
    const previousRooms = floors[index - 1].rooms;
    connectRooms(previousRooms[previousRooms.length - 1], floors[index].rooms[0]);
  }

  return { seed, floors };
}
