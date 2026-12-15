"use client";
// Step 1: pick a pool. Shows live price, reserve, liquidity events and the guard
// signals a new bid would start from.
import { useState } from "react";
import { useApiLog } from "./ApiLog";
import type { GuardSignals, LiquidityEvent, PoolSnapshot } from "@/lib/types";

export type PoolInfo = { pool: PoolSnapshot; events: LiquidityEvent[]; eventCount: number; signals: GuardSignals; guardable: boolean };
type Suggest = { address: string; name: string; dex: string; reserveUsd: number };

export const usd = (n: number) =>
  n === 0 ? "$0" : n >= 1000 ? `$${Math.round(n).toLocaleString()}` : n >= 1 ? `$${n.toFixed(2)}` : `$${n.toPrecision(4)}`;

export default function PoolLookup({ onPool }: { onPool: (p: PoolInfo | null) => void }) {
  const { add } = useApiLog();
  const [address, setAddress] = useState("");
  const [info, setInfo] = useState<PoolInfo | null>(null);
  const [suggest, setSuggest] = useState<Suggest[]>([]);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  async function lookup(addr = address) {
    setLoading(true);
    setErr("");
    try {
      const r = await fetch(`/api/pool?address=${encodeURIComponent(addr.trim())}`);
      const j = await r.json();
      add(`Pool lookup ${addr.slice(0, 6)}…`, j.calls);
      if (j.error) throw new Error(j.error);
      setInfo(j);
      onPool(j);
    } catch (e) {
      setErr((e as Error).message);
      setInfo(null);
      onPool(null);
    } finally {
      setLoading(false);
    }
  }

  async function findPools() {
    const j = await (await fetch("/api/pools")).json();
    add("Find guardable pools", j.calls);
    if (j.error) setErr(j.error);
    else setSuggest(j.pools);
  }

  const s = info?.signals;
  return (
    <div className="card">
      <h2>1. Pick a pool</h2>
      <div className="row">
        <input placeholder="Solana pool address (PumpSwap or Meteora DAMM v2)" value={address} onChange={(e) => setAddress(e.target.value)} />
        <button onClick={() => lookup()} disabled={loading || !address}>{loading ? "Loading…" : "Check pool"}</button>
      </div>
      <button className="link" onClick={findPools}>Suggest live pools</button>
      {suggest.length > 0 && (
        <div className="chips">
          {suggest.map((p) => (
            <button key={p.address} className="chip" onClick={() => { setAddress(p.address); lookup(p.address); }}>
              {p.name} <span className="muted">{p.dex} · {usd(p.reserveUsd)}</span>
            </button>
          ))}
        </div>
      )}
      {err && <p className="warn">{err}</p>}
      {info && s && (
        <div className="pool">
          <div><b>{info.pool.name}</b> <span className="muted">({info.pool.dex})</span>{!info.guardable && <span className="badge tripped">not guardable</span>}</div>
          <div className="grid3">
            <div><span className="muted small">Price</span><br />{usd(info.pool.priceUsd)}</div>
            <div><span className="muted small">Reserve</span><br />{usd(info.pool.reserveUsd)}</div>
            <div><span className="muted small">Liquidity removed, last hour</span><br />{usd(s.removesLastHourUsd)}</div>
          </div>
          <div className="small muted">
            {info.eventCount} liquidity events from CoinGecko (often few: the data is sparse).
            {s.lastRemove && ` Last removal: ${usd(s.lastRemove.usd)} at ${new Date(s.lastRemove.ts * 1000).toUTCString()}.`}
          </div>
        </div>
      )}
    </div>
  );
}
