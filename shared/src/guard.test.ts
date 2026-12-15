import { test } from "node:test";
import assert from "node:assert/strict";
import { guardTripped } from "./guard";

const g = { reserveAtPlaceUsd: 100_000, floorReserveUsd: 20_000, maxDropBps: 5_000 };

test("not tripped when reserves are steady", () => assert.equal(guardTripped(g, 95_000), false));
test("tripped below the floor", () => assert.equal(guardTripped(g, 19_999), true));
test("tripped when the drop exceeds max_drop_bps", () => assert.equal(guardTripped(g, 49_999), true));
test("exactly at the drop threshold is not tripped", () => assert.equal(guardTripped(g, 50_000), false));

const v3 = { ...g, priceAtPlaceUsd: 1.0, minPriceDropBps: 1_000 };
test("v3: reserve drop with a flat price is not a rug", () => assert.equal(guardTripped(v3, 30_000, 0.95), false));
test("v3: reserve drop with a 10%+ price drop trips", () => assert.equal(guardTripped(v3, 30_000, 0.89), true));
test("v3: exactly 10% price drop does not trip", () => assert.equal(guardTripped(v3, 30_000, 0.9), false));
test("v3: the floor trips whatever the price", () => assert.equal(guardTripped(v3, 19_999, 1.5), true));
test("v3: price crash without reserve drop is just a dip", () => assert.equal(guardTripped(v3, 90_000, 0.1), false));
test("v3: unknown price never refunds on a reserve drop", () => assert.equal(guardTripped(v3, 30_000), false));
