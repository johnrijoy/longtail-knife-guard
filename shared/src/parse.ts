// Typed views of the CoinGecko onchain responses Knife Guard uses.
// Field names were checked against live responses on 2026-12-11.

export type PoolSnapshot = {
  address: string;
  name: string;
  dex: string;
  priceUsd: number;
  reserveUsd: number;
  createdAt: string | null;
  priceChangePct: { m5?: number; h1?: number; h6?: number; h24?: number };
};

export type LiquidityEvent = {
  ts: number; // unix seconds
  kind: "add" | "remove";
  usd: number;
  txHash: string;
  from: string;
};

/** [unix seconds, open, high, low, close, volume] */
export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };

const num = (x: unknown) => (x === null || x === undefined || x === "" ? NaN : Number(x));

function poolFromData(d: any): PoolSnapshot | null {
  const a = d?.attributes;
  if (!a?.address) return null;
  const pc = a.price_change_percentage ?? {};
  return {
    address: a.address,
    name: a.name ?? a.pool_name ?? a.address,
    dex: d?.relationships?.dex?.data?.id ?? a.dex_id ?? "unknown",
    priceUsd: num(a.base_token_price_usd),
    reserveUsd: num(a.reserve_in_usd),
    createdAt: a.pool_created_at ?? null,
    priceChangePct: { m5: num(pc.m5), h1: num(pc.h1), h6: num(pc.h6), h24: num(pc.h24) },
  };
}

export function parsePool(body: any): PoolSnapshot | null {
  return poolFromData(body?.data);
}

export function parsePools(body: any): PoolSnapshot[] {
  const list = Array.isArray(body?.data) ? body.data : [];
  return list.map(poolFromData).filter((p: PoolSnapshot | null): p is PoolSnapshot => p !== null);
}

export function parseEvents(body: any): LiquidityEvent[] {
  const list = Array.isArray(body?.data) ? body.data : [];
  return list
    .map((d: any) => d?.attributes)
    .filter((a: any) => a && (a.kind === "add" || a.kind === "remove"))
    .map((a: any) => ({
      ts: Math.floor(Date.parse(a.block_timestamp) / 1000),
      kind: a.kind,
      usd: num(a.volume_in_usd),
      txHash: a.tx_hash,
      from: a.tx_from_address,
    }))
    .filter((e: LiquidityEvent) => Number.isFinite(e.ts) && Number.isFinite(e.usd))
    .sort((x: LiquidityEvent, y: LiquidityEvent) => x.ts - y.ts);
}

export function nextCursor(body: any): string | null {
  return body?.meta?.next_cursor ?? null;
}

export function parseOhlcv(body: any): Candle[] {
  const list = body?.data?.attributes?.ohlcv_list;
  if (!Array.isArray(list)) return [];
  return list
    .map((r: number[]) => ({ t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] }))
    .sort((a: Candle, b: Candle) => a.t - b.t);
}
