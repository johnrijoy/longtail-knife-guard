// The replay rules from study/protocol.json (knife-guard-study-v1), as pure
// functions so they can be unit-tested and re-run from cached data.
import { guardTripped } from "./guard";
import type { LiquidityEvent } from "./parse";

export type ReplayParams = {
  bidDiscount: number; // 0.20 = bid 20% below the reference price
  horizonSec: number;
  floorReserveUsd: number;
  maxDropBps: number;
  /** 0 = first frozen rule (v1/v2); v3 uses 1000. */
  minPriceDropBps: number;
  minReferenceReserveUsd: number;
  eventLagSec: number;
  rugRemoveShare: number; // 0.5
  rugWindowSec: number; // 3600
  rugPriceCheckSec: number; // 6h after the window end
  rugPriceDrop: number; // 0.5 = price at or below 50% of before
  refPriceSearchSec: number; // 3600
};

export const PROTOCOL_V1: ReplayParams = {
  bidDiscount: 0.2,
  horizonSec: 24 * 3600,
  floorReserveUsd: 1000,
  maxDropBps: 5000,
  minPriceDropBps: 0,
  minReferenceReserveUsd: 5000,
  eventLagSec: 60,
  rugRemoveShare: 0.5,
  rugWindowSec: 3600,
  rugPriceCheckSec: 6 * 3600,
  rugPriceDrop: 0.5,
  refPriceSearchSec: 3600,
};

/** Compact candle for the replay: [start unix s, low, close]. */
export type MiniCandle = [number, number, number];

export type ReplayInput = {
  pool: string;
  dex: string;
  name: string;
  tPlace: number;
  reserveNowUsd: number;
  events: LiquidityEvent[];
  candles: MiniCandle[]; // sorted by start time
};

export type Outcome = "caught_early" | "caught_late" | "missed" | "rug_untouched" | "false_refund" | "clean";
export type Exclusion = "no_price_data" | "reference_reserve_below_min";

export type ReplayResult =
  | { excluded: Exclusion; pool: string; dex: string; tPlace: number }
  | {
      excluded: null;
      pool: string;
      dex: string;
      name: string;
      tPlace: number;
      refPrice: number;
      bidPrice: number;
      reserveAtPlace: number;
      fillTime: number | null;
      guardTime: number | null;
      guardEvent: LiquidityEvent | null;
      rugStart: number | null;
      rugPriceCheckUnavailable: boolean;
      outcome: Outcome;
      leadSec: number | null; // fill - guard, for caught_early bids that later fill
    };

/** R(t): reserve after every event at or before t, reconstructed backwards from now. */
export function reserveAfter(t: number, reserveNowUsd: number, events: LiquidityEvent[]): number {
  let r = reserveNowUsd;
  for (const e of events) {
    if (e.ts > t) r += e.kind === "remove" ? e.usd : -e.usd;
  }
  return Math.max(0, r);
}

export function referencePrice(candles: MiniCandle[], tPlace: number, searchSec: number): number | null {
  let before: MiniCandle | null = null;
  for (const c of candles) {
    if (c[0] <= tPlace && c[0] >= tPlace - searchSec) before = c;
  }
  if (before) return before[2];
  const after = candles.find((c) => c[0] > tPlace && c[0] <= tPlace + searchSec);
  return after ? after[2] : null;
}

function lastCloseAtOrBefore(candles: MiniCandle[], t: number): number | null {
  let v: number | null = null;
  for (const c of candles) if (c[0] <= t) v = c[2];
  return v;
}

/** Last close of a candle that ended before t (start + 60 <= t). */
function lastCloseBefore(candles: MiniCandle[], t: number): number | null {
  let v: number | null = null;
  for (const c of candles) if (c[0] + 60 <= t) v = c[2];
  return v;
}

export function findRug(inp: ReplayInput, p: ReplayParams): { start: number | null; priceCheckUnavailable: boolean } {
  const end = inp.tPlace + p.horizonSec;
  let unavailable = false;
  const removes = inp.events.filter((e) => e.kind === "remove");
  for (const e of removes) {
    if (e.ts <= inp.tPlace || e.ts > end) continue;
    const before = reserveAfter(e.ts - 1, inp.reserveNowUsd, inp.events);
    const removed = removes.filter((x) => x.ts >= e.ts && x.ts <= e.ts + p.rugWindowSec).reduce((s, x) => s + x.usd, 0);
    if (!(before > 0 && removed >= p.rugRemoveShare * before)) continue;
    const pBefore = lastCloseBefore(inp.candles, e.ts);
    const pAfter = lastCloseAtOrBefore(inp.candles, e.ts + p.rugWindowSec + p.rugPriceCheckSec);
    if (pBefore === null || pAfter === null) {
      unavailable = true;
      continue;
    }
    if (pAfter <= p.rugPriceDrop * pBefore) return { start: e.ts, priceCheckUnavailable: false };
  }
  return { start: null, priceCheckUnavailable: unavailable };
}

export function replayBid(inp: ReplayInput, p: ReplayParams = PROTOCOL_V1): ReplayResult {
  const base = { pool: inp.pool, dex: inp.dex, tPlace: inp.tPlace };
  const refPrice = referencePrice(inp.candles, inp.tPlace, p.refPriceSearchSec);
  if (refPrice === null || !(refPrice > 0)) return { excluded: "no_price_data", ...base };
  const reserveAtPlace = reserveAfter(inp.tPlace, inp.reserveNowUsd, inp.events);
  if (reserveAtPlace < p.minReferenceReserveUsd) return { excluded: "reference_reserve_below_min", ...base };

  const end = inp.tPlace + p.horizonSec;
  const bidPrice = refPrice * (1 - p.bidDiscount);
  const fill = inp.candles.find((c) => c[0] >= inp.tPlace && c[0] <= end && c[1] <= bidPrice);
  const fillTime = fill ? fill[0] : null;

  const guard = {
    reserveAtPlaceUsd: reserveAtPlace, floorReserveUsd: p.floorReserveUsd, maxDropBps: p.maxDropBps,
    priceAtPlaceUsd: refPrice, minPriceDropBps: p.minPriceDropBps,
  };
  // The guard is checked whenever what it can see changes: an event becoming
  // visible (ts + lag) or a new candle. At time t it sees the reserve after the
  // events up to t - lag, and the close of the last candle starting at or before t.
  // With minPriceDropBps = 0 this gives exactly the event-time rule of v1/v2.
  const times = new Set<number>();
  for (const e of inp.events) if (e.ts > inp.tPlace && e.ts <= end) times.add(e.ts + p.eventLagSec);
  if (p.minPriceDropBps > 0) for (const c of inp.candles) if (c[0] > inp.tPlace && c[0] <= end) times.add(c[0]);
  let guardTime: number | null = null;
  let guardEvent: LiquidityEvent | null = null;
  let ci = -1;
  for (const t of [...times].sort((a, b) => a - b)) {
    while (ci + 1 < inp.candles.length && inp.candles[ci + 1][0] <= t) ci++;
    const price = ci >= 0 ? inp.candles[ci][2] : undefined;
    if (guardTripped(guard, Math.floor(reserveAfter(t - p.eventLagSec, inp.reserveNowUsd, inp.events)), p.minPriceDropBps > 0 ? price : undefined)) {
      guardTime = t;
      guardEvent = [...inp.events].reverse().find((e) => e.ts + p.eventLagSec <= t && e.ts > inp.tPlace) ?? null;
      break;
    }
  }

  const rug = findRug(inp, p);
  const refundFirst = guardTime !== null && (fillTime === null || guardTime <= fillTime);
  let outcome: Outcome;
  if (rug.start !== null) {
    if (refundFirst) outcome = "caught_early";
    else if (fillTime !== null && guardTime !== null) outcome = "caught_late";
    else if (fillTime !== null) outcome = "missed";
    else outcome = "rug_untouched";
  } else {
    outcome = guardTime !== null ? "false_refund" : "clean";
  }
  const leadSec = outcome === "caught_early" && fillTime !== null && guardTime !== null ? fillTime - guardTime : null;
  return {
    excluded: null, ...base, name: inp.name, refPrice, bidPrice, reserveAtPlace, fillTime, guardTime, guardEvent,
    rugStart: rug.start, rugPriceCheckUnavailable: rug.priceCheckUnavailable, outcome, leadSec,
  };
}

export const OUTCOMES: Outcome[] = ["caught_early", "caught_late", "missed", "rug_untouched", "false_refund", "clean"];

export function leadBucket(sec: number): string {
  if (sec < 60) return "<1 min";
  if (sec < 300) return "1-5 min";
  if (sec < 3600) return "5-60 min";
  if (sec < 6 * 3600) return "1-6 h";
  return ">6 h";
}
export const LEAD_BUCKETS = ["<1 min", "1-5 min", "5-60 min", "1-6 h", ">6 h"];

export function summarize(results: ReplayResult[]) {
  const counts = (rs: ReplayResult[]) => {
    const c: Record<string, number> = Object.fromEntries(OUTCOMES.map((o) => [o, 0]));
    for (const r of rs) if (r.excluded === null) c[r.outcome]++;
    return c;
  };
  const kept = results.filter((r): r is Extract<ReplayResult, { excluded: null }> => r.excluded === null);
  const excluded: Record<string, number> = {};
  for (const r of results) if (r.excluded) excluded[r.excluded] = (excluded[r.excluded] ?? 0) + 1;
  const byDex: Record<string, Record<string, number>> = {};
  for (const dex of [...new Set(results.map((r) => r.dex))]) byDex[dex] = counts(results.filter((r) => r.dex === dex));
  const rugs = kept.filter((r) => r.rugStart !== null);
  const nonRugs = kept.filter((r) => r.rugStart === null);
  const plainWouldFill = rugs.filter((r) => r.fillTime !== null);
  const guardedFirst = plainWouldFill.filter((r) => r.outcome === "caught_early");
  const leads = kept.map((r) => r.leadSec).filter((x): x is number => x !== null).sort((a, b) => a - b);
  const buckets: Record<string, number> = Object.fromEntries(LEAD_BUCKETS.map((b) => [b, 0]));
  for (const l of leads) buckets[leadBucket(l)]++;
  return {
    bids: results.length,
    kept: kept.length,
    excluded,
    overall: counts(results),
    byDex,
    rugBids: rugs.length,
    nonRugBids: nonRugs.length,
    baseline: { plainLimitWouldFillIntoRug: plainWouldFill.length, knifeGuardRefundedFirst: guardedFirst.length },
    falseRefundRate: nonRugs.length ? nonRugs.filter((r) => r.outcome === "false_refund").length / nonRugs.length : null,
    // The real cost of a false alarm: non-rug bids a plain limit order would have filled (a good dip buy)
    // that the guard refunded first. Most false refunds hit bids that would never have filled anyway.
    goodFills: {
      wouldFill: nonRugs.filter((r) => r.fillTime !== null).length,
      lost: nonRugs.filter((r) => r.fillTime !== null && r.guardTime !== null && r.guardTime <= r.fillTime).length,
    },
    leadSeconds: { n: leads.length, median: leads.length ? leads[Math.floor(leads.length / 2)] : null, buckets },
    rugPriceCheckUnavailable: kept.filter((r) => r.rugPriceCheckUnavailable).length,
  };
}
