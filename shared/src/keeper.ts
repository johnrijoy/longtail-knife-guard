// One keeper pass: read open bids, fetch live CoinGecko data for their pools,
// compute guard signals, decide, and send keeper_fill / guard_refund through an
// Executor. Today the executor is the mock order book; after deploy it is the
// Anchor client (same interface).
import { CoinGecko, evidenceHash } from "./coingecko";
import { parseEvents, parsePools, type LiquidityEvent, type PoolSnapshot } from "./parse";
import { computeSignals, type GuardSignals } from "./signals";
import { decide } from "./decide";
import { evidenceParts, type EvidenceBundle, type EvidenceResponse } from "./evidence";
import { withBook, loadBook, MOCK_KEEPER, KgError, type MockBid, type Snapshot, type LastCheck } from "./mockbook";

export interface Executor {
  readonly name: string;
  listOpen(): Promise<MockBid[]>;
  fill(id: number, snap: Snapshot): Promise<string>;
  refund(id: number, snap: Snapshot): Promise<string>;
  recordCheck(id: number, check: LastCheck): Promise<void>;
  /** Optional: keep the raw CoinGecko bodies behind a fill or refund (see evidence.ts). */
  saveEvidence?(id: number, ev: EvidenceBundle): Promise<void>;
}

/** Executor backed by the JSON-file mock order book (.data/mock-book.json). */
export class MockExecutor implements Executor {
  readonly name = "mock order book";
  constructor(private path: string, private signer = MOCK_KEEPER) {}
  async listOpen() {
    return loadBook(this.path).open();
  }
  async fill(id: number, snap: Snapshot) {
    withBook(this.path, (b) => b.keeperFill(this.signer, id, snap));
    return `mock:keeper_fill:${id}:${snap.evidenceHash.slice(0, 12)}`;
  }
  async refund(id: number, snap: Snapshot) {
    withBook(this.path, (b) => b.guardRefund(this.signer, id, snap));
    return `mock:guard_refund:${id}:${snap.evidenceHash.slice(0, 12)}`;
  }
  async recordCheck(id: number, check: LastCheck) {
    withBook(this.path, (b) => {
      b.get(id).lastCheck = check;
    });
  }
}

export type TickReport = {
  bid: number;
  pool: string;
  action: "refund" | "fill" | "wait" | "error";
  reason: string;
  signals?: GuardSignals;
  evidenceHash?: string;
  tx?: string;
};

export async function keeperTick(cg: CoinGecko, ex: Executor, nowSec = Math.floor(Date.now() / 1000)): Promise<TickReport[]> {
  const open = await ex.listOpen();
  if (open.length === 0) return [];
  const pools = [...new Set(open.map((b) => b.pool))];

  const snaps = new Map<string, { snap: PoolSnapshot; sha: string; resp: EvidenceResponse }>();
  for (let i = 0; i < pools.length; i += 30) {
    const r = await cg.poolsMulti("solana", pools.slice(i, i + 30), 0);
    const resp = { path: poolsPath(pools.slice(i, i + 30)), sha256: r.sha256, text: r.text };
    for (const p of parsePools(r.body)) snaps.set(p.address, { snap: p, sha: r.sha256, resp });
  }
  const events = new Map<string, { list: LiquidityEvent[]; sha: string; resp?: EvidenceResponse }>();
  for (const pool of pools) {
    const r = await cg.liquidityEvents("solana", pool, undefined, 0);
    events.set(pool, { list: parseEvents(r.body), sha: r.sha256, resp: { path: `/onchain/networks/solana/pools/${pool}/liquidity_events`, sha256: r.sha256, text: r.text } });
  }

  const out: TickReport[] = [];
  for (const b of open) {
    const s = snaps.get(b.pool);
    if (!s || !Number.isFinite(s.snap.reserveUsd) || !Number.isFinite(s.snap.priceUsd)) {
      out.push({ bid: b.id, pool: b.pool, action: "error", reason: "no pool data from CoinGecko this poll" });
      continue;
    }
    const ev = events.get(b.pool) ?? { list: [], sha: "" };
    const signals = computeSignals(b, s.snap, ev.list, nowSec);
    const d = decide({ ...b, bid: String(b.id) }, s.snap.priceUsd, s.snap.reserveUsd);
    const parts = evidenceParts({ poolsSha: s.sha, eventsSha: ev.sha, pool: b.pool, priceUsd: s.snap.priceUsd, reserveUsd: s.snap.reserveUsd, observedTs: nowSec });
    const hash = evidenceHash(parts).toString("hex");
    const snap: Snapshot = { priceUsd: s.snap.priceUsd, reserveUsd: s.snap.reserveUsd, observedTs: nowSec, evidenceHash: hash };
    let tx: string | undefined;
    let action: TickReport["action"] = d.action;
    let reason = d.reason;
    try {
      if (d.action === "refund") tx = await ex.refund(b.id, snap);
      else if (d.action === "fill") tx = await ex.fill(b.id, snap);
    } catch (e) {
      action = "error";
      reason = e instanceof KgError ? `program refused: ${e.message}` : String(e);
    }
    if (tx && ev.resp && ex.saveEvidence && (action === "refund" || action === "fill")) {
      const bundle: EvidenceBundle = {
        version: 1,
        network: ex.name.includes("devnet") ? "devnet" : "mock",
        action,
        tx,
        bidAccount: (b as { account?: string }).account,
        pool: b.pool,
        priceUsd: s.snap.priceUsd,
        reserveUsd: s.snap.reserveUsd,
        observedTs: nowSec,
        parts,
        evidenceHash: hash,
        responses: { poolsMulti: s.resp, liquidityEvents: ev.resp },
        note: "Raw CoinGecko API responses behind this keeper decision. Data by CoinGecko (https://www.coingecko.com/en/api). Check: npm run verify-evidence -w keeper -- <this file>",
      };
      try {
        await ex.saveEvidence(b.id, bundle);
      } catch (e) {
        reason += ` (evidence not saved: ${String(e)})`;
      }
    }
    await ex.recordCheck(b.id, { at: nowSec, priceUsd: s.snap.priceUsd, reserveUsd: s.snap.reserveUsd, level: signals.level, reasons: signals.reasons, action });
    out.push({ bid: b.id, pool: b.pool, action, reason, signals, evidenceHash: hash, tx });
  }
  return out;
}

const poolsPath = (addrs: string[]) => `/onchain/networks/solana/pools/multi/${addrs.join(",")}`;
