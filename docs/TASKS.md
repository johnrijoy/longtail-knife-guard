# Tasks: Knife Guard

Submission deadline: **Dec 15, 23:59:59 UTC**. The plan is in [PLAN.md](PLAN.md).

## Setup
- [x] CoinGecko Analyst key claimed and in `.env` (Dec 10)
- [x] Data feasibility checked (DATA_CHECKS.md; `find-pools` verified live)
- [x] Scaffold: Anchor source, keeper, study, shared client, Next.js UI; unit tests pass; app builds
- [ ] Install Rust, Solana CLI and Anchor (in WSL); first `anchor build`; `anchor keys sync` *(waiting on the user's approval)*

## Milestone 1: everything that doesn't need Anchor (Dec 11)
- [x] Data layer: typed parsers, cache with TTLs, throttle and 429 retry, every call logged with sha256 for Show the API
- [x] Guard signals: reserve drop, price drop, liquidity removed in the last hour, ok / watch / tripped level
- [x] Keeper loop against live CoinGecko data, with a mock order book behind an `Executor` interface (`npm run keeper`, `keeper:once`, `demo`)
- [x] Mock order book mirroring the program; the 8 program test cases pass against it
- [x] Study protocol frozen in the repo (v1, then the v2 amendment before any outcome); the runner refuses to run on a changed protocol
- [x] Study collector (live API) and runner (cached, no key): confusion matrix, baseline, false-refund rate, lead times
- [x] UI: demo wallet and faucet, pool lookup with signals, place guarded bid, bid status, run keeper, replay screen with "Spin a real rug", honest limits, Show the API, "Data by CoinGecko"
- [x] Anchor program: account order fixed, Rust unit test for the guard rule; `tests/knife_guard.test.ts` holds the 8 cases (type-checked, not run)

## Milestone 1b (Dec 12)
- [x] Report the first frozen rule honestly (v1/v2): README, replay page, SUMMARY.md
- [x] Study v3 frozen before any v3 data (`30f5cc58…`): reserve drop counts only with a 10% price drop; forward-only (pools from Dec 12 01:00 UTC)
- [x] v3 rule in the program, the TypeScript mirror, the keeper, the replay and the UI (now the default); v1/v2 results reproduce exactly with `min_price_drop_bps = 0`
- [x] Anchor hardening: v3 fields, integer-only Rust tests, test 9 (v3) in the program and mirror suites
- [x] One-command WSL deploy (`scripts/wsl-deploy.sh`) + devnet init and Memos (`scripts/init-devnet.ts`); Solana Playground fallback (`docs/DEPLOY.md`, `scripts/playground-client.ts`)
- [x] v3 listing snapshots: Dec 12 02:03 and 11:20, Dec 13 14:44 (387 pools), Dec 14 02:30 UTC (383 pools)
- [x] v3 final collection Dec 14 06:06 UTC (retry after a CoinGecko 500 aborted the 06:05 run; 300 pools, 1,367 calls) and `npm run study`: 11 of 40 rugs refunded before the fill (28%), 14 of 57 good fills lost (guard tripped on 85% of non-rug bids, mostly ones that would never fill), median lead 48 min

## Build
- [x] Toolchain installed in WSL (Solana 2.1.0 pinned, Anchor 0.31.1; program built with the 4.1.2 cargo-build-sbf)
- [x] Deploy wallet funded by the user (5 devnet SOL)
- [x] `bash scripts/wsl-deploy.sh`: deployed (SBPF v3), initialized, 3 study Memos in `study/FREEZE.md`
- [x] First build compiles (no code changes needed); IDL built; `cargo test` 3/3; program tests 9/9 on a local validator. Program id `93YfAQJ3RfhCrKofsjHNFYZKbp98AytdyYPXHx7bCGNo`
- [x] **Program deployed on devnet** (Dec 12 ~02:00 UTC): `93YfAQJ3RfhCrKofsjHNFYZKbp98AytdyYPXHx7bCGNo`
- [x] `AnchorExecutor` (`keeper/src/anchor-executor.ts`), keeper devnet keypair, `initialize`; `npm run keeper:devnet`, `npm run devnet -- list|place|tick`
- [x] Test-USDC mint (devnet) and faucet route `/api/faucet`: 100 test USDC, plus 0.01 devnet SOL for an empty wallet; 10-minute cooldown; stops at FAUCET_MIN_SOL
- [x] UI on devnet: a burner wallet made in the browser signs place and cancel (the server builds and relays the transactions, only for Knife Guard instructions), with explorer links for each bid and transaction. Tested in the browser: faucet → place → keeper pass → cancel
- [ ] Optional: Phantom or Solflare connect as an alternative to the burner
- [x] 6 real guarded bids on fresh pools (Dec 12 11:21 UTC); the keeper loop runs on devnet
- [x] Real devnet `guard_refund`s from live CoinGecko data:
  - Starknet / SOL: price −97% and reserve −90% three minutes after placement, refunded at 11:24 UTC. **This is the clip for the video.**
  - Wow / SOL: a stale-reserve placement, refunded at 11:23 UTC.
- [x] `place` refuses pools with a recent removal of 50% or more of the reported reserve (stale-reserve guard)
- [ ] Keeper: refund bids whose pool shows a large `remove` event after placement even while `reserve_in_usd` is stale (needs a decision on what the keeper attests)
- [x] The UI reads bids from devnet
- [x] Program tests rerun against the deployed SBPF v3 build on the 4.1.2 validator: 9/9 pass (Dec 12)
- [ ] Hosting: the live demo needs the keeper and faucet keys on the server. **USER DECISION:** a dedicated faucet key (moving mint authority off the deploy wallet) and where to host the keys
- [x] ~~Stretch: insider-transfer signal~~ dropped on Dec 13 (no time); removed from the README and the client

## Next cycle (from the judge review on 2026-12-13: 41/70, 4 gates fail)
- [x] Fix the README and code claims (Dec 13):
  - [x] Replaced "can only ever refund you" in the README, the UI and `lib.rs`, and added a "what you trust the keeper for" paragraph.
  - [x] Removed the wallet-transfers row and the client method.
  - [x] Cleaned up the `lib.rs` header (comments only; the deployed build is unchanged).
  - [x] Removed "under development".
  - [x] Labelled the pools as real mainnet pools and the escrow as devnet test USDC.
  - [x] Evidence: the keeper now saves the raw CoinGecko responses per fill or refund to `evidence/devnet/`, and `npm run verify-evidence -w keeper` re-checks them against the devnet tx. The 2 Dec 12 refunds came before this: their bodies were not kept, only the on-chain hash (stated in the README).
- [ ] Ship (4–6 h, after the user's go). Prepared on Dec 13, not live (see `docs/HOSTING.md`): keys from env JSON, the deploy wallet refused when hosted, `CRON_SECRET` on GET /api/keeper/tick, a 20 s gap on the UI button, faucet limits per IP and per hour, `app/vercel.json`, a GitHub Actions 5-minute tick, and file tracing.
  - first commit, then a secret scan
  - public repo
  - hosting with a dedicated faucet key
  - authenticated keeper tick on a cron
  - faucet rate limit
  - live URL in the README
  - Fallback: a read-only watch mode.
- [ ] Keeper refunds on a large `liquidity_events` remove after placement while the reserve is stale (2 h; needs the user's decision).
- [x] 3 screenshots in `docs/screenshots/` and the README (Dec 13). The video script is in the workspace root (`VIDEO_SCRIPT_knife-guard.md`).
- [ ] Video of about 2.5 min that opens on the Starknet refund tx (2–3 h; record after the v3 number on Dec 14).
- [ ] Dec 14: collect v3 and put the forward result at the top of the replay page, good or bad (2 h).

## Submission checklist (from the hackathon rules)
- [ ] Public GitHub repo
- [ ] Live app or demo link (Vercel; the mock book needs a writable store there, or the devnet program)
- [x] README: setup steps, `.env.example`, "How CoinGecko API is used", "How Solana is used" *(program ID and explorer link still to fill in)*
- [x] 2–4 screenshots or GIFs (3, Dec 13)
- [x] "Data by CoinGecko" attribution wherever data is shown
- [ ] Demo video of 3 minutes or less, viewable by anyone with the link
- [ ] No secrets in git history (`git grep -iE "api[_-]?key|secret|private"`)
- [x] README line on how this differs from Gecko OTC Desk (Agents)
- [ ] Submitted on Superteam Earn

## From the Trading census (2026-12-13 22:00 UTC: 43 today, ~51 shipped, rank 4th–6th; top is 54)
- [ ] Lead the replay page, README and video's first 20 s with the v3 number as a pre-registered finding (1 h, after the collection)
- [ ] Pitch Knife Guard as "an order type a DEX or wallet could ship" (one integration line on `place` / `guard_refund`; 30 min)
- [ ] Contrast in the README: Cerberus, Drawbridge and Proof of Depth guard unlocks, vaults and MM fees; Knife Guard guards a trader's resting order and reacts to `liquidity_events` (15 min)
