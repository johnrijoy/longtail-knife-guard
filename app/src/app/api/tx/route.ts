import { NextResponse } from "next/server";
import { relay } from "@/lib/chain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/tx { tx: base64 } -> relays a transaction the browser signed (Knife Guard instructions only).
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  if (typeof body.tx !== "string" || body.tx.length > 4000) return NextResponse.json({ error: "invalid transaction" }, { status: 400 });
  try {
    return NextResponse.json({ sig: await relay(body.tx) });
  } catch (e: any) {
    const logs: string[] = e?.logs ?? e?.transactionLogs ?? [];
    const code = logs.map((l) => /Error Code: (\w+)/.exec(l)?.[1]).find(Boolean);
    return NextResponse.json({ error: code ? `program refused: ${code}` : (e as Error).message, logs: logs.slice(-6) }, { status: 400 });
  }
}
