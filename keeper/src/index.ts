// Keeper loop. Polls CoinGecko for every pool with an open bid, computes guard
// signals, and sends keeper_fill / guard_refund. Until the program is on devnet
// the executor is the mock order book in .data/mock-book.json (shared with the UI).
//   npm run keeper          loop every pollSeconds (mock order book)
//   npm run keeper:once     one pass
//   npm run keeper:devnet   loop against the deployed program on devnet (keeper key from KEEPER_KEYPAIR_PATH)
//   npm run demo -w keeper  seed a demo bid on a live pool
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { AnchorExecutor, loadKeypair, keeperKeypairPath, explorerTx } from "@kg/shared";
import { CoinGecko, MockExecutor, keeperTick, type Executor, dataDir, parsePool, parseEvents, computeSignals, DEFAULT_GUARD } from "@kg/shared";

type Watchlist = { network: string; pollSeconds: number; pools: string[] };

function loadWatchlist(): Watchlist {
  const p = existsSync("watchlist.json") ? "watchlist.json" : "watchlist.example.json";
  return JSON.parse(readFileSync(p, "utf8"));
}

const BOOK_PATH = resolve(dataDir(), "mock-book.json");

const DEVNET = process.argv.includes("--devnet");

async function pollOnce(cg: CoinGecko, wl: Watchlist, ex: Executor) {
  const reports = await keeperTick(cg, ex);
  if (reports.length === 0) console.log(`[${new Date().toISOString()}] no open bids (${ex.name})`);
  for (const r of reports) {
    console.log(
      JSON.stringify({
        at: new Date().toISOString(),
        bid: r.bid,
        pool: r.pool,
        action: r.action,
        reason: r.reason,
        level: r.signals?.level,
        reserve_usd: r.signals?.reserveNowUsd,
        price_usd: r.signals?.priceNowUsd,
        evidence: r.evidenceHash?.slice(0, 16),
        tx: r.tx && DEVNET ? explorerTx(r.tx) : r.tx,
        account: ex instanceof AnchorExecutor ? ex.accountOf(r.bid) : undefined,
      }),
    );
  }
  // Watchlist pools without bids: report their signals only.
  const now = Math.floor(Date.now() / 1000);
  for (const addr of wl.pools.filter((p) => !p.startsWith("REPLACE"))) {
    const snap = parsePool((await cg.pool(wl.network, addr)).body);
    if (!snap) continue;
    const ev = parseEvents((await cg.liquidityEvents(wl.network, addr)).body);
    const ref = { reserveAtPlaceUsd: snap.reserveUsd, priceAtPlaceUsd: snap.priceUsd, ...DEFAULT_GUARD };
    const s = computeSignals(ref, snap, ev, now);
    console.log(JSON.stringify({ watch: addr, name: snap.name, reserve_usd: Math.round(snap.reserveUsd), removes_last_hour_usd: Math.round(s.removesLastHourUsd), events: ev.length }));
  }
}

async function main() {
  const cg = new CoinGecko();
  const wl = loadWatchlist();
  const ex: Executor = DEVNET ? new AnchorExecutor(loadKeypair(keeperKeypairPath())) : new MockExecutor(BOOK_PATH);
  console.log(`keeper executor: ${ex.name}`);
  await pollOnce(cg, wl, ex);
  if (process.argv.includes("--once")) return;
  setInterval(() => pollOnce(cg, wl, ex).catch((e) => console.error(e)), wl.pollSeconds * 1000);
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
