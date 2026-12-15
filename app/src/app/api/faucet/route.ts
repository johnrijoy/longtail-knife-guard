import { NextResponse } from "next/server";
import { faucet, parseOwner } from "@/lib/chain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/faucet { owner } -> 100 valueless test USDC (and 0.01 devnet SOL for rent if the wallet is empty).
// Devnet only. One request per wallet every 10 minutes, a few per IP per hour, and the SOL drip stops at a reserve floor.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const owner = parseOwner(body.owner);
  if (!owner) return NextResponse.json({ error: "invalid wallet address" }, { status: 400 });
  try {
    const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
    return NextResponse.json({ ok: true, ...(await faucet(owner, ip)) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
