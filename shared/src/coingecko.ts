// CoinGecko client. SERVER-SIDE ONLY: the key is read from .env and sent only
// to the CoinGecko API. Endpoint paths were checked with the Analyst key on
// 2026-12-10 and 2026-12-11.
import { createHash } from "node:crypto";
import { loadEnv } from "./env";

export const DEX_IDS = { pumpswap: "pumpswap", meteoraDammV2: "meteora-damm-v2" } as const;
export const GUARDABLE_DEXES: string[] = [DEX_IDS.pumpswap, DEX_IDS.meteoraDammV2];

/** One API call, as shown by the UI's "Show the API" toggle. */
export type CgCall = { path: string; status: number; at: string; sha256: string; ms: number; cached: boolean };

/** Every call (and cache hit) is logged so the UI can list it. Key never logged. */
export const callLog: CgCall[] = [];

type CacheEntry = { at: number; status: number; text: string; sha256: string };
const memCache = new Map<string, CacheEntry>();

/** Default cache lifetimes. Pool snapshots change fast; events and candles less so. */
export const TTL = { pool: 30_000, events: 60_000, ohlcv: 300_000, list: 300_000 } as const;

export class CoinGecko {
  private base: string;
  private key: string;
  private minGapMs: number;
  private lastCall = 0;

  constructor(opts?: { base?: string; key?: string; minGapMs?: number }) {
    loadEnv();
    this.base = opts?.base ?? process.env.COINGECKO_API_BASE ?? "https://pro-api.coingecko.com/api/v3";
    this.key = opts?.key ?? process.env.COINGECKO_API_KEY ?? "";
    // Analyst plan: 500 calls/min. 150 ms between calls stays well under it.
    this.minGapMs = opts?.minGapMs ?? 150;
    if (!this.key) throw new Error("COINGECKO_API_KEY is not set (server-side .env).");
  }

  /** GET with an in-memory cache (ttlMs = 0 disables it) and one retry on 429. */
  async get<T = unknown>(path: string, ttlMs = 0): Promise<{ status: number; body: T; sha256: string; cached: boolean; text: string }> {
    const hit = ttlMs > 0 ? memCache.get(path) : undefined;
    if (hit && Date.now() - hit.at < ttlMs) {
      log({ path, status: hit.status, at: new Date().toISOString(), sha256: hit.sha256, ms: 0, cached: true });
      return { status: hit.status, body: safeJson<T>(hit.text), sha256: hit.sha256, cached: true, text: hit.text };
    }
    const t0 = Date.now();
    let res: Response | undefined;
    for (let attempt = 0; attempt < 3; attempt++) {
      const wait = this.lastCall + this.minGapMs - Date.now();
      if (wait > 0) await sleep(wait);
      this.lastCall = Date.now();
      res = await fetch(this.base + path, { headers: { "x-cg-pro-api-key": this.key, accept: "application/json" } });
      if (res.status !== 429) break;
      await sleep(5_000 * (attempt + 1));
    }
    const text = await res!.text();
    const sha256 = createHash("sha256").update(text).digest("hex");
    log({ path, status: res!.status, at: new Date().toISOString(), sha256, ms: Date.now() - t0, cached: false });
    if (ttlMs > 0 && res!.ok) memCache.set(path, { at: Date.now(), status: res!.status, text, sha256 });
    return { status: res!.status, body: safeJson<T>(text), sha256, cached: false, text };
  }

  /** Pool snapshot: price, reserve_in_usd, pool_created_at. */
  pool(network: string, address: string, ttlMs: number = TTL.pool) {
    return this.get(`/onchain/networks/${network}/pools/${address}`, ttlMs);
  }
  /** Up to 30 pools in one call (keeper polling). */
  poolsMulti(network: string, addresses: string[], ttlMs: number = TTL.pool) {
    return this.get(`/onchain/networks/${network}/pools/multi/${addresses.join(",")}`, ttlMs);
  }
  /** Add/remove liquidity events. Only PumpSwap and Meteora DAMM v2; sparse (many pools have 0). */
  liquidityEvents(network: string, address: string, cursor?: string, ttlMs: number = TTL.events) {
    const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
    return this.get(`/onchain/networks/${network}/pools/${address}/liquidity_events${q}`, ttlMs);
  }
  ohlcv(
    network: string,
    address: string,
    timeframe: "minute" | "hour" | "day",
    opts: { limit?: number; before?: number; aggregate?: number } = {},
    ttlMs: number = TTL.ohlcv,
  ) {
    const q = new URLSearchParams({ limit: String(opts.limit ?? 200), aggregate: String(opts.aggregate ?? 1) });
    if (opts.before) q.set("before_timestamp", String(opts.before));
    return this.get(`/onchain/networks/${network}/pools/${address}/ohlcv/${timeframe}?${q}`, ttlMs);
  }
  /** Pools on one DEX, e.g. DEX_IDS.pumpswap. */
  dexPools(network: string, dex: string, page = 1, ttlMs: number = TTL.list) {
    return this.get(`/onchain/networks/${network}/dexes/${dex}/pools?page=${page}`, ttlMs);
  }
}

let callLogLimit = 500;
/** Long-running servers keep the last 500 calls; the study collector keeps them all. */
export function setCallLogLimit(n: number) {
  callLogLimit = n;
}

function log(c: CgCall) {
  callLog.push(c);
  if (callLog.length > callLogLimit) callLog.shift();
}

function safeJson<T>(text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as unknown as T;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Hash of the evidence behind a keeper decision (goes on-chain as evidence_hash). */
export function evidenceHash(parts: string[]): Buffer {
  return createHash("sha256").update(parts.join("\n")).digest();
}
