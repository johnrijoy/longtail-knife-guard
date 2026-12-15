import { guardTripped, type GuardParams } from "./guard";

export type OpenBid = GuardParams & { bid: string; pool: string; bidPriceUsd: number };
export type Decision = { bid: string; action: "refund" | "fill" | "wait"; reason: string };

/** Pure decision logic. Refund always wins over fill in the same poll. */
export function decide(b: OpenBid, priceNowUsd: number, reserveNowUsd: number): Decision {
  if (guardTripped(b, Math.floor(reserveNowUsd), priceNowUsd)) {
    return { bid: b.bid, action: "refund", reason: `guard tripped: reserve $${reserveNowUsd.toFixed(0)}` };
  }
  if (priceNowUsd <= b.bidPriceUsd) {
    return { bid: b.bid, action: "fill", reason: `price $${priceNowUsd} <= bid $${b.bidPriceUsd}, guard clear` };
  }
  return { bid: b.bid, action: "wait", reason: "price above bid, guard clear" };
}
