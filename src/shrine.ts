import { MAX_OIL, type Player } from './player';
import { changeOil } from './combat';
import { getRelicState, oilCap } from './relics';
import type { Room } from './run';

// Provisional absolute oil bands; Arete specified only the approximate middle range.
const PLACEHOLDER_MID_OIL_MIN = 25;
const PLACEHOLDER_MID_OIL_MAX = 70;

export interface ShrineChoiceEntry {
  readonly roomId: string;
  readonly oilBefore: number;
  readonly oilBand: 'low' | 'mid' | 'high';
  readonly choice: 'brighten' | 'move-on' | 'relic';
  readonly relicId: string | null;
}

// Keep the original cap for resolved card previews, even on re-entry.
export interface ShrineChoiceRecord extends ShrineChoiceEntry {
  readonly capBefore: number;
}

export function shrineChoiceRecord(roomId: string, oilBefore: number, capBefore: number,
  relicId: string | null): ShrineChoiceRecord {
  return {
    roomId, oilBefore, capBefore, relicId,
    oilBand: oilBefore < PLACEHOLDER_MID_OIL_MIN ? 'low'
      : oilBefore <= PLACEHOLDER_MID_OIL_MAX ? 'mid' : 'high',
    choice: relicId !== null ? 'relic' : oilBefore >= capBefore ? 'move-on' : 'brighten',
  };
}

export interface ShrineState {
  readonly offers: readonly string[];
  oil: number;
  relicId: string | null;
  resolved: boolean;
}

export function createShrine(room: Room, oil: number, held: readonly string[] = []): ShrineState {
  // Preserve the seeded ranks, not a new shuffle of the surviving candidates.
  // Placeholder for an exhausted pool (unreachable in a normal run): show
  // only eligible remaining cards, with no duplicate or unavailable relic.
  const offers = [...new Set([...room.shrineOffers, ...(room.shrineOfferReserve ?? [])])]
    .filter(id => !held.includes(id)).slice(0, 2);
  return { offers, oil, relicId: null, resolved: false };
}

export function isShrineResolved(shrine: ShrineState): boolean {
  return shrine.resolved;
}

export function canBrighten(shrine: ShrineState): boolean {
  return !isShrineResolved(shrine);
}

export function brighten(shrine: ShrineState, cap = MAX_OIL): boolean {
  if (!canBrighten(shrine)) return false;
  // Both Brighten and Move on resolve the first option atomically.
  shrine.oil = cap;
  shrine.resolved = true;
  return true;
}

export function takeRelic(shrine: ShrineState, id: string, held: readonly string[] = []): boolean {
  if (isShrineResolved(shrine) || held.includes(id) || !shrine.offers.includes(id)) return false;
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
