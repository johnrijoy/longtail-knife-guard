import { NextResponse } from "next/server";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { RESULTS_DIR } from "@/lib/cg";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const read = (f: string) => {
  const p = resolve(RESULTS_DIR, f);
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null;
};

// GET /api/replay            -> study summaries (v2 and v1) and the number of rug timelines
// GET /api/replay?spin=1     -> also one random rug timeline ("Spin a real rug")
// Served from study/results (cached, frozen-protocol output): no API key needed.
export async function GET(req: Request) {
  const v2 = read("summary-v2.json");
  const v1 = read("summary-v1.json");
  const v3 = read("summary-v3.json");
  const v3FirstRule = read("summary-v3-first-rule.json");
  const exploratory = read("summary-v2-exploratory-v3-rule.json");
  const timelines: any[] = read("timelines.json") ?? [];
  const url = new URL(req.url);
  const idx = url.searchParams.get("i");
  let spin = null;
  if (timelines.length && (url.searchParams.get("spin") || idx !== null)) {
    const i = idx !== null ? Math.abs(Number(idx)) % timelines.length : Math.floor(Math.random() * timelines.length);
    spin = { index: i, ...timelines[i] };
  }
  return NextResponse.json({ v2, v1, v3, v3FirstRule, exploratory, rugCount: timelines.length, spin });
}
