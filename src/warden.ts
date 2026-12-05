import { applyContinuousDrain, applyOilEvent, swing } from './combat';
import type { SporeCloud } from './flare';
import { effectiveLightRadius } from './lighting';
import { stepRoomRelicEffects } from './relics';
import type { Player } from './player';

export interface Warden {
  x: number;
  y: number;
  health: number;
  sporeClouds: SporeCloud[];
}

// Placeholder tuning. Distances are native pixels and durations are seconds.
export const WARDEN_TUNING = {
  health: 60,
  brightRadius: 46,
  firstVolleySeconds: 1.25,
  volleyIntervalSeconds: 2.5,
  cloudLifetimeSeconds: 3,
  cloudDrainPerSecond: 5,
} as const;

export const WARDEN_CLOUD_RADIUS = 12;
const PLACEHOLDER_WINDUP_SECONDS = 0.5;
const PLACEHOLDER_IMPACT_RADIUS = 8;
const PLACEHOLDER_VOLLEY_OFFSETS = [0, -26, 26] as const;

interface Position {
  x: number;
  y: number;
}

interface Volley {
  secondsUntilEvent: number;
  targets: Position[];
}

const volleys = new WeakMap<Warden, Volley>();

export function createWarden(x: number, y: number): Warden {
  return { x, y, health: WARDEN_TUNING.health, sporeClouds: [] };
}

export function getWardenPetals(player: Player): 'closed' | 'open' {
  // Placeholder at equality: the petals close.
  return effectiveLightRadius(player.oil, player.relics ?? []) >= WARDEN_TUNING.brightRadius ? 'closed' : 'open';
}

export function getWardenOutcome(player: Player, warden: Warden): 'fighting' | 'won' | 'lost' {
  if (player.oil <= 0) return 'lost';
  return warden.health <= 0 ? 'won' : 'fighting';
}

export function swingAtWarden(player: Player, warden: Warden): void {
  if (getWardenOutcome(player, warden) === 'fighting' && getWardenPetals(player) === 'open') {
    swing(player, [warden], 0);
  }
}

export function getWardenVolleyTargets(warden: Warden): readonly Position[] {
  return volleys.get(warden)?.targets ?? [];
}

function aimVolley(player: Player, warden: Warden): Position[] {
  const angle = Math.atan2(player.y - warden.y, player.x - warden.x);
  return PLACEHOLDER_VOLLEY_OFFSETS.map((offset) => ({
    x: player.x - Math.sin(angle) * offset,
    y: player.y + Math.cos(angle) * offset,
  }));
}

function launchVolley(player: Player, warden: Warden, targets: readonly Position[]): void {
  if (targets.some((target) => Math.hypot(player.x - target.x, player.y - target.y) <= PLACEHOLDER_IMPACT_RADIUS)) {
    applyOilEvent(player, 'boss-hit');
  }
  for (const target of targets) {
    warden.sporeClouds.push({
      ...target,
      kind: 'boss-volley',
      lifetimeRemaining: WARDEN_TUNING.cloudLifetimeSeconds,
      drain: WARDEN_TUNING.cloudDrainPerSecond,
    });
  }
}

function stepClouds(player: Player, clouds: SporeCloud[], dt: number, dim: boolean): void {
  for (let index = clouds.length - 1; index >= 0; index -= 1) {
    const cloud = clouds[index];
    const activeTime = Math.min(dt, cloud.lifetimeRemaining);
    if (dim && Math.hypot(player.x - cloud.x, player.y - cloud.y) <= WARDEN_CLOUD_RADIUS) {
      applyContinuousDrain(player, cloud.drain * activeTime);
    }
    cloud.lifetimeRemaining -= activeTime;
    if (cloud.lifetimeRemaining <= 0) clouds.splice(index, 1);
  }
}

export function stepWarden(player: Player, warden: Warden, dt: number): void {
  if (dt <= 0 || getWardenOutcome(player, warden) !== 'fighting') return;
  // Preserve closed-petal immunity while advancing room-local effects.
  stepRoomRelicEffects(player, getWardenPetals(player) === 'open' ? [warden] : [], dt);
  if (getWardenOutcome(player, warden) !== 'fighting') return;
  if (getWardenPetals(player) === 'closed') {
    volleys.delete(warden);
    stepClouds(player, warden.sporeClouds, dt, false);
    return;
  }

  let volley = volleys.get(warden);
  if (!volley) {
    volley = { secondsUntilEvent: WARDEN_TUNING.firstVolleySeconds - PLACEHOLDER_WINDUP_SECONDS, targets: [] };
    volleys.set(warden, volley);
  }

  // Advance to the wind-up and launch boundaries so new clouds age only after launch.
  while (dt > 0 && player.oil > 0) {
    const elapsed = Math.min(dt, volley.secondsUntilEvent);
    stepClouds(player, warden.sporeClouds, elapsed, true);
    volley.secondsUntilEvent -= elapsed;
    dt -= elapsed;
    if (volley.secondsUntilEvent > 0 || player.oil <= 0) break;

    if (volley.targets.length > 0) {
      launchVolley(player, warden, volley.targets);
      volley.targets = [];
      volley.secondsUntilEvent = WARDEN_TUNING.volleyIntervalSeconds - PLACEHOLDER_WINDUP_SECONDS;
    } else {
      volley.targets = aimVolley(player, warden);
      volley.secondsUntilEvent = PLACEHOLDER_WINDUP_SECONDS;
    }
  }
}
