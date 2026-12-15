// The 8 program test cases (tests/README.md), run against the TypeScript mirror.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MockOrderBook, MOCK_KEEPER, KgError, type PlaceArgs, type Snapshot } from "./mockbook";

let clock = 1_000_000;
const book = () => {
  const b = new MockOrderBook(undefined, () => clock);
  b.faucet("alice", 100);
  return b;
};
const args: PlaceArgs = {
  pool: "PoolA", usdcAmount: 50_000_000, bidPriceUsd: 0.001, priceAtPlaceUsd: 0.00125,
  reserveAtPlaceUsd: 100_000, floorReserveUsd: 20_000, maxDropBps: 5_000,
};
const snap = (o: Partial<Snapshot> = {}): Snapshot => ({ priceUsd: 0.0009, reserveUsd: 90_000, observedTs: clock, evidenceHash: "ab", ...o });
const code = (fn: () => unknown) => {
  try { fn(); } catch (e) { return (e as KgError).code; }
  return "ok";
};

test("1. place escrows USDC; rejects zero amount, zero price, bad guard params", () => {
  const b = book();
  const bid = b.place("alice", args);
  assert.equal(b.state.vaults[bid.id], 50_000_000);
  assert.equal(b.state.balances.alice, 50_000_000);
  assert.equal(code(() => b.place("alice", { ...args, usdcAmount: 0 })), "ZeroAmount");
  assert.equal(code(() => b.place("alice", { ...args, bidPriceUsd: 0 })), "ZeroPrice");
  assert.equal(code(() => b.place("alice", { ...args, maxDropBps: 10_000 })), "BadGuard");
  assert.equal(code(() => b.place("alice", { ...args, floorReserveUsd: 200_000 })), "BadGuard");
  assert.equal(code(() => b.place("alice", { ...args, usdcAmount: 60_000_000 })), "InsufficientFunds");
});

test("2. cancel returns the full vault; only the owner; only while open", () => {
  const b = book();
  const bid = b.place("alice", args);
  assert.equal(code(() => b.cancel("mallory", bid.id)), "NotOwner");
  b.cancel("alice", bid.id);
  assert.equal(b.state.balances.alice, 100_000_000);
  assert.equal(code(() => b.cancel("alice", bid.id)), "NotOpen");
});

test("3. keeper_fill needs price <= bid and a clear guard; non-keeper fails", () => {
  const b = book();
  const bid = b.place("alice", args);
  assert.equal(code(() => b.keeperFill("mallory", bid.id, snap())), "NotKeeper");
  assert.equal(code(() => b.keeperFill(MOCK_KEEPER, bid.id, snap({ priceUsd: 0.0011 }))), "PriceNotReached");
  b.keeperFill(MOCK_KEEPER, bid.id, snap());
  assert.equal(b.get(bid.id).status, "filled");
  assert.equal(b.state.vaults[bid.id], 0);
});

test("4. keeper_fill is refused when the guard is tripped", () => {
  const b = book();
  const bid = b.place("alice", args);
  assert.equal(code(() => b.keeperFill(MOCK_KEEPER, bid.id, snap({ reserveUsd: 30_000 }))), "GuardTripped");
});

test("5. guard_refund works when tripped and pays only the owner", () => {
  const b = book();
  const bid = b.place("alice", args);
  b.guardRefund(MOCK_KEEPER, bid.id, snap({ reserveUsd: 10_000 }));
  assert.equal(b.get(bid.id).status, "refunded");
  assert.equal(b.state.balances.alice, 100_000_000);
});

test("6. guard_refund with a healthy reserve fails: no refund at will", () => {
  const b = book();
  const bid = b.place("alice", args);
  assert.equal(code(() => b.guardRefund(MOCK_KEEPER, bid.id, snap({ reserveUsd: 95_000 }))), "GuardNotTripped");
});

test("7. stale or future snapshots fail for both keeper instructions", () => {
  const b = book();
  const bid = b.place("alice", args);
  assert.equal(code(() => b.keeperFill(MOCK_KEEPER, bid.id, snap({ observedTs: clock - 181 }))), "StaleSnapshot");
  assert.equal(code(() => b.guardRefund(MOCK_KEEPER, bid.id, snap({ reserveUsd: 1, observedTs: clock + 60 }))), "StaleSnapshot");
});

test("8. a closed bid cannot be acted on again", () => {
  const b = book();
  const bid = b.place("alice", args);
  b.guardRefund(MOCK_KEEPER, bid.id, snap({ reserveUsd: 1 }));
  assert.equal(code(() => b.keeperFill(MOCK_KEEPER, bid.id, snap())), "NotOpen");
  assert.equal(code(() => b.guardRefund(MOCK_KEEPER, bid.id, snap({ reserveUsd: 1 }))), "NotOpen");
  assert.equal(code(() => b.cancel("alice", bid.id)), "NotOpen");
});

test("9. v3 rule: a reserve drop with a flat price cannot refund; with a 10%+ price drop it can", () => {
  const b = book();
  const bid = b.place("alice", { ...args, minPriceDropBps: 1_000 });
  assert.equal(code(() => b.guardRefund(MOCK_KEEPER, bid.id, snap({ reserveUsd: 30_000, priceUsd: 0.0012 }))), "GuardNotTripped");
  b.guardRefund(MOCK_KEEPER, bid.id, snap({ reserveUsd: 30_000, priceUsd: 0.0011 }));
  assert.equal(b.get(bid.id).status, "refunded");
});
