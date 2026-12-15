import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { checkEvidence, evidenceParts, type EvidenceBundle } from "./evidence";
import { evidenceHash } from "./coingecko";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const POOL = "PooL111111111111111111111111111111111111111";

function bundle(price = "0.000001", reserve = "1177.02"): EvidenceBundle {
  const pm = JSON.stringify({ data: [{ attributes: { address: POOL, name: "X / SOL", base_token_price_usd: price, reserve_in_usd: reserve } }] });
  const le = JSON.stringify({ data: [] });
  const fields = { poolsSha: sha(pm), eventsSha: sha(le), pool: POOL, priceUsd: 0.000001, reserveUsd: 1177.02, observedTs: 1797074673 };
  const parts = evidenceParts(fields);
  return {
    version: 1,
    network: "mock",
    action: "refund",
    tx: "mock",
    pool: POOL,
    priceUsd: fields.priceUsd,
    reserveUsd: fields.reserveUsd,
    observedTs: fields.observedTs,
    parts,
    evidenceHash: evidenceHash(parts).toString("hex"),
    responses: { poolsMulti: { path: "/p", sha256: sha(pm), text: pm }, liquidityEvents: { path: "/e", sha256: sha(le), text: le } },
    note: "",
  };
}

test("a consistent evidence bundle passes", () => {
  assert.deepEqual(checkEvidence(bundle()), []);
});

test("a tampered body or a made-up reserve is caught", () => {
  const b = bundle();
  b.responses.poolsMulti.text = b.responses.poolsMulti.text.replace("1177.02", "5000");
  assert.ok(checkEvidence(b).some((e) => e.includes("does not match its sha256")));

  // Keeper attests a reserve CoinGecko never returned, with self-consistent hashes.
  const lie = bundle("0.000001", "90000");
  assert.ok(checkEvidence(lie).includes("attested reserve differs from the CoinGecko body"));
});
