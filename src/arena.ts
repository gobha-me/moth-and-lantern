import { applyOilEvent, swing } from './combat';
import { collectPollen, createEnemy, stepEnemies, stepSporeClouds, type EnemyState } from './enemies';
import { flare } from './flare';
import { stepRoomRelicEffects, type Point } from './relics';
import type { Player } from './player';
import type { Room, Run } from './run';

// Placeholder layout in native pixels; spawn coordinates use the full playfield.
const PLACEHOLDER_SPAWN_SCALE = { x: 320, y: 180 };
const PLACEHOLDER_EXIT_LAYOUT = { x: 270, centerY: 90, spacing: 45, radius: 16 };

export const PLACEHOLDER_ROOM_ENTRY = { x: 40, y: 90 };
const ENTRY_SPAWN_CLEARANCE = 56;
const DOOR_SPAWN_CLEARANCE = 24;

// Placeholder deterministic nudge: preserve y and move an unsafe spawn
// horizontally toward the interior, to the edge of the exclusion strip.
function placeholderNudgeSpawn(x: number, y: number, exits: readonly ArenaExit[]): Point {
  if (Math.hypot(x - PLACEHOLDER_ROOM_ENTRY.x, y - PLACEHOLDER_ROOM_ENTRY.y) < ENTRY_SPAWN_CLEARANCE) {
    x = PLACEHOLDER_ROOM_ENTRY.x + ENTRY_SPAWN_CLEARANCE;
  }
  for (const exit of exits) {
    if (Math.hypot(x - exit.x, y - exit.y) < DOOR_SPAWN_CLEARANCE) x = exit.x - DOOR_SPAWN_CLEARANCE;
  }
  return { x, y };
}

export const PLACEHOLDER_DEWDROP_PICKUP_RADIUS = 6;

export interface ArenaExit {
  destinationRoomId: string | null;
  x: number;
  y: number;
  radius: number;
}

export interface Arena extends EnemyState {
  roomId: string;
  exits: ArenaExit[];
  dewdrops: Point[];
}

export function createArena(room: Room): Arena {
  const destinations = room.exits.length > 0 ? room.exits : room.type === 'shrine' ? [null] : [];
  const exits = destinations.map((destinationRoomId, index) => ({
    destinationRoomId,
    x: PLACEHOLDER_EXIT_LAYOUT.x,
    y: PLACEHOLDER_EXIT_LAYOUT.centerY + (index - (destinations.length - 1) / 2) * PLACEHOLDER_EXIT_LAYOUT.spacing,
    radius: PLACEHOLDER_EXIT_LAYOUT.radius,
  }));
  return {
    roomId: room.id,
    enemies: room.enemies.map(({ kind, x, y }) => {
      const spawn = placeholderNudgeSpawn(x * PLACEHOLDER_SPAWN_SCALE.x, y * PLACEHOLDER_SPAWN_SCALE.y, exits);
      return createEnemy(kind, spawn.x, spawn.y);
    }),
    pollen: [],
    dewdrops: room.dewdrops.map(({ x, y }) => ({ x: x * PLACEHOLDER_SPAWN_SCALE.x, y: y * PLACEHOLDER_SPAWN_SCALE.y })),
    sporeClouds: [],
    exits,
  };
}

export function stepArena(player: Player, arena: Arena, dt: number): void {
  if (player.runEnded) return;
  // Existing clouds age first; newly spawned death clouds begin draining next tick.
  stepSporeClouds(player, arena.sporeClouds, dt);
  stepRoomRelicEffects(player, arena.enemies, dt);
  stepEnemies(player, arena, dt);
  // Reuses the oil event and light radius rules in the existing pickup helper.
  collectPollen(player, arena.pollen);
  for (let i = arena.dewdrops.length - 1; i >= 0; i--) {
    const drop = arena.dewdrops[i];
    if (!player.runEnded && Math.hypot(player.x - drop.x, player.y - drop.y) <= PLACEHOLDER_DEWDROP_PICKUP_RADIUS) {
      applyOilEvent(player, 'dewdrop');
      arena.dewdrops.splice(i, 1);
    }
  }
}

export function swingArena(player: Player, arena: Arena): void {
  if (!player.runEnded) swing(player, arena.enemies);
}

export function flareArena(player: Player, arena: Arena): void {
  flare(player, arena.enemies, arena.sporeClouds);
}

export function findArenaExit(player: Player, arena: Arena): ArenaExit | null {
  return arena.exits.find((exit) => Math.hypot(player.x - exit.x, player.y - exit.y) <= exit.radius) ?? null;
}

export type ExitDestination =
  | { kind: 'room'; floorIndex: number; room: Room }
  | { kind: 'warden' };

export function resolveRoomExit(run: Run, floorIndex: number, roomId: string,
  destinationRoomId: string | null): ExitDestination | null {
  const floor = run.floors[floorIndex];
  const room = floor?.rooms.find((candidate) => candidate.id === roomId);
  if (!room) return null;

  const leavingFloor = room.type === 'shrine' && room.id === floor.endRoomId;
  if (destinationRoomId === null) {
    return leavingFloor && room.exits.length === 0 && floorIndex === run.floors.length - 1
      ? { kind: 'warden' } : null;
  }
  if (!room.exits.includes(destinationRoomId)) return null;

  const nextFloorIndex = floorIndex + Number(leavingFloor);
  const destinationFloor = run.floors[nextFloorIndex];
  if (!destinationFloor || (leavingFloor && destinationRoomId !== destinationFloor.startRoomId)) return null;
  const destination = destinationFloor.rooms.find((candidate) => candidate.id === destinationRoomId);
  return destination?.entries.includes(roomId)
    ? { kind: 'room', floorIndex: nextFloorIndex, room: destination } : null;
}
