import { test } from "node:test";
import assert from "node:assert/strict";
import { decide } from "./decide";

const bid = { bid: "b1", pool: "p", bidPriceUsd: 0.001, reserveAtPlaceUsd: 100_000, floorReserveUsd: 20_000, maxDropBps: 5_000 };

test("refund wins over fill when the pool is drained", () => assert.equal(decide(bid, 0.0005, 10_000).action, "refund"));
test("fill when price reached and guard clear", () => assert.equal(decide(bid, 0.0009, 90_000).action, "fill"));
test("wait otherwise", () => assert.equal(decide(bid, 0.002, 90_000).action, "wait"));
