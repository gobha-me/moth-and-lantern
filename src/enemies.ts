import { applyContinuousDrain, applyOilEvent } from './combat';
import type { SporeCloud } from './flare';
import { effectiveLightRadius } from './lighting';
import { allowsChase, allowsPollenAttraction, extraPollenDrops, mothDecoyTarget, NIGHTCLOAK_PICKUP_MULTIPLIER, type Point } from './relics';
import { ageGraceTimer, type Player } from './player';
import type { EnemyKind } from './run';

export type { EnemyKind } from './run';

export interface EnemyTelegraph {
  kind: 'lunge' | 'swell' | 'wake' | 'reach';
  remaining: number;
}

export interface Enemy {
  kind: EnemyKind;
  x: number;
  y: number;
  health: number;
  staggerRemaining: number;
  telegraph: EnemyTelegraph | null;
  lurewingPhase?: 'dormant' | 'waking' | 'diving';
  latched?: boolean;
  recoveryRemaining?: number;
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

export type DewleechGlow = { x: number; y: number; radius: number };

// Placeholder tuning. Distances are native pixels and durations are seconds.
export const STINGER_TUNING = {
  speed: 48,
  health: 20,
  // #82: lunge remains a centre-distance check pending Arete’s contact-radius ruling.
  meleeRadius: 14,
  windupSeconds: 0.3,
  recoverySeconds: 0.6,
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

export const LUREWING_TUNING = {
  diveSpeed: 120,
  windupSeconds: 0.4,
} as const;

export const DEWLEECH_TUNING = {
  speed: 24,
  latchRadius: 10,
  windupSeconds: 0.35,
  glowRadius: 52,
} as const;

const ENEMY_TUNING = {
  stinger: STINGER_TUNING,
  sporeling: SPORELING_TUNING,
  lurewing: { health: 15, pollenCount: 1 },
  dewleech: { health: 10, pollenCount: 1 },
};

const DEWLEECH_DRAIN_PER_SECOND = 3;

export function createEnemy(kind: EnemyKind, x: number, y: number): Enemy {
  const enemy: Enemy = { kind, x, y, health: ENEMY_TUNING[kind].health, staggerRemaining: 0, telegraph: null };
  if (kind === 'stinger') enemy.recoveryRemaining = 0;
  if (kind === 'lurewing') enemy.lurewingPhase = 'dormant';
  if (kind === 'dewleech') enemy.latched = false;
  return enemy;
}

export function getDewleechGlow(player: Player, state: EnemyState): DewleechGlow | null {
  if (state.enemies.some((enemy) => enemy.kind === 'dewleech' && enemy.health > 0 && enemy.latched)) {
    return { x: player.x, y: player.y, radius: DEWLEECH_TUNING.glowRadius };
  }
  return null;
}

function moveTowardPlayer(player: Point, enemy: Enemy, maxTravel: number): void {
  const dx = player.x - enemy.x;
  const dy = player.y - enemy.y;
  const distance = Math.hypot(dx, dy);
  if (distance === 0) return;

  const travel = Math.min(distance, maxTravel);
  enemy.x += (dx / distance) * travel;
  enemy.y += (dy / distance) * travel;
}

function stepLurewing(player: Player, enemy: Enemy, dt: number): void {
  if (enemy.telegraph?.kind === 'wake') {
    const diveTime = dt - enemy.telegraph.remaining;
    if (diveTime < 0) {
      enemy.telegraph.remaining = -diveTime;
      return;
    }
    enemy.telegraph = null;
    enemy.lurewingPhase = 'diving';
    dt = diveTime;
  }

  if (enemy.lurewingPhase === 'diving') {
    moveTowardPlayer(player, enemy, LUREWING_TUNING.diveSpeed * dt);
  } else if (Math.hypot(player.x - enemy.x, player.y - enemy.y) <= effectiveLightRadius(player.oil, player.relics ?? [])) {
    enemy.lurewingPhase = 'waking';
    enemy.telegraph = { kind: 'wake', remaining: LUREWING_TUNING.windupSeconds };
  }
}

function stepDewleech(player: Player, enemy: Enemy, dt: number): void {
  if (!enemy.latched) {
    const { speed, latchRadius, windupSeconds } = DEWLEECH_TUNING;
    const distance = Math.hypot(player.x - enemy.x, player.y - enemy.y);
    if (enemy.telegraph?.kind !== 'reach') {
      if (distance > latchRadius) moveTowardPlayer(player, enemy, speed * dt);
      if (Math.hypot(player.x - enemy.x, player.y - enemy.y) <= latchRadius) {
        enemy.telegraph = { kind: 'reach', remaining: windupSeconds };
      }
      return;
    }

    const latchTime = dt - enemy.telegraph.remaining;
    if (latchTime < 0) {
      enemy.telegraph.remaining = -latchTime;
      return;
    }
    enemy.telegraph = null;
    if (distance > latchRadius || player.dashRemaining > 0) return;

    enemy.latched = true;
    dt = latchTime;
  }

  enemy.x = player.x;
  enemy.y = player.y;
  if (dt > 0) applyContinuousDrain(player, DEWLEECH_DRAIN_PER_SECOND * dt);
}

function stepLivingEnemy(player: Player, enemy: Enemy, dt: number): void {
  if (enemy.kind === 'stinger') enemy.recoveryRemaining = ageGraceTimer(enemy.recoveryRemaining ?? 0, dt);
  const wasStaggered = enemy.staggerRemaining > 0;
  const staggerTime = Math.min(enemy.staggerRemaining, dt);
  enemy.staggerRemaining -= staggerTime;
  if (enemy.kind === 'dewleech' && enemy.latched && (player.dashRemaining > 0 || wasStaggered)) {
    enemy.latched = false;
    return;
  }

  const activeTime = dt - staggerTime;
  if (activeTime <= 0) return;

  if (enemy.kind === 'lurewing') {
    stepLurewing(player, enemy, activeTime);
    return;
  }
  if (enemy.kind === 'dewleech') {
    stepDewleech(player, enemy, activeTime);
    return;
  }

  const distance = Math.hypot(player.x - enemy.x, player.y - enemy.y);
  // Placeholder Nightcloak pursuit: no new movement or windup while hidden;
  // an existing lunge still resolves normally (including its range check).
  if (enemy.telegraph?.kind === 'lunge') {
    enemy.telegraph.remaining = Math.max(0, enemy.telegraph.remaining - activeTime);
    if (enemy.telegraph.remaining === 0) {
      enemy.telegraph = null;
      enemy.recoveryRemaining = STINGER_TUNING.recoverySeconds;
      if (distance <= STINGER_TUNING.meleeRadius) applyOilEvent(player, 'enemy-contact');
    }
    return;
  }

  const target = mothDecoyTarget(player, enemy.kind, enemy);
  if (target) {
    moveTowardPlayer(target, enemy, ENEMY_TUNING[enemy.kind].speed * activeTime);
    return;
  }

  if (!allowsChase(player.relics ?? [], enemy.kind, distance, effectiveLightRadius(player.oil, player.relics ?? []))) return;

  const isStinger = enemy.kind === 'stinger';
  if (!isStinger || distance > STINGER_TUNING.meleeRadius) {
    moveTowardPlayer(player, enemy, ENEMY_TUNING[enemy.kind].speed * activeTime);
  }

  if (isStinger && !enemy.recoveryRemaining && Math.hypot(player.x - enemy.x, player.y - enemy.y) <= STINGER_TUNING.meleeRadius) {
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
    for (let count = 0; count < pollenCount + extraPollenDrops(player.relics ?? []); count += 1) {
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
      applyContinuousDrain(player, cloud.drain * activeTime);
    }
    cloud.lifetimeRemaining = Math.max(0, cloud.lifetimeRemaining - activeTime);
    if (cloud.lifetimeRemaining === 0) clouds.splice(index, 1);
  }
}

export function collectPollen(player: Player, pollen: PollenMote[]): void {
  if (player.runEnded) return;

  const radius = effectiveLightRadius(player.oil, player.relics ?? []);
  for (let index = pollen.length - 1; index >= 0; index -= 1) {
    const mote = pollen[index];
    const distance = Math.hypot(player.x - mote.x, player.y - mote.y);
    // Ordinary pickup uses the full effective radius; the Nightcloak gate
    // uses half that same radius without changing enemy pursuit or wake.
    if (distance <= radius && allowsPollenAttraction(player.relics ?? [], distance, radius * NIGHTCLOAK_PICKUP_MULTIPLIER)) {
      applyOilEvent(player, 'pollen');
      pollen.splice(index, 1);
    }
  }
}
