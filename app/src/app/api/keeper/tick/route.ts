import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { CoinGecko, callLog, callsSince, keeperTick, AnchorExecutor } from "@/lib/cg";
import { keeperKey } from "@/lib/chain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One keeper pass over every open bid on devnet (same code as `npm run keeper:devnet`).
// The keeper key stays on the server. It can only fill or refund, and the program
// re-checks the rule for each.
//
// GET  /api/keeper/tick  scheduled runs (a cron or GitHub Actions). Needs
//                        `Authorization: Bearer $CRON_SECRET`; refused if CRON_SECRET is unset.
// POST /api/keeper/tick  the UI's "Run keeper" button. Open, but at most one pass every
//                        MIN_GAP_MS per server instance, so it can't be used to burn API credits.
const MIN_GAP_MS = Number(process.env.KEEPER_TICK_MIN_GAP_MS ?? 20_000);
let lastRun = 0;
let running = false;

async function pass() {
  const start = callLog.length;
  const key = keeperKey();
  if (!key) return NextResponse.json({ error: "keeper key is not configured on this server (KEEPER_KEYPAIR_JSON or KEEPER_KEYPAIR_PATH)" }, { status: 500 });
  if (running) return NextResponse.json({ reports: [], calls: [], note: "a keeper pass is already running" });
  running = true;
  lastRun = Date.now();
  try {
    const ex = new AnchorExecutor(key);
    const reports = (await keeperTick(new CoinGecko(), ex)).map((r) => ({ ...r, bid: ex.accountOf(r.bid) ?? String(r.bid) }));
    return NextResponse.json({ reports, calls: callsSince(callLog, start) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message, calls: callsSince(callLog, start) }, { status: 500 });
  } finally {
    running = false;
  }
}

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return pass();
}

export async function POST() {
  const wait = lastRun + MIN_GAP_MS - Date.now();
  if (wait > 0) return NextResponse.json({ reports: [], calls: [], note: `the keeper ran ${Math.round((MIN_GAP_MS - wait) / 1000)} s ago; next pass allowed in ${Math.ceil(wait / 1000)} s` });
  return pass();
}
