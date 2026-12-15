import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { CoinGecko, callLog, callsSince, parsePool, parseEvents, GUARDABLE_DEXES, DEFAULT_GUARD } from "@/lib/cg";
import { balancesOf, bidsOf, buildCancel, buildPlace, parseOwner, state } from "@/lib/chain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

// GET /api/bids?owner=<devnet pubkey> -> this wallet's on-chain bids and balances
export async function GET(req: Request) {
  const owner = parseOwner(new URL(req.url).searchParams.get("owner"));
  if (!owner) return NextResponse.json({ error: "invalid wallet address" }, { status: 400 });
  const start = callLog.length;
  try {
    const [balances, bids] = await Promise.all([balancesOf(owner), bidsOf(owner)]);
    const st = state();
    return NextResponse.json({ cluster: "devnet", programId: st.programId, ...balances, bids, calls: callsSince(callLog, start) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

// POST /api/bids { action: "place" | "cancel", owner, ... } -> an UNSIGNED transaction.
// The browser signs it with its own key and sends it back through POST /api/tx.
// Placement reads the pool's live price, reserve and liquidity events on the server.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const owner = parseOwner(body.owner);
  if (!owner) return NextResponse.json({ error: "invalid wallet address" }, { status: 400 });
  const start = callLog.length;
  try {
    if (body.action === "cancel") {
      if (!ADDRESS.test(String(body.bid ?? ""))) return NextResponse.json({ error: "invalid bid account" }, { status: 400 });
      return NextResponse.json({ ...(await buildCancel(owner, new PublicKey(body.bid))), calls: callsSince(callLog, start) });
    }
    if (body.action === "place") {
      const pool = String(body.pool ?? "");
      if (!ADDRESS.test(pool)) return NextResponse.json({ error: "invalid pool address" }, { status: 400 });
      const usdc = Number(body.usdc);
      const discountPct = Number(body.discountPct);
      const maxDropPct = Number(body.maxDropPct);
      const floorUsd = Number(body.floorUsd);
      const minPriceDropPct = body.minPriceDropPct === undefined ? DEFAULT_GUARD.minPriceDropBps / 100 : Number(body.minPriceDropPct);
      if (!(usdc > 0 && usdc <= 1000)) return NextResponse.json({ error: "amount must be 0..1000 test USDC" }, { status: 400 });
      if (!(minPriceDropPct >= 0 && minPriceDropPct < 100)) return NextResponse.json({ error: "price-drop condition must be 0..99%" }, { status: 400 });
      if (!(discountPct > 0 && discountPct < 95)) return NextResponse.json({ error: "dip must be between 0 and 95%" }, { status: 400 });
      if (!(maxDropPct > 0 && maxDropPct < 100)) return NextResponse.json({ error: "reserve drop must be 1..99%" }, { status: 400 });
      const cg = new CoinGecko();
      const snap = parsePool((await cg.pool("solana", pool, 0)).body);
      if (!snap) return NextResponse.json({ error: "pool not found on CoinGecko", calls: callsSince(callLog, start) }, { status: 404 });
      if (!GUARDABLE_DEXES.includes(snap.dex)) {
        return NextResponse.json({ error: `dex "${snap.dex}" is not guardable: liquidity events cover ${GUARDABLE_DEXES.join(" and ")} only`, calls: callsSince(callLog, start) }, { status: 400 });
      }
      if (!(floorUsd >= 0 && floorUsd < snap.reserveUsd)) return NextResponse.json({ error: "the floor must be below the current reserve", calls: callsSince(callLog, start) }, { status: 400 });
      // The pool endpoint's reserve can lag a liquidity pull by over an hour: check the events too.
      const ev = parseEvents((await cg.liquidityEvents("solana", pool, undefined, 0)).body);
      const hourAgo = Math.floor(Date.now() / 1000) - 3600;
      const removed = ev.filter((e) => e.kind === "remove" && e.ts >= hourAgo).reduce((t, e) => t + e.usd, 0);
      if (removed >= 0.5 * snap.reserveUsd) {
        return NextResponse.json(
          { error: `$${Math.round(removed).toLocaleString()} of liquidity was removed in the last hour, but CoinGecko still shows a $${Math.round(snap.reserveUsd).toLocaleString()} reserve: it is probably stale, so no bid.`, calls: callsSince(callLog, start) },
          { status: 400 },
        );
      }
      const built = await buildPlace(owner, {
        pool,
        usdc,
        bidPriceUsd: snap.priceUsd * (1 - discountPct / 100),
        priceAtPlaceUsd: snap.priceUsd,
        reserveAtPlaceUsd: snap.reserveUsd,
        floorReserveUsd: floorUsd,
        maxDropBps: Math.round(maxDropPct * 100),
        minPriceDropBps: Math.round(minPriceDropPct * 100),
      });
      return NextResponse.json({ ...built, poolName: snap.name, bidPriceUsd: snap.priceUsd * (1 - discountPct / 100), calls: callsSince(callLog, start) });
    }
    return NextResponse.json({ error: "unknown action" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message, calls: callsSince(callLog, start) }, { status: 500 });
  }
}
