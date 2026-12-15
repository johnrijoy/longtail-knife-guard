import { NextResponse } from "next/server";
import { CoinGecko, callLog, callsSince, parsePool, parseEvents, computeSignals, GUARDABLE_DEXES, DEFAULT_GUARD } from "@/lib/cg";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

// GET /api/pool?address=<solana pool address>
// Pool snapshot, its liquidity events and the guard signals a new bid would start
// from, plus the CoinGecko calls behind them. The key stays on the server.
export async function GET(req: Request) {
  const address = new URL(req.url).searchParams.get("address") ?? "";
  if (!ADDRESS.test(address)) return NextResponse.json({ error: "invalid pool address" }, { status: 400 });
  try {
    const cg = new CoinGecko();
    const start = callLog.length;
    const [p, e] = await Promise.all([cg.pool("solana", address), cg.liquidityEvents("solana", address)]);
    const pool = parsePool(p.body);
    if (!pool) return NextResponse.json({ error: `pool not found (HTTP ${p.status})`, calls: callsSince(callLog, start) }, { status: 404 });
    const events = parseEvents(e.body);
    const now = Math.floor(Date.now() / 1000);
    const signals = computeSignals(
      { reserveAtPlaceUsd: pool.reserveUsd, priceAtPlaceUsd: pool.priceUsd, ...DEFAULT_GUARD },
      pool, events, now,
    );
    return NextResponse.json({
      pool,
      events: events.slice(-20).reverse(),
      eventCount: events.length,
      signals,
      guardable: GUARDABLE_DEXES.includes(pool.dex),
      calls: callsSince(callLog, start),
    });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
