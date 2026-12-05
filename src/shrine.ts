import { MAX_OIL, type Player } from './player';
import { changeOil } from './combat';
import { getRelicState, oilCap } from './relics';
import type { Room } from './run';

export const BRIGHTEN_COST = 25;
// Placeholder pending the low-oil design decision.
export const INSUFFICIENT_OIL_BEHAVIOR: 'refuse' | 'allow' = 'refuse';

export interface ShrineState {
  readonly offers: readonly string[];
  oil: number;
  relicId: string | null;
  resolved: boolean;
}

export function createShrine(room: Room, oil: number): ShrineState {
  return { offers: [...room.shrineOffers], oil, relicId: null, resolved: false };
}

export function isShrineResolved(shrine: ShrineState): boolean {
  return shrine.resolved;
}

export function canBrighten(shrine: ShrineState): boolean {
  return !isShrineResolved(shrine) &&
    (shrine.oil >= BRIGHTEN_COST || INSUFFICIENT_OIL_BEHAVIOR === 'allow');
}

export function brighten(shrine: ShrineState): boolean {
  if (!canBrighten(shrine)) return false;
  // Payment and refill are one transaction: paying exactly 25 never exposes zero oil.
  shrine.oil = MAX_OIL;
  shrine.resolved = true;
  return true;
}

export function takeRelic(shrine: ShrineState, id: string): boolean {
  if (isShrineResolved(shrine) || !shrine.offers.includes(id)) return false;
  shrine.relicId = id;
  shrine.resolved = true;
  return true;
}

// Placeholder pour policy: transfer only what fits, without consuming the
// shrine choice. Any remainder stays safely stored.
export function pourReservoirAtShrine(player: Player, room: Room): boolean {
  if (room.type !== 'shrine' || player.runEnded) return false;
  const state = getRelicState(player);
  const amount = Math.min(state.storedOil, oilCap(player.relics ?? []) - player.oil);
  if (amount <= 0) return false;
  state.storedOil -= amount;
  changeOil(player, amount);
  return true;
}
