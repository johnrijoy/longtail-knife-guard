import { NextResponse } from "next/server";
import { CoinGecko, callLog, callsSince, parsePools, DEX_IDS } from "@/lib/cg";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/pools: a few live, guardable pools (PumpSwap, Meteora DAMM v2) to try.
export async function GET() {
  const start = callLog.length;
  try {
    const cg = new CoinGecko();
    const out = [];
    for (const dex of [DEX_IDS.pumpswap, DEX_IDS.meteoraDammV2]) {
      const pools = parsePools((await cg.dexPools("solana", dex)).body)
        .filter((p) => p.reserveUsd >= 10_000)
        .slice(0, 4)
        .map((p) => ({ address: p.address, name: p.name, dex: p.dex, reserveUsd: Math.round(p.reserveUsd) }));
      out.push(...pools);
    }
    return NextResponse.json({ pools: out, calls: callsSince(callLog, start) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message, calls: callsSince(callLog, start) }, { status: 500 });
  }
}
