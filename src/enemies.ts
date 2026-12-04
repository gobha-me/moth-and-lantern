import { applyOilEvent, changeOil } from './combat';
import type { SporeCloud } from './flare';
import { lightRadiusForOil } from './lighting';
import type { Player } from './player';
import type { EnemyKind as RunEnemyKind } from './run';

export type EnemyKind = Extract<RunEnemyKind, 'stinger' | 'sporeling'>;

export interface EnemyTelegraph {
  kind: 'lunge' | 'swell';
  remaining: number;
}

export interface Enemy {
  kind: EnemyKind;
  x: number;
  y: number;
  health: number;
  staggerRemaining: number;
  telegraph: EnemyTelegraph | null;
}

export interface PollenMote {
  x: number;
  y: number;
}

export interface EnemyState {
  enemies: Enemy[];
  pollen: PollenMote[];
  sporeClouds: SporeCloud[];
}

// Placeholder tuning. Distances are native pixels and durations are seconds.
export const STINGER_TUNING = {
  speed: 48,
  health: 20,
  meleeRadius: 14,
  windupSeconds: 0.3,
  pollenCount: 1,
} as const;

export const SPORELING_TUNING = {
  speed: 18,
  health: 10,
  windupSeconds: 0.55,
  burstRadius: 18,
  cloudRadius: 24,
  cloudLifetimeSeconds: 3,
  cloudDrainPerSecond: 4,
  pollenCount: 1,
} as const;

const ENEMY_TUNING = { stinger: STINGER_TUNING, sporeling: SPORELING_TUNING };

export function createEnemy(kind: EnemyKind, x: number, y: number): Enemy {
  return { kind, x, y, health: ENEMY_TUNING[kind].health, staggerRemaining: 0, telegraph: null };
}

function stepLivingEnemy(player: Player, enemy: Enemy, dt: number): void {
  const staggerTime = Math.min(enemy.staggerRemaining, dt);
  enemy.staggerRemaining -= staggerTime;
  const activeTime = dt - staggerTime;
  if (activeTime <= 0) return;

  const dx = player.x - enemy.x;
  const dy = player.y - enemy.y;
  const distance = Math.hypot(dx, dy);
  if (enemy.telegraph?.kind === 'lunge') {
    enemy.telegraph.remaining = Math.max(0, enemy.telegraph.remaining - activeTime);
    if (enemy.telegraph.remaining === 0) {
      enemy.telegraph = null;
      if (distance <= STINGER_TUNING.meleeRadius) applyOilEvent(player, 'enemy-contact');
    }
    return;
  }

  const isStinger = enemy.kind === 'stinger';
  if (distance > 0 && (!isStinger || distance > STINGER_TUNING.meleeRadius)) {
    const travel = Math.min(distance, ENEMY_TUNING[enemy.kind].speed * activeTime);
    enemy.x += (dx / distance) * travel;
    enemy.y += (dy / distance) * travel;
  }

  if (isStinger && Math.hypot(player.x - enemy.x, player.y - enemy.y) <= STINGER_TUNING.meleeRadius) {
    enemy.telegraph = { kind: 'lunge', remaining: STINGER_TUNING.windupSeconds };
  }
}

function stepSporelingDeath(player: Player, enemy: Enemy, clouds: SporeCloud[], dt: number): boolean {
  if (enemy.telegraph?.kind !== 'swell') {
    enemy.telegraph = { kind: 'swell', remaining: SPORELING_TUNING.windupSeconds };
    return false;
  }

  enemy.telegraph.remaining = Math.max(0, enemy.telegraph.remaining - dt);
  if (enemy.telegraph.remaining > 0) return false;

  if (Math.hypot(player.x - enemy.x, player.y - enemy.y) <= SPORELING_TUNING.burstRadius) {
    applyOilEvent(player, 'sporeling-burst');
  }
  clouds.push({
    kind: 'sporeling',
    x: enemy.x,
    y: enemy.y,
    lifetimeRemaining: SPORELING_TUNING.cloudLifetimeSeconds,
    drain: SPORELING_TUNING.cloudDrainPerSecond,
  });
  return true;
}

export function stepEnemies(player: Player, state: EnemyState, dt: number): void {
  for (let index = state.enemies.length - 1; index >= 0; index -= 1) {
    const enemy = state.enemies[index];
    if (enemy.health > 0) {
      stepLivingEnemy(player, enemy, dt);
      continue;
    }
    if (enemy.kind === 'sporeling' && !stepSporelingDeath(player, enemy, state.sporeClouds, dt)) {
      continue;
    }

    enemy.telegraph = null;
    const { pollenCount } = ENEMY_TUNING[enemy.kind];
    for (let count = 0; count < pollenCount; count += 1) {
      state.pollen.push({ x: enemy.x, y: enemy.y });
    }
    state.enemies.splice(index, 1);
  }
}

export function stepSporeClouds(player: Player, clouds: SporeCloud[], dt: number): void {
  for (let index = clouds.length - 1; index >= 0; index -= 1) {
    const cloud = clouds[index];
    if (cloud.kind !== 'sporeling') continue;

    const activeTime = Math.max(0, Math.min(cloud.lifetimeRemaining, dt));
    if (activeTime > 0 && Math.hypot(player.x - cloud.x, player.y - cloud.y) <= SPORELING_TUNING.cloudRadius) {
      // Ongoing exposure drains oil throughout the time spent inside the cloud.
      changeOil(player, -cloud.drain * activeTime);
    }
    cloud.lifetimeRemaining = Math.max(0, cloud.lifetimeRemaining - activeTime);
    if (cloud.lifetimeRemaining === 0) clouds.splice(index, 1);
  }
}

export function collectPollen(player: Player, pollen: PollenMote[]): void {
  if (player.runEnded) return;

  const radius = lightRadiusForOil(player.oil);
  for (let index = pollen.length - 1; index >= 0; index -= 1) {
    const mote = pollen[index];
    if (Math.hypot(player.x - mote.x, player.y - mote.y) <= radius) {
      applyOilEvent(player, 'pollen');
      pollen.splice(index, 1);
    }
  }
}
