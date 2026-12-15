"use client";
// Study results and "Spin a real rug": a random rug from the frozen sample, with
// where the bid was placed, where the guard would have refunded, and where a
// plain limit order would have filled.
import { useEffect, useState } from "react";
import { useApiLog } from "./ApiLog";
import { usd } from "./PoolLookup";

const OUTCOMES = ["caught_early", "caught_late", "missed", "rug_untouched", "false_refund", "clean"] as const;
const LABEL: Record<string, string> = {
  caught_early: "Refunded before the fill",
  caught_late: "Filled, then guard tripped (late)",
  missed: "Filled, guard never tripped",
  rug_untouched: "Rug, bid never reached",
  false_refund: "Refunded, no rug (false alarm)",
  clean: "No rug, no refund",
};

type Summary = any;
type Spin = {
  index: number; pool: string; dex: string; name: string; outcome: string; tPlace: number; bidPrice: number; refPrice: number;
  reserveAtPlace: number; fillTime: number | null; guardTime: number | null; rugStart: number | null; leadSec: number | null;
  events: { ts: number; kind: string; usd: number; txHash: string }[]; candles: [number, number, number][];
};

const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "n/a");
const fmtDur = (s: number) => (s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);

export default function Replay() {
  const { add } = useApiLog();
  const [data, setData] = useState<{ v2: Summary; v1: Summary; v3: Summary | null; v3FirstRule: Summary | null; exploratory: Summary | null; rugCount: number } | null>(null);
  const [spin, setSpin] = useState<Spin | null>(null);

  useEffect(() => {
    fetch("/api/replay").then((r) => r.json()).then((j) => {
      setData(j);
      add("Load study results (cached, frozen protocol)", []);
    });
  }, [add]);

  async function doSpin() {
    const j = await (await fetch("/api/replay?spin=1")).json();
    setSpin(j.spin);
    add("Spin a real rug (cached study data)", []);
  }

  if (!data) return <p className="muted">Loading…</p>;
  if (!data.v2) return <div className="card">No study results yet. Run <code>npm run collect -w study</code> then <code>npm run study</code>.</div>;
  const s = data.v2;

  const v = data.v3;
  return (
    <>
      {v && (
        <div className="headline">
          <div className="save">
            <div className="big">{v.baseline.knifeGuardRefundedFirst}<small> / {v.baseline.plainLimitWouldFillIntoRug}</small></div>
            <div className="lbl">rugs refunded <b>before</b> a plain limit order would have bought in</div>
          </div>
          <div className="cost">
            <div className="big">{v.goodFills ? v.goodFills.lost : "?"}<small> / {v.goodFills ? v.goodFills.wouldFill : "?"}</small></div>
            <div className="lbl">good fills lost: healthy dips refunded first (the cost)</div>
          </div>
          <div>
            <div className="big">{v.leadSeconds.median === null ? "n/a" : fmtDur(v.leadSeconds.median)}</div>
            <div className="lbl">median head start before the fill</div>
          </div>
        </div>
      )}
      {v && <p className="small muted">Rule v3, forward test: frozen in a devnet Memo before its data existed; scored only on pools created after the freeze ({v.kept} bids). Most late catches: pull and crash in the same minute.</p>}

      <div className="card">
        <div className="row center">
          <h2 className="grow">Spin a real rug</h2>
          <button className="big" onClick={doSpin} disabled={!data.rugCount}>🎰 Spin ({data.rugCount} rugs)</button>
        </div>
        {!spin && <p className="muted">A random rug from the study, with a 20% dip bid placed on it.</p>}
        {spin && <RugChart s={spin} />}
      </div>

      <details className="how">
        <summary>Full results · first frozen rule · honest limits</summary>
      <div className={`card ${data.v3 ? "" : "pending"}`}>
        <h2>Rule v3 (the app&apos;s default): forward test</h2>
        {data.v3 ? (
          <>
            <ResultsTable s={data.v3} />
            {data.v3FirstRule && (
              <p className="small">
                Same pools, first frozen rule: {lost(data.v3FirstRule)} good fills lost, refunded first in{" "}
                {data.v3FirstRule.baseline.knifeGuardRefundedFirst} / {data.v3FirstRule.baseline.plainLimitWouldFillIntoRug} rugs.
              </p>
            )}
          </>
        ) : (
          <p className="small">
            <b>Pending.</b> v3 adds one condition to the first rule: a liquidity pull counts only if the price also falls at least 10%.
            The protocol was hash-frozen on 2026-12-12 at 00:50 UTC, before any v3 data existed. It is scored only on pools created after the freeze, so it cannot be fitted to the data it is judged on.
            The final collection is due Dec 14; results appear here.
          </p>
        )}
      </div>

      <div className="card">
        <h2>First frozen rule (v1/v2): reserve drop alone</h2>
        <div className="grid3">
          <Stat big={`${s.baseline.knifeGuardRefundedFirst} / ${s.baseline.plainLimitWouldFillIntoRug}`} label="rugs a plain limit order would have filled into, that Knife Guard refunded first" />
          <Stat big={lost(s)} label="good fills lost: non-rug bids a plain limit order would have filled, refunded first" />
          <Stat big={s.leadSeconds.median === null ? "n/a" : fmtDur(s.leadSeconds.median)} label={`median lead time before the fill (n=${s.leadSeconds.n})`} />
        </div>
        <OutcomeTable s={s} />
        <p className="small warn">
          The headline problem: this rule refunded {lost(s)} bids that would have filled with no rug following. The money comes back, but that dip is never bought.
          (It tripped on {s.overall.false_refund} of {s.nonRugBids} non-rug bids in all, but most of those would never have filled anyway.)
          That is why the default rule changed (v3, above), and why we report it rather than hide it.
        </p>
        <p className="small muted">
          {s.bids} simulated bids on {s.collectionCounts["pumpswap:sampled"] ?? 0} PumpSwap and {s.collectionCounts["meteora-damm-v2:sampled"] ?? 0} Meteora DAMM v2 pools
          ({s.kept} kept; excluded: {Object.entries(s.excluded).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}). Median observation window {s.medianWindowHours} h.
          Data collected {s.dataCollectedAt} with {s.apiCalls} CoinGecko calls.
        </p>
        <p className="small muted">Protocol hash <code>{s.protocolSha256.slice(0, 16)}…</code>, frozen before any result was computed (study/FREEZE.md).
          {data.v1 && ` The original v1 protocol found only ${data.v1.kept} usable bids, so v2 (disclosed amendment, also frozen before results) is the headline.`}</p>
      </div>

      {data.exploratory && (
        <div className="card">
          <h2>Exploratory only: the v3 rule on the v2 data</h2>
          <p className="small muted">
            Post-hoc: v3 was written after these results were seen, so this is <b>not evidence</b>. It is shown only to set expectations.
            Good fills lost {lost(data.exploratory)} (vs {lost(s)}); refunded first in{" "}
            {data.exploratory.baseline.knifeGuardRefundedFirst} / {data.exploratory.baseline.plainLimitWouldFillIntoRug} rugs. Young memecoin pools often fall
            10% or more anyway, so the price condition removes only part of the false alarms.
          </p>
        </div>
      )}

      <div className="card">
        <h2>Honest limits</h2>
        <ul className="small">
          <li>The keeper is trusted for the price and reserve it attests (no oracle). A refund can only go to you; a fill sends the escrow to the treasury. The program re-checks the rule for both, and each decision stores an evidence hash anyone can re-check.</li>
          <li>Data lag: a pull and a crash in the same transaction can beat any poller. That is the &quot;filled, then guard tripped&quot; row ({s.overall.caught_late} of {s.rugBids} rugs here).</li>
          <li>Liquidity events cover PumpSwap and Meteora DAMM v2 only, from May 2026, and are sparse. Reserves before today are reconstructed from events.</li>
          <li>The rug label and the guard share the events source, so catching rugs at all is partly by construction; timing and false alarms are the real test.</li>
          <li>Devnet: fills are recorded at the attested price, not swapped. Test USDC only.</li>
        </ul>
      </div>
      </details>
    </>
  );
}

const lost = (s: Summary) => (s?.goodFills ? `${s.goodFills.lost} / ${s.goodFills.wouldFill}` : "n/a");
const pctRate = (x: number | null) => (x === null || x === undefined ? "n/a" : `${(100 * x).toFixed(1)}%`);

function OutcomeTable({ s }: { s: Summary }) {
  return (
    <table>
      <thead><tr><th>Outcome</th><th>All</th>{Object.keys(s.byDex).map((d) => <th key={d}>{d}</th>)}</tr></thead>
      <tbody>
        {OUTCOMES.map((o) => (
          <tr key={o}><td>{LABEL[o]}</td><td>{s.overall[o]}</td>{Object.values(s.byDex).map((d: any, i) => <td key={i}>{d[o]}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}

function ResultsTable({ s }: { s: Summary }) {
  return (
    <>
      <div className="grid3">
        <Stat big={`${s.baseline.knifeGuardRefundedFirst} / ${s.baseline.plainLimitWouldFillIntoRug}`} label="rugs refunded before a plain limit order would have filled" />
        <Stat big={lost(s)} label={`good fills lost (non-rug bids that would have filled; guard tripped on ${pctRate(s.falseRefundRate)} of all ${s.nonRugBids} non-rug bids)`} />
        <Stat big={s.leadSeconds.median === null ? "n/a" : fmtDur(s.leadSeconds.median)} label={`median lead time (n=${s.leadSeconds.n})`} />
      </div>
      <OutcomeTable s={s} />
    </>
  );
}

function Stat({ big, label }: { big: string; label: string }) {
  return (
    <div className="stat">
      <div className="big">{big}</div>
      <div className="small muted">{label}</div>
    </div>
  );
}

function RugChart({ s }: { s: Spin }) {
  const W = 760, H = 260, P = 36;
  const cs = s.candles.filter((c) => c[2] > 0);
  if (cs.length < 2) return <p className="muted">Not enough candles to draw this one. Spin again.</p>;
  const t0 = cs[0][0], t1 = cs[cs.length - 1][0];
  const lo = Math.log10(Math.min(...cs.map((c) => Math.max(c[1], 1e-18)), s.bidPrice) * 0.8);
  const hi = Math.log10(Math.max(...cs.map((c) => c[2]), s.refPrice) * 1.2);
  const x = (t: number) => P + ((t - t0) / Math.max(1, t1 - t0)) * (W - 2 * P);
  const y = (p: number) => H - P - ((Math.log10(Math.max(p, 1e-18)) - lo) / (hi - lo)) * (H - 2 * P);
  const path = cs.map((c, i) => `${i ? "L" : "M"}${x(c[0]).toFixed(1)},${y(c[2]).toFixed(1)}`).join(" ");
  const marker = (t: number | null, color: string, text: string, row: number) =>
    t === null || t < t0 || t > t1 ? null : (
      <g>
        <line x1={x(t)} x2={x(t)} y1={P - 10} y2={H - P} stroke={color} strokeWidth={2} strokeDasharray="4 3" />
        <text x={Math.min(x(t) + 4, W - 150)} y={P - 14 + row * 13} fill={color} fontSize={11}>{text}</text>
      </g>
    );
  const verdict =
    s.outcome === "caught_early"
      ? s.leadSec !== null ? `Refunded ${fmtDur(s.leadSec)} before the price reached the bid.` : "Refunded. The price never reached the bid in the window."
      : s.outcome === "caught_late"
        ? "Too late: the price hit the bid before the guard saw the pull."
        : s.outcome === "missed"
          ? "Missed: the bid filled and the guard never tripped."
          : "The bid was never reached and the guard did not trip.";
  return (
    <div>
      <p><b>{s.name}</b> <span className="muted small">({s.dex}, <a href={`https://www.geckoterminal.com/solana/pools/${s.pool}`} target="_blank" rel="noreferrer">{s.pool.slice(0, 8)}…</a>)</span></p>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Price path around the rug">
        <line x1={P} x2={W - P} y1={y(s.bidPrice)} y2={y(s.bidPrice)} stroke="#9aa0a6" strokeDasharray="2 4" />
        <text x={W - P - 110} y={y(s.bidPrice) - 4} fill="#9aa0a6" fontSize={11}>bid {usd(s.bidPrice)}</text>
        <path d={path} fill="none" stroke="#e6edf3" strokeWidth={2} />
        {s.events.filter((e) => e.kind === "remove").map((e, i) => (
          <rect key={i} x={x(e.ts) - 1.5} y={H - P + 4} width={3} height={8} fill="#ff9f43"><title>remove {usd(e.usd)}</title></rect>
        ))}
        {marker(s.tPlace, "#8ab4f8", "bid placed", 0)}
        {marker(s.guardTime, "#8dc63f", "guard refund", 1)}
        {marker(s.fillTime, "#ff6b5b", "plain limit fills", 2)}
        <text x={P} y={H - 6} fill="#9aa0a6" fontSize={10}>{new Date(t0 * 1000).toUTCString().slice(5, 22)} UTC</text>
        <text x={W - P - 120} y={H - 6} fill="#9aa0a6" fontSize={10}>{new Date(t1 * 1000).toUTCString().slice(5, 22)} UTC</text>
        <text x={W / 2 - 120} y={H - 6} fill="#ff9f43" fontSize={10}>▮ liquidity removals (CoinGecko liquidity_events)</text>
      </svg>
      <p className={`verdict ${s.outcome === "caught_early" ? "ok" : "warn"}`}>{s.outcome === "caught_early" ? "🛡️ " : "🔪 "}{verdict}</p>
      <p className="small muted">Price: CoinGecko 1-minute OHLCV (log scale). Reserve at placement {usd(s.reserveAtPlace)}. Bid 20% below {usd(s.refPrice)}.</p>
    </div>
  );
}
