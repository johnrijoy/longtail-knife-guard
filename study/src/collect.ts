// Collects the study inputs from CoinGecko exactly as the frozen protocol says,
// and caches them (trimmed) in study/data/ so the study can be re-run without an
// API key. Usage: npm run collect -w study   (add -- --v1 for the v1 protocol)
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CoinGecko, callLog, setCallLogLimit, parsePools, parseEvents, parseOhlcv, nextCursor, GUARDABLE_DEXES, type LiquidityEvent, type MiniCandle } from "@kg/shared";
import { VERSIONS, STUDY_DIR, placements } from "./protocol";
import { checkFreeze } from "./freeze";
import { saveDataset, type PoolRecord } from "./dataset";

const HOUR = 3600;
const PAGES = 10;
const EVENT_PAGES = 10;

const sig = (x: number) => Number(x.toPrecision(6));

async function allEvents(cg: CoinGecko, pool: string): Promise<{ events: LiquidityEvent[]; truncated: boolean }> {
  const events: LiquidityEvent[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < EVENT_PAGES; page++) {
    const r = await cg.liquidityEvents("solana", pool, cursor, 0);
    if (r.status !== 200) throw new Error(`liquidity_events ${pool} -> ${r.status}`);
    events.push(...parseEvents(r.body));
    const next = nextCursor(r.body);
    if (!next) return { events: dedupe(events), truncated: false };
    cursor = next;
  }
  return { events: dedupe(events), truncated: true };
}

function dedupe(evs: LiquidityEvent[]) {
  const seen = new Set<string>();
  return evs
    .filter((e) => {
      const k = `${e.txHash}|${e.kind}|${e.usd}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => a.ts - b.ts);
}

async function candlesBetween(cg: CoinGecko, pool: string, start: number, end: number): Promise<MiniCandle[]> {
  const out = new Map<number, MiniCandle>();
  let before = end;
  for (let i = 0; i < 10; i++) {
    const r = await cg.ohlcv("solana", pool, "minute", { limit: 1000, aggregate: 1, before }, 0);
    if (r.status !== 200) break;
    const cs = parseOhlcv(r.body);
    if (cs.length === 0) break;
    for (const c of cs) if (c.t >= start && c.t <= end) out.set(c.t, [c.t, sig(c.l), sig(c.c)]);
    const oldest = cs[0].t;
    if (oldest <= start || oldest >= before) break;
    before = oldest;
  }
  return [...out.values()].sort((a, b) => a[0] - b[0]);
}

async function main() {
  const v = process.argv.includes("--v1") ? VERSIONS.v1 : process.argv.includes("--v3") ? VERSIONS.v3 : VERSIONS.v2;
  const MIN_CREATED = v.minCreated;
  const hash = checkFreeze(v);
  setCallLogLimit(Number.MAX_SAFE_INTEGER);
  const cg = new CoinGecko();
  const runTime = Math.floor(Date.now() / 1000);
  const counts: Record<string, number> = {};
  const bump = (k: string) => (counts[k] = (counts[k] ?? 0) + 1);
  const pools: PoolRecord[] = [];

  for (const dex of GUARDABLE_DEXES) {
    const listed = new Map<string, ReturnType<typeof parsePools>[number]>();
    for (let page = 1; page <= PAGES; page++) {
      const r = await cg.dexPools("solana", dex, page, 0);
      const ps = parsePools(r.body);
      if (r.status !== 200 || ps.length === 0) break;
      for (const p of ps) listed.set(p.address, p);
    }
    if (v.id === "v3") {
      // v3: add every pool seen in the forward snapshots, then refresh all of them
      // so reserve_in_usd is "now" for every pool (reserve reconstruction anchor).
      const dir = resolve(STUDY_DIR, "data", "v3-listings");
      const fromSnapshots = existsSync(dir)
        ? readdirSync(dir).flatMap((f) => JSON.parse(readFileSync(resolve(dir, f), "utf8")).pools as { address: string; dex: string }[])
        : [];
      const extra = [...new Set(fromSnapshots.filter((p) => p.dex === dex && !listed.has(p.address)).map((p) => p.address))];
      counts[`${dex}:from_snapshots_only`] = extra.length;
      const all = [...listed.keys(), ...extra];
      for (let i = 0; i < all.length; i += 30) {
        const r = await cg.poolsMulti("solana", all.slice(i, i + 30), 0);
        for (const p of parsePools(r.body)) listed.set(p.address, p);
      }
    }
    counts[`${dex}:listed`] = listed.size;
    const kept: PoolRecord[] = [];
    for (const p of [...listed.values()].sort((a, b) => (a.address < b.address ? -1 : 1))) {
      const created = p.createdAt ? Math.floor(Date.parse(p.createdAt) / 1000) : NaN;
      if (!Number.isFinite(created) || created < MIN_CREATED) { bump(`${dex}:created_before_min`); continue; }
      if (placements(v, created, runTime).length === 0) { bump(`${dex}:pool_too_new_for_horizon`); continue; }
      const { events, truncated } = await allEvents(cg, p.address);
      if (truncated) { bump(`${dex}:events_truncated_at_10_pages`); continue; }
      if (!events.some((e) => e.kind === "remove")) { bump(`${dex}:no_remove_events`); continue; }
      kept.push({ pool: p.address, dex, name: p.name, createdAt: created, reserveNowUsd: p.reserveUsd, events, candles: [] });
    }
    counts[`${dex}:eligible`] = kept.length;
    for (const rec of kept.slice(0, v.perDex)) {
      const ps = placements(v, rec.createdAt, runTime);
      const start = ps[0].tPlace - HOUR;
      const end = Math.min(runTime, ps[ps.length - 1].tPlace + v.maxWindowSec + 7 * HOUR);
      rec.candles = await candlesBetween(cg, rec.pool, start, end);
      pools.push(rec);
      process.stdout.write(".");
    }
    counts[`${dex}:sampled`] = Math.min(kept.length, v.perDex);
    console.log(`\n${dex}: listed ${listed.size}, eligible ${kept.length}`);
  }

  saveDataset(v, {
    protocolSha256: hash,
    runTime,
    collectedAt: new Date(runTime * 1000).toISOString(),
    counts,
    pools,
    calls: callLog.map(({ path, status, sha256 }) => ({ path, status, sha256 })),
  });
  console.log(`[${v.memo}] saved ${pools.length} pools, ${callLog.length} API calls logged. Counts:`, counts);
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
