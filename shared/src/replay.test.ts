import { test } from "node:test";
import assert from "node:assert/strict";
import { replayBid, reserveAfter, PROTOCOL_V1, type ReplayInput, type MiniCandle } from "./replay";
import type { LiquidityEvent } from "./parse";

const T0 = 1_800_000_000;
const ev = (ts: number, kind: "add" | "remove", usd: number): LiquidityEvent => ({ ts, kind, usd, txHash: "x", from: "y" });
/** One candle a minute from T0-600 for `mins` minutes; price from fn(minute index). */
const candles = (mins: number, fn: (i: number) => [number, number]): MiniCandle[] =>
  Array.from({ length: mins }, (_, i) => [T0 - 600 + i * 60, ...fn(i)] as MiniCandle);

test("reserve is reconstructed backwards from now", () => {
  const events = [ev(T0 + 100, "remove", 40_000), ev(T0 + 200, "add", 5_000)];
  assert.equal(reserveAfter(T0, 10_000, events), 45_000);
  assert.equal(reserveAfter(T0 + 150, 10_000, events), 5_000);
  assert.equal(reserveAfter(T0 + 300, 10_000, events), 10_000);
});

test("rug where the pull is seen before the price reaches the bid: caught_early with lead time", () => {
  // Price steady at 1.0, the pool is pulled at T0+3600, price collapses 10 minutes later.
  const pull = T0 + 3600;
  const inp: ReplayInput = {
    pool: "P", dex: "pumpswap", name: "X", tPlace: T0, reserveNowUsd: 500,
    events: [ev(pull, "remove", 49_500)],
    candles: candles(60 * 9, (i) => (T0 - 600 + i * 60 >= pull + 600 ? [0.05, 0.05] : [0.99, 1.0])),
  };
  const r = replayBid(inp);
  assert.equal(r.excluded, null);
  if (r.excluded) return;
  assert.equal(r.outcome, "caught_early");
  assert.equal(r.leadSec, 600 - 60);
});

test("pull and crash in the same minute: the 60 s lag makes it caught_late", () => {
  const pull = T0 + 3600;
  const inp: ReplayInput = {
    pool: "P", dex: "pumpswap", name: "X", tPlace: T0, reserveNowUsd: 500,
    events: [ev(pull + 10, "remove", 49_500)],
    candles: candles(60 * 9, (i) => (T0 - 600 + i * 60 >= pull ? [0.05, 0.05] : [0.99, 1.0])),
  };
  const r = replayBid(inp);
  assert.ok(!r.excluded && r.outcome === "caught_late");
});

test("a 60% LP withdrawal with no price collapse is a false refund", () => {
  const inp: ReplayInput = {
    pool: "P", dex: "meteora-damm-v2", name: "X", tPlace: T0, reserveNowUsd: 40_000,
    events: [ev(T0 + 3600, "remove", 60_000)],
    candles: candles(60 * 9, () => [0.95, 1.0]),
  };
  const r = replayBid(inp);
  assert.ok(!r.excluded && r.outcome === "false_refund");
});

test("an ordinary dip with no events fills cleanly", () => {
  const inp: ReplayInput = {
    pool: "P", dex: "pumpswap", name: "X", tPlace: T0, reserveNowUsd: 50_000, events: [],
    candles: candles(60 * 3, (i) => (i > 60 ? [0.7, 0.75] : [0.99, 1.0])),
  };
  const r = replayBid(inp);
  assert.ok(!r.excluded && r.outcome === "clean" && r.fillTime !== null);
});

test("exclusions: no candles, or a reference reserve under $5,000", () => {
  assert.equal(replayBid({ pool: "P", dex: "d", name: "X", tPlace: T0, reserveNowUsd: 50_000, events: [], candles: [] }).excluded, "no_price_data");
  assert.equal(
    replayBid({ pool: "P", dex: "d", name: "X", tPlace: T0, reserveNowUsd: 4_000, events: [], candles: candles(30, () => [1, 1]) }).excluded,
    "reference_reserve_below_min",
  );
});

test("v3 rule: the LP withdrawal with a flat price is no longer a false refund", () => {
  const inp: ReplayInput = {
    pool: "P", dex: "meteora-damm-v2", name: "X", tPlace: T0, reserveNowUsd: 40_000,
    events: [ev(T0 + 3600, "remove", 60_000)],
    candles: candles(60 * 9, () => [0.95, 1.0]),
  };
  const r = replayBid(inp, { ...PROTOCOL_V1, minPriceDropBps: 1000 });
  assert.ok(!r.excluded && r.outcome === "clean");
});

test("v3 rule: a pull followed by a slide trips when the price is 10% down, before the 20% bid", () => {
  const pull = T0 + 3600;
  const inp: ReplayInput = {
    pool: "P", dex: "pumpswap", name: "X", tPlace: T0, reserveNowUsd: 5_000,
    events: [ev(pull, "remove", 49_500)],
    // flat until pull+600, then 0.88 for 10 min, then collapse
    candles: candles(60 * 9, (i) => { const t = T0 - 600 + i * 60; return t < pull + 600 ? [0.99, 1.0] : t < pull + 1200 ? [0.87, 0.88] : [0.05, 0.05]; }),
  };
  const r = replayBid(inp, { ...PROTOCOL_V1, minPriceDropBps: 1000 });
  assert.ok(!r.excluded && r.outcome === "caught_early" && r.guardTime === pull + 600 && r.leadSec === 600);
});
