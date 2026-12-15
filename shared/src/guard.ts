// The rug rule, mirrored from programs/knife_guard/src/lib.rs (guard_tripped).
// Keep the two in sync: the program re-checks this on-chain.
//
// Tripped when the reserve is below the floor, OR when the reserve fell more than
// max_drop_bps AND (v3) the price fell at least min_price_drop_bps since placement.
// min_price_drop_bps = 0 is the first frozen rule (reserve drop alone).
export type GuardParams = {
  reserveAtPlaceUsd: number;
  floorReserveUsd: number;
  maxDropBps: number;
  priceAtPlaceUsd?: number;
  minPriceDropBps?: number;
};

/** Default guard for new bids: study protocol v3. */
export const DEFAULT_GUARD = { floorReserveUsd: 1000, maxDropBps: 5000, minPriceDropBps: 1000 } as const;
/** The first frozen rule (study v1/v2): reserve only. */
export const FIRST_FROZEN_GUARD = { floorReserveUsd: 1000, maxDropBps: 5000, minPriceDropBps: 0 } as const;

export function guardTripped(g: GuardParams, reserveNowUsd: number, priceNowUsd?: number): boolean {
  if (reserveNowUsd < g.floorReserveUsd) return true;
  const reserveDrop = reserveNowUsd * 10_000 < g.reserveAtPlaceUsd * (10_000 - g.maxDropBps);
  if (!reserveDrop) return false;
  const m = g.minPriceDropBps ?? 0;
  if (m === 0) return true;
  // Unknown price never refunds under v3: the program needs both conditions.
  if (priceNowUsd === undefined || !(g.priceAtPlaceUsd && g.priceAtPlaceUsd > 0)) return false;
  return priceNowUsd * 10_000 < g.priceAtPlaceUsd * (10_000 - m);
}
