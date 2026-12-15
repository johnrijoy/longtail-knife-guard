// Evidence behind a keeper decision, saved so anyone can re-check the
// `evidence_hash` the program stores on-chain for each fill or refund.
//
// evidence_hash = sha256 of these three lines joined by "\n":
//   pools/multi sha256 <sha256 of the raw pools/multi response body>
//   liquidity_events sha256 <sha256 of the raw liquidity_events response body>
//   pool <address> price_usd <p> reserve_usd <r> observed <unix seconds>
// The bundle keeps the raw bodies, so each inner sha256 can be recomputed too.
import { createHash } from "node:crypto";
import { evidenceHash } from "./coingecko";
import { parsePools } from "./parse";

export type EvidenceResponse = { path: string; sha256: string; text: string };

export type EvidenceBundle = {
  version: 1;
  network: "devnet" | "mock";
  action: "refund" | "fill";
  tx: string;
  bidAccount?: string;
  pool: string;
  priceUsd: number;
  reserveUsd: number;
  observedTs: number;
  parts: string[];
  evidenceHash: string;
  responses: { poolsMulti: EvidenceResponse; liquidityEvents: EvidenceResponse };
  note: string;
};

export function evidenceParts(a: { poolsSha: string; eventsSha: string; pool: string; priceUsd: number; reserveUsd: number; observedTs: number }): string[] {
  return [
    `pools/multi sha256 ${a.poolsSha}`,
    `liquidity_events sha256 ${a.eventsSha}`,
    `pool ${a.pool} price_usd ${a.priceUsd} reserve_usd ${a.reserveUsd} observed ${a.observedTs}`,
  ];
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** Re-check a bundle offline. Returns a list of problems (empty = consistent). */
export function checkEvidence(b: EvidenceBundle): string[] {
  const errs: string[] = [];
  const { poolsMulti: pm, liquidityEvents: le } = b.responses;
  if (sha(pm.text) !== pm.sha256) errs.push("pools/multi body does not match its sha256");
  if (sha(le.text) !== le.sha256) errs.push("liquidity_events body does not match its sha256");
  const parts = evidenceParts({ poolsSha: pm.sha256, eventsSha: le.sha256, pool: b.pool, priceUsd: b.priceUsd, reserveUsd: b.reserveUsd, observedTs: b.observedTs });
  if (parts.join("\n") !== b.parts.join("\n")) errs.push("parts do not match the bundle's own fields");
  if (evidenceHash(parts).toString("hex") !== b.evidenceHash) errs.push("evidence hash does not match the parts");
  // The attested price and reserve must be what CoinGecko returned for this pool.
  let row;
  try {
    row = parsePools(JSON.parse(pm.text)).find((r) => r.address === b.pool);
  } catch {
    errs.push("pools/multi body is not JSON");
  }
  if (!row) errs.push("pool not found in the pools/multi body");
  else {
    if (row.priceUsd !== b.priceUsd) errs.push("attested price differs from the CoinGecko body");
    if (row.reserveUsd !== b.reserveUsd) errs.push("attested reserve differs from the CoinGecko body");
  }
  return errs;
}
