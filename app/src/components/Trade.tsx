"use client";
// The guarded-bid flow on DEVNET: a burner wallet kept in this browser, the
// test-USDC faucet, pick a pool, set the guard, place (signed here), watch
// status, run the keeper. Server routes build transactions; only this browser signs.
import { useCallback, useEffect, useState } from "react";
import { Keypair, Transaction } from "@solana/web3.js";
import PoolLookup, { usd, type PoolInfo } from "./PoolLookup";
import { useApiLog } from "./ApiLog";
import type { UiBid } from "@/lib/types";

type Report = { bid: string; action: string; reason: string; evidenceHash?: string; tx?: string };

const explorer = (kind: "tx" | "address", id: string) => `https://explorer.solana.com/${kind}/${id}?cluster=devnet`;
const CLOSE_LABEL: Record<string, string> = { refunded: "guard_refund", filled: "keeper_fill", cancelled: "cancel", open: "tx" };
const short = (s: string) => `${s.slice(0, 4)}…${s.slice(-4)}`;
const b64ToBytes = (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
const bytesToB64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));

/** Devnet-only burner key, stored in this browser. It holds valueless test tokens only. */
function loadBurner(): Keypair {
  const saved = localStorage.getItem("kg-burner");
  if (saved) {
    try {
      return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(saved)));
    } catch {
      /* fall through: make a new one */
    }
  }
  const kp = Keypair.generate();
  localStorage.setItem("kg-burner", JSON.stringify(Array.from(kp.secretKey)));
  return kp;
}

export default function Trade() {
  const { add } = useApiLog();
  const [wallet, setWallet] = useState<Keypair | null>(null);
  const [sol, setSol] = useState(0);
  const [usdcMicro, setUsdcMicro] = useState(0);
  const [bids, setBids] = useState<UiBid[]>([]);
  const [pool, setPool] = useState<PoolInfo | null>(null);
  const [form, setForm] = useState({ usdc: 25, discountPct: 20, maxDropPct: 50, minPriceDropPct: 10, floorUsd: 1000 });
  const [msg, setMsg] = useState<{ ok: boolean; text: string; tx?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [reports, setReports] = useState<Report[]>([]);
  const [auto, setAuto] = useState(false);
  const owner = wallet?.publicKey.toBase58() ?? "";

  useEffect(() => setWallet(loadBurner()), []);

  const refresh = useCallback(async () => {
    if (!owner) return;
    const j = await (await fetch(`/api/bids?owner=${owner}`)).json();
    if (j.error) return;
    setSol(j.sol);
    setUsdcMicro(j.usdcMicro);
    setBids(j.bids);
  }, [owner]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 20_000);
    return () => clearInterval(t);
  }, [refresh]);

  async function json(url: string, body: object) {
    return (await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  }

  /** Ask the server to build a transaction, sign it here, and relay it. */
  async function signAndSend(build: object, label: string, done: (sig: string, built: any) => string) {
    if (!wallet) return;
    setBusy(true);
    setMsg(null);
    try {
      const built = await json("/api/bids", { owner, ...build });
      add(label, built.calls);
      if (built.error) return setMsg({ ok: false, text: built.error });
      const tx = Transaction.from(b64ToBytes(built.tx));
      tx.partialSign(wallet);
      const sent = await json("/api/tx", { tx: bytesToB64(tx.serialize()) });
      if (sent.error) return setMsg({ ok: false, text: sent.error });
      setMsg({ ok: true, text: done(sent.sig, built), tx: sent.sig });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
      refresh();
    }
  }

  async function getFaucet() {
    setBusy(true);
    setMsg(null);
    try {
      const j = await json("/api/faucet", { owner });
      if (j.error) setMsg({ ok: false, text: j.error });
      else setMsg({ ok: true, text: `Faucet: ${j.usdc} test USDC${j.sol ? ` and ${j.sol} devnet SOL for rent` : ""}.`, tx: j.sig });
    } finally {
      setBusy(false);
      refresh();
    }
  }

  const runKeeper = useCallback(async () => {
    setBusy(true);
    try {
      const j = await (await fetch("/api/keeper/tick", { method: "POST" })).json();
      add("Keeper pass (all open bids on devnet)", j.calls);
      if (j.error) setMsg({ ok: false, text: j.error });
      else if (j.note) setMsg({ ok: true, text: `Keeper: ${j.note}.` });
      else setReports(j.reports);
    } finally {
      setBusy(false);
      refresh();
    }
  }, [add, refresh]);

  useEffect(() => {
    if (!auto) return;
    const t = setInterval(runKeeper, 60_000);
    return () => clearInterval(t);
  }, [auto, runKeeper]);

  const place = () =>
    pool &&
    signAndSend({ action: "place", pool: pool.pool.address, ...form }, `Place bid on ${pool.pool.name}`, (_sig, b) => `Bid ${b.bidId} placed on devnet: ${form.usdc} test USDC escrowed at ${usd(b.bidPriceUsd)}.`);

  const bidPrice = pool ? pool.pool.priceUsd * (1 - form.discountPct / 100) : 0;
  const tripReserve = pool ? pool.pool.reserveUsd * (1 - form.maxDropPct / 100) : 0;
  const tripPrice = pool ? pool.pool.priceUsd * (1 - form.minPriceDropPct / 100) : 0;
  const num = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: Number(e.target.value) });
  const escrowed = bids.filter((b) => b.status === "open").reduce((s, b) => s + b.usdcAmount, 0);

  const open = bids.filter((b) => b.status === "open");
  const level = open.some((b) => b.lastCheck?.level === "tripped") ? "tripped" : open.some((b) => b.lastCheck?.level === "watch") ? "watch" : open.length ? "ok" : "idle";
  const LEVEL_TEXT: Record<string, string> = { ok: "GUARD OK", watch: "WATCHING", tripped: "TRIPPED", idle: "NO BIDS" };
  const refundedN = bids.filter((b) => b.status === "refunded").length;

  return (
    <>
      <div className="board">
        <div className={`guardstat ${level}`}>
          <span className="dot" />
          <div>
            <div className="k">Guard status</div>
            <div className="v">{LEVEL_TEXT[level]}</div>
          </div>
        </div>
        <div><div className="k">Open bids</div><div className="v">{open.length}</div></div>
        <div><div className="k">In escrow</div><div className="v">{(escrowed / 1e6).toFixed(0)} <span className="small muted">USDC</span></div></div>
        <div><div className="k">Refunded</div><div className="v">{refundedN}</div></div>
      </div>

      <div className="steps">
        <div className="card">
          <h2><span className="n">01</span>Wallet</h2>
          <div className="bal">{(usdcMicro / 1e6).toFixed(2)} <small>test USDC</small></div>
          <div className="small muted mono">{sol.toFixed(4)} devnet SOL</div>
          <div className="row center wrap" style={{ marginTop: 12 }}>
            <div className="grow wallet-line">
              {owner ? <a href={explorer("address", owner)} target="_blank" rel="noreferrer">{short(owner)}</a> : "…"}
              <span className="small muted"> · burner wallet</span>
            </div>
            <button onClick={getFaucet} disabled={busy || !owner}>Get 100 test USDC</button>
          </div>
        </div>
        <PoolLookup onPool={setPool} />
      </div>

      {pool && (
        <div className="card">
          <h2><span className="n">03</span>Set the guard</h2>
          <div className="grid5">
            <label>Amount (USDC)<input type="number" min={1} value={form.usdc} onChange={num("usdc")} /></label>
            <label>Dip (% below)<input type="number" min={1} max={90} value={form.discountPct} onChange={num("discountPct")} /></label>
            <label>Reserve drop (%)<input type="number" min={1} max={99} value={form.maxDropPct} onChange={num("maxDropPct")} /></label>
            <label>+ price drop (%)<input type="number" min={0} max={90} value={form.minPriceDropPct} onChange={num("minPriceDropPct")} /></label>
            <label>Floor (USD)<input type="number" min={0} value={form.floorUsd} onChange={num("floorUsd")} /></label>
          </div>
          <div className="rule">
            <div className="fill"><div className="k">Fills at or below</div><div className="v">{usd(bidPrice)}</div></div>
            <div className="refund">
              <div className="k">Refund if reserve &lt;</div>
              <div className="v">{usd(tripReserve)}</div>
              {form.minPriceDropPct > 0 && <div className="small muted mono">and price &lt; {usd(tripPrice)}</div>}
            </div>
            <div className="floor"><div className="k">…or reserve &lt;</div><div className="v">{usd(form.floorUsd)}</div></div>
          </div>
          <div className="row center wrap">
            <button className="big" onClick={place} disabled={busy || !pool.guardable || usdcMicro < form.usdc * 1e6}>🛡️ Place guarded bid</button>
            <span className="small muted">
              {usdcMicro < form.usdc * 1e6 ? "Get test USDC first. " : ""}
              {form.minPriceDropPct > 0 ? "Rule v3 (default)." : "First frozen rule (lost 24 of 61 good fills in the study)."}{" "}
              <button className="link" onClick={() => setForm({ ...form, minPriceDropPct: form.minPriceDropPct > 0 ? 0 : 10 })}>
                {form.minPriceDropPct > 0 ? "use the first frozen rule" : "back to v3"}
              </button>
            </span>
          </div>
          <p className="small muted">The program stores this rule and re-checks it before any refund or fill. A refund can only go back to you.</p>
        </div>
      )}

      {msg && (
        <p className={`toast ${msg.ok ? "ok" : "warn"}`}>
          {msg.text}{" "}
          {msg.tx && (
            <a href={explorer("tx", msg.tx)} target="_blank" rel="noreferrer">
              view transaction
            </a>
          )}
        </p>
      )}

      <div className="card">
        <div className="row center wrap">
          <h2 className="grow" style={{ margin: 0 }}><span className="n">04</span>Your bids · on-chain</h2>
          <label className="toggle"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> auto 60 s</label>
          <button onClick={runKeeper} disabled={busy}>Run keeper now</button>
        </div>
        {bids.length === 0 && <p className="muted">No bids yet.</p>}
        {bids.map((b) => {
          const closed = b.status !== "open";
          const lvl = b.lastCheck?.level ?? "ok";
          const closeTx = closed && b.txs.length > 1 ? b.txs[b.txs.length - 1] : null;
          return (
            <div key={b.account} className="bid">
              <div className="row center">
                <div className="grow">
                  <span className="title">#{b.id} {b.poolName ?? short(b.pool)}</span> <span className={`badge ${b.status}`}>{b.status}</span>
                  <span className="badge">{(b.minPriceDropBps ?? 0) > 0 ? "rule v3" : "first frozen rule"}</span>
                </div>
                {b.status === "open" && (
                  <button className="ghost" onClick={() => signAndSend({ action: "cancel", bid: b.account }, `Cancel bid #${b.id}`, () => `Bid ${b.id} cancelled; test USDC returned.`)} disabled={busy}>
                    Cancel
                  </button>
                )}
              </div>
              <div className="timeline">
                <div className="st done"><span className="d" />placed<br />{(b.usdcAmount / 1e6).toFixed(0)} USDC</div>
                <div className={`bar ${b.lastCheck || closed ? "done" : ""}`} />
                <div className={`st ${b.status === "open" ? `live ${lvl}` : "done"}`}><span className="d" />guarding<br />{b.lastCheck ? `guard ${lvl}` : "waiting"}</div>
                <div className={`bar ${closed ? "done" : ""}`} />
                <div className={`st ${b.status === "refunded" ? "refund done" : b.status === "filled" ? "fill done" : ""}`}><span className="d" />{b.status === "refunded" ? "refunded" : b.status === "filled" ? "filled" : b.status === "cancelled" ? "cancelled" : "fill / refund"}<br />{b.status === "open" ? `at ${usd(b.bidPriceUsd)}` : closeTx ? <a href={explorer("tx", closeTx.sig)} target="_blank" rel="noreferrer">{short(closeTx.sig)}</a> : ""}</div>
              </div>
              <div className="small muted mono">
                bid {usd(b.bidPriceUsd)} · refund if reserve &lt; {usd((b.reserveAtPlaceUsd * (10_000 - b.maxDropBps)) / 10_000)}
                {(b.minPriceDropBps ?? 0) > 0 && <> &amp; price &lt; {usd((b.priceAtPlaceUsd * (10_000 - (b.minPriceDropBps ?? 0))) / 10_000)}</>} · floor {usd(b.floorReserveUsd)}
                {b.lastCheck && <> · last check {new Date(b.lastCheck.at * 1000).toISOString().slice(11, 19)} UTC: {usd(b.lastCheck.priceUsd)}, reserve {usd(b.lastCheck.reserveUsd)}</>}
              </div>
              {b.status === "filled" && b.fillPriceUsd !== undefined && <div className="small">Filled at {usd(b.fillPriceUsd)} (devnet: recorded at the attested price, not swapped).</div>}
              <div className="small muted">
                <a href={explorer("address", b.account)} target="_blank" rel="noreferrer">bid account</a>
                {b.txs.map((t, i) => (
                  <span key={t.sig}>
                    {" · "}
                    <a href={explorer("tx", t.sig)} target="_blank" rel="noreferrer">
                      {i === 0 ? "place" : i === b.txs.length - 1 && b.status !== "open" ? CLOSE_LABEL[b.status] : "tx"} {short(t.sig)}
                    </a>
                    {!t.ok && " (failed)"}
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {reports.length > 0 && (
        <div className="card">
          <h2>Last keeper pass</h2>
          <pre>
            {reports
              .map((r) => `${short(r.bid)} ${r.action.toUpperCase()}  ${r.reason}${r.tx ? `\n   tx ${explorer("tx", r.tx)}` : ""}${r.evidenceHash ? `\n   evidence ${r.evidenceHash.slice(0, 16)}…` : ""}`)
              .join("\n")}
          </pre>
        </div>
      )}
    </>
  );
}
