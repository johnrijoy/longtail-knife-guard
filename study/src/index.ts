// Runs the frozen replay protocols on the cached inputs and writes study/results/.
// Needs no API key once study/data/*.json.gz exist.
// Usage: npm run collect -w study (needs the key, once), then npm run study
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { replayBid, summarize, PROTOCOL_V1, OUTCOMES, LEAD_BUCKETS, type ReplayResult } from "@kg/shared";
import { checkFreeze } from "./freeze";
import { loadDataset, type PoolRecord } from "./dataset";
import { STUDY_DIR, VERSIONS, placements, type StudyVersion } from "./protocol";

const HOUR = 3600;
const RESULTS = resolve(STUDY_DIR, "results");
type Row = ReplayResult & { k: number; windowSec: number };

function run(v: StudyVersion, opt: { minPriceDropBps?: number; label?: string } = {}) {
  const minPriceDropBps = opt.minPriceDropBps ?? v.minPriceDropBps;
  const hash = checkFreeze(v);
  const ds = loadDataset(v);
  if (!ds) {
    console.error(`[${v.memo}] no cached inputs. Run \`npm run collect -w study${v.id === "v1" ? " -- --v1" : ""}\` first (needs COINGECKO_API_KEY).`);
    return null;
  }
  if (ds.protocolSha256 !== hash) {
    console.error(`[${v.memo}] cached inputs were collected under a different protocol hash. Re-collect.`);
    return null;
  }
  const rows: Row[] = [];
  for (const p of ds.pools) {
    for (const { k, tPlace, windowSec } of placements(v, p.createdAt, ds.runTime)) {
      const r = replayBid(
        { pool: p.pool, dex: p.dex, name: p.name, tPlace, reserveNowUsd: p.reserveNowUsd, events: p.events, candles: p.candles },
        { ...PROTOCOL_V1, horizonSec: windowSec, minPriceDropBps },
      );
      rows.push({ ...r, k, windowSec });
    }
  }
  const windows = rows.map((r) => r.windowSec).sort((a, b) => a - b);
  const summary = {
    protocol: v.memo,
    label: opt.label ?? (v.id === "v3" ? "v3 rule (reserve drop + 10% price drop)" : "first frozen rule (reserve drop only)"),
    guardMinPriceDropBps: minPriceDropBps,
    protocolSha256: hash,
    dataCollectedAt: ds.collectedAt,
    collectionCounts: ds.counts,
    apiCalls: ds.calls.length,
    medianWindowHours: windows.length ? +(windows[Math.floor(windows.length / 2)] / HOUR).toFixed(1) : null,
    ...summarize(rows),
  };
  return { summary, rows, pools: ds.pools };
}

/** Price paths for the UI's "Spin a real rug": every rug bid, trimmed and downsampled. */
function timelines(pools: PoolRecord[], rows: Row[]) {
  const byPool = new Map(pools.map((p) => [p.pool, p]));
  return rows
    .filter((r): r is Extract<Row, { excluded: null }> => r.excluded === null && r.rugStart !== null)
    .map((r) => {
      const p = byPool.get(r.pool)!;
      const from = r.tPlace - HOUR;
      const to = Math.max(r.rugStart! + 7 * HOUR, (r.fillTime ?? 0) + HOUR);
      const cs = p.candles.filter((c) => c[0] >= from && c[0] <= to);
      const step = Math.max(1, Math.ceil(cs.length / 400));
      const keep = cs.filter((c, i) => i % step === 0 || c[0] === r.fillTime || (r.guardTime !== null && Math.abs(c[0] - r.guardTime) < 120));
      return {
        pool: r.pool, dex: r.dex, name: p.name, outcome: r.outcome, tPlace: r.tPlace, bidPrice: r.bidPrice, refPrice: r.refPrice,
        reserveAtPlace: r.reserveAtPlace, fillTime: r.fillTime, guardTime: r.guardTime, rugStart: r.rugStart, leadSec: r.leadSec,
        guardEvent: r.guardEvent, events: p.events.filter((e) => e.ts >= from && e.ts <= to), candles: keep,
      };
    });
}

function markdown(s: any): string {
  const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(0)}%` : "n/a");
  const o = s.overall;
  const dexes = Object.keys(s.byDex);
  return [
    `## ${s.protocol}: ${s.label}`,
    ``,
    `Protocol sha256 \`${s.protocolSha256}\` (see FREEZE.md). Data collected ${s.dataCollectedAt} with ${s.apiCalls} CoinGecko API calls.`,
    ``,
    `Simulated bids: ${s.bids}. Kept: ${s.kept}. Excluded: ${JSON.stringify(s.excluded)}. Median observation window: ${s.medianWindowHours} h.`,
    `Rug bids: ${s.rugBids}. Non-rug bids: ${s.nonRugBids}.`,
    ``,
    `| Outcome | All | ${dexes.join(" | ")} |`,
    `|---|---|${dexes.map(() => "---").join("|")}|`,
    ...OUTCOMES.map((k) => `| ${k} | ${o[k]} | ${dexes.map((d) => s.byDex[d][k]).join(" | ")} |`),
    ``,
    `**Baseline:** a plain limit order would have filled into ${s.baseline.plainLimitWouldFillIntoRug} rugs. Knife Guard refunded first in ${s.baseline.knifeGuardRefundedFirst} of them (${pct(s.baseline.knifeGuardRefundedFirst, s.baseline.plainLimitWouldFillIntoRug)}).`,
    ``,
    `**Good fills lost:** ${s.goodFills.lost} of ${s.goodFills.wouldFill} non-rug bids that a plain limit order would have filled were refunded first (the real cost of a false alarm).`,
    ``,
    `**Guard trips on non-rug pools:** ${s.falseRefundRate === null ? "n/a" : (100 * s.falseRefundRate).toFixed(1) + "%"} of non-rug bids, but most of those bids would never have filled anyway.`,
    ``,
    `**Lead time** (fill minus refund, for caught_early bids that later filled): n=${s.leadSeconds.n}, median ${s.leadSeconds.median === null ? "n/a" : (s.leadSeconds.median / 60).toFixed(1) + " min"}.`,
    ``,
    `| ${LEAD_BUCKETS.join(" | ")} |`,
    `|${LEAD_BUCKETS.map(() => "---").join("|")}|`,
    `| ${LEAD_BUCKETS.map((b) => s.leadSeconds.buckets[b]).join(" | ")} |`,
    ``,
    `Rug windows whose price check had no candles: ${s.rugPriceCheckUnavailable} (counted as not a rug).`,
    ``,
    `Collection counts: \`${JSON.stringify(s.collectionCounts)}\``,
    ``,
  ].join("\n");
}

function main() {
  mkdirSync(RESULTS, { recursive: true });
  const parts: string[] = [
    "# Replay study results",
    "",
    "Generated by `npm run study` from the cached inputs in `study/data/`. Protocols and freeze record: `study/protocol*.json`, `study/FREEZE.md`.",
    "The rug label and the guard share the liquidity-events source, so near-full recall is partly by construction. The informative numbers are **caught_late**, **missed** and **false_refund**. Known limits are listed in each protocol.",
    "",
  ];
  // v3 (forward, frozen 2026-12-12): only once its final collection exists.
  const v3 = run(VERSIONS.v3);
  if (v3) {
    writeFileSync(resolve(RESULTS, "summary-v3.json"), JSON.stringify(v3.summary, null, 2));
    writeFileSync(resolve(RESULTS, "bids-v3.json"), JSON.stringify(v3.rows));
    writeFileSync(resolve(RESULTS, "timelines-v3.json"), JSON.stringify(timelines(v3.pools, v3.rows)));
    parts.push(markdown(v3.summary));
    const same = run(VERSIONS.v3, { minPriceDropBps: 0, label: "first frozen rule on the same v3 sample (like-for-like comparison)" });
    if (same) {
      writeFileSync(resolve(RESULTS, "summary-v3-first-rule.json"), JSON.stringify(same.summary, null, 2));
      parts.push(markdown(same.summary));
    }
  } else {
    parts.push("## knife-guard-study-v3: pending\n\nForward-only protocol frozen 2026-12-12 00:50 UTC (pools created from 01:00 UTC). Final collection due between 2026-12-14 06:00 and 2026-12-15 12:00 UTC.\n");
  }
  // The first frozen rule, reported unchanged.
  for (const v of [VERSIONS.v2, VERSIONS.v1]) {
    const out = run(v);
    if (!out) continue;
    writeFileSync(resolve(RESULTS, `summary-${v.id}.json`), JSON.stringify(out.summary, null, 2));
    writeFileSync(resolve(RESULTS, `bids-${v.id}.json`), JSON.stringify(out.rows));
    if (v.id === "v2") writeFileSync(resolve(RESULTS, "timelines.json"), JSON.stringify(timelines(out.pools, out.rows)));
    parts.push(markdown(out.summary));
  }
  // Post-hoc: the v3 rule on the v2 data it was designed after. Not evidence.
  const post = run(VERSIONS.v2, { minPriceDropBps: VERSIONS.v3.minPriceDropBps, label: "EXPLORATORY, POST-HOC: v3 rule on v2 data (the rule was written after seeing these results; not evidence)" });
  if (post) {
    writeFileSync(resolve(RESULTS, "summary-v2-exploratory-v3-rule.json"), JSON.stringify(post.summary, null, 2));
    parts.push(markdown(post.summary));
  }
  writeFileSync(resolve(RESULTS, "SUMMARY.md"), parts.join("\n"));
  console.log(parts.join("\n"));
}

main();
