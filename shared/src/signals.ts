// Guard signals for one open bid: what the keeper and the UI look at.
// Only `tripped` decides anything, and it uses the on-chain rule (guard.ts),
// because the program re-checks exactly that. The other signals are warnings
// shown to the user and hashed into the evidence.
import { guardTripped, type GuardParams } from "./guard";
import type { LiquidityEvent, PoolSnapshot } from "./parse";

export type GuardSignals = {
  reserveNowUsd: number;
  priceNowUsd: number;
  reserveDropBps: number; // vs reserve at placement; negative = reserve grew
  priceDropBps: number; // vs price at placement
  removesLastHourUsd: number;
  removesLastHourShareBps: number; // removes in the last hour / (reserve now + those removes)
  lastRemove: LiquidityEvent | null;
  tripped: boolean;
  level: "ok" | "watch" | "tripped";
  reasons: string[];
};

export type BidRef = GuardParams & { priceAtPlaceUsd: number };

export function computeSignals(ref: BidRef, snap: PoolSnapshot, events: LiquidityEvent[], nowSec: number): GuardSignals {
  const r = snap.reserveUsd;
  const p = snap.priceUsd;
  const reserveDropBps = ref.reserveAtPlaceUsd > 0 ? Math.round((1 - r / ref.reserveAtPlaceUsd) * 10_000) : 0;
  const priceDropBps = ref.priceAtPlaceUsd > 0 ? Math.round((1 - p / ref.priceAtPlaceUsd) * 10_000) : 0;
  const removes = events.filter((e) => e.kind === "remove");
  const lastHour = removes.filter((e) => e.ts > nowSec - 3600 && e.ts <= nowSec);
  const removesLastHourUsd = lastHour.reduce((s, e) => s + e.usd, 0);
  const denom = r + removesLastHourUsd;
  const removesLastHourShareBps = denom > 0 ? Math.round((removesLastHourUsd / denom) * 10_000) : 0;
  const tripped = guardTripped(ref, Math.floor(r), p);

  const reasons: string[] = [];
  if (r < ref.floorReserveUsd) reasons.push(`reserve $${Math.round(r)} is below the floor $${ref.floorReserveUsd}`);
  if (reserveDropBps > ref.maxDropBps) reasons.push(`reserve fell ${(reserveDropBps / 100).toFixed(1)}% (limit ${(ref.maxDropBps / 100).toFixed(0)}%)`);
  if (removesLastHourUsd > 0) reasons.push(`$${Math.round(removesLastHourUsd)} liquidity removed in the last hour`);
  if ((ref.minPriceDropBps ?? 0) > 0 && reserveDropBps > ref.maxDropBps && !tripped) reasons.push(`price only down ${(priceDropBps / 100).toFixed(1)}%: not treated as a rug (needs ${((ref.minPriceDropBps ?? 0) / 100).toFixed(0)}%)`);
  else if (priceDropBps > 3000) reasons.push(`price down ${(priceDropBps / 100).toFixed(1)}% since placement`);

  const watch = !tripped && (removesLastHourShareBps >= 2000 || reserveDropBps >= ref.maxDropBps / 2);
  return {
    reserveNowUsd: r,
    priceNowUsd: p,
    reserveDropBps,
    priceDropBps,
    removesLastHourUsd,
    removesLastHourShareBps,
    lastRemove: removes.length ? removes[removes.length - 1] : null,
    tripped,
    level: tripped ? "tripped" : watch ? "watch" : "ok",
    reasons,
  };
}
