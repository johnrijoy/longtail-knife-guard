# Devlog: Knife Guard

## 2026-12-10: plan and scaffold
- **Done:** PLAN.md and TASKS.md; Anchor program source (uncompiled), keeper and study stubs, shared CoinGecko client, Next.js UI with attribution and Show-the-API toggle. 7 unit tests pass, type-check and `next build` pass, `find-pools` returns live PumpSwap and Meteora pools.
- **Blocked:** Rust, Solana CLI and Anchor are not installed (Windows or WSL). The browser preview check was not run.
- **Next:** install the toolchain, freeze the study protocol by Dec 11 12:00 UTC, first `anchor build`.

## 2026-12-11: scaffold finished
- **Done:** README filled in (setup, CoinGecko endpoints, Solana design); `.env.example` gained keeper-keypair, program-ID and test-USDC placeholders. Secret scan clean (only variable names and placeholders); `.env` confirmed git-ignored. Nothing committed.
- **Blocked:** the Solana toolchain is still not installed.
- **Next:** install it in WSL; freeze the study protocol (deadline today 12:00 UTC); first `anchor build`.

## 2026-12-11 (session 2): milestone 1, everything that doesn't need Anchor
- **Done:**
  - **Data layer.** Parsers, cache, throttle and retry; every call is logged with its sha256.
  - **Guard signals.** ok / watch / tripped.
  - **Mock order book.** Mirrors the program. The 8 program cases pass against it.
  - **Keeper.** Loops against live CoinGecko data (`npm run demo`, `keeper:once`).
  - **UI.** Wallet and faucet, pool lookup, place, status, run keeper, replay with "Spin a real rug", honest limits, Show the API. Checked in the browser: the flow works on live pools, with no console errors.
  - **Anchor.** Account order fixed; Rust unit test added; `tests/knife_guard.test.ts` holds the 8 cases (type-checked only). Anchor tests now default to localnet.
- **Study:**
  - v1 was frozen at 01:20 UTC. It found only 5 eligible pools.
  - The v2 amendment was frozen at 01:24 UTC, before any outcome. Both are in `study/FREEZE.md`.
  - v2 used 921 API calls and covers 247 pools and 672 simulated bids, 220 of them kept.
  - Of 53 rugs a plain limit order would have filled into, the guard refunded first in 22 (42%) and was late in 31. The median lead time was 2.4 h.
  - **The false-refund rate is 87.7%** (143 of 163 non-rug bids).
  - v1: 7 bids, all clean, no rugs.
- **Read on the study:** a reserve guard with a 50% drop, run on event-reconstructed reserves, fires on most young pools with LP churn. Two possible causes:
  - Reconstruction error: USD values at event time compared with today's reserve.
  - A real weakness of a reserve-drop rule on young pools.

  Changing the guard now would be a post-hoc analysis. It must be labelled exploratory, or frozen as v3 and re-collected on fresh pools. That decision is the user's.
- **Checks:** 21 unit tests pass (shared 18, keeper 3); the type check passes for shared, keeper, study, tests and app; `next build` passes. The secret scan is clean. `.env` and `.data/` are git-ignored. Nothing committed.
- **Blocked:**
  - The Rust, Solana and Anchor toolchain is waiting on the user's approval.
  - The devnet Memos need a funded wallet.
- **Next:** install the toolchain → `anchor build` and test → deploy to devnet (by Dec 12 23:59 UTC) → `AnchorExecutor` → wallet connect → a real devnet `guard_refund`.

## 2026-12-12: v3 rule, deploy path, honest results
- **Done:**
  - **First frozen rule (v1/v2) reported as is** in the README, on the replay page and in SUMMARY.md.
  - **Study v3 frozen at 00:50 UTC** (`30f5cc58…`), before any v3 data. It is forward-only: pools created from 01:00 UTC. The new snapshot script records listings until the Dec 14 collection; the first snapshot (00:52) is empty, as expected.
  - **v3 rule implemented everywhere:** program, TypeScript mirror, keeper, replay and UI (now the default, with a toggle back to the first rule). With `min_price_drop_bps = 0`, v1/v2 reproduce exactly.
  - **Post-hoc run** (v3 rule on v2 data, labelled "not evidence"): 77% false refunds. Expectations are set.
  - **Anchor:** `price_at_place` and `min_price_drop_bps` added; Rust tests are integer-only (a float-rounding trap fixed); test 9 added to the program and mirror suites.
  - **Deploy tooling:** `scripts/wsl-deploy.sh` (one command; checked with `bash -n` in WSL) and `scripts/init-devnet.ts` (mint, treasury, keeper, initialize, Memos into FREEZE.md).
  - **Playground fallback:** `docs/DEPLOY.md` and `scripts/playground-client.ts`.
  - **README:** study findings, the v3 rule, the deploy route, and the Gecko OTC Desk line.
- **Checks:** 30 unit tests pass (shared 27, keeper 3). The type check passes for six projects, including `scripts`; the Next build passes. Browser check of `/replay` and the v3 placement form passed; the dev server was stopped. Secret scan below.
- **Blocked:**
  - The user's toolchain install and a funded devnet wallet.
  - Node.js is not in WSL. `wsl-deploy.sh` prints the nvm command and falls back to running init from Windows.
- **Next:** the user installs and funds → `bash scripts/wsl-deploy.sh` → fix compile errors → deploy by Dec 12 23:59 UTC → `AnchorExecutor`. Take v3 snapshots about every 12 h; final collection Dec 14.

## 2026-12-12 (later): the program compiles and passes its tests
- **Toolchain:** the coordinating session installed it in WSL at the user's request: Rust, Solana, avm with Anchor 0.31.1. The devnet deploy wallet is `FVNm2FZQ…8X1G`, still unfunded.
- **Build fix:**
  - Anchor 0.31.1 switches the active Solana release to 2.1.0 on every run, and that release's platform tools (cargo 1.79) can't parse `block-buffer 0.12.2` (edition2024).
  - Forcing `--tools-version v1.58` through 2.1.0's `cargo-build-sbf` failed with "can't find crate for core".
  - **What works:** the `cargo-build-sbf` from the 4.1.2 release (platform tools v1.54), called directly, then `anchor idl build` separately.
  - `solana_version = "2.1.0"` is now pinned in `Anchor.toml`, so releases stop flipping mid-build.
  - `wsl-deploy.sh` does all this. It also has `--no-deploy`, and deploys only when the wallet holds at least 4 SOL.
- **Results:**
  - The program compiled with **no source changes** (warnings only); `knife_guard.so` is 315 KB.
  - `cargo test`: 3/3, including the v3 rule.
  - **Program tests: 9/9 pass** on a local validator: `scripts/wsl-localnet.sh` in WSL plus `npm run test:program` from Windows, since Node isn't in WSL. The validator was stopped after the run.
- **Program ID:** `93YfAQJ3RfhCrKofsjHNFYZKbp98AytdyYPXHx7bCGNo`. It is synced into `lib.rs` and `Anchor.toml`; the IDL and types are in `app/src/idl/`; the program keypair is in the git-ignored `.data/deploy/`.
- **Checks:** unit tests 27 + 3, type check including the IDL types, secret scan clean. `*.tsbuildinfo` is now git-ignored.
- **Next:** the user funds the wallet → `bash scripts/wsl-deploy.sh` (deploy, init, 3 Memos) → `AnchorExecutor`.

## 2026-12-12 (02:00–11:30 UTC): on devnet
- **Deployed** `93YfAQJ3RfhCrKofsjHNFYZKbp98AytdyYPXHx7bCGNo` once the user had funded the wallet.
  - **Surprise 1:** devnet has SIMD-0500 active, so only SBPF v3 can deploy; the v0 build was refused. The SOL locked in the failed deploy's buffer was recovered with `solana program close --buffers`.
  - **Surprise 2:** the 2.1.0 CLI can't parse a v3 ELF, so the deploy uses the 4.1.2 CLI.
  - Both fixes are in `wsl-deploy.sh` and DEPLOY.md. Deploy cost about 0.83 SOL.
- **Initialized from Windows** (`npm run init:devnet`): test-USDC mint, treasury, keeper key (git-ignored, 0.3 SOL), `initialize`. All 3 study freeze Memos were sent and linked in `study/FREEZE.md`.
- **Keeper on chain:** `AnchorExecutor` implements the same `Executor` interface as the mock, so `keeperTick` is unchanged. `npm run keeper:devnet` runs the loop; `npm run devnet -- list | place | tick` lists bids, places one, or runs a single pass.
- **Real bids:** 6 guarded bids (10 test USDC each, v3 rule) on pools created after the v3 freeze, priced from live CoinGecko data. Most of the newest pools already showed about $0 reserve when we tried, so we couldn't place bids on those. The keeper loop is watching for a real liquidity pull to refund.
- **Fix:** under ESM, `anchor.BN` is only on `.default`.
- **v3 snapshots** taken at 02:03 (8 pools) and 11:20 UTC (129 pools).
- **Not yet done:**
  - The UI still reads the mock order book.
  - The localnet tests ran on the v0 build, not v3.
- **11:23–11:24 UTC: first two real `guard_refund`s on devnet** (keeper loop, live CoinGecko data, the program re-checking the rule):
  - **Bid 2, Starknet / SOL:** placed 11:21 at reserve $12.4k and price $0.0000439. By 11:24 the reserve was $1.18k (−90%) and the price $0.00000113 (−97%), with no liquidity events (a dump, not an LP pull). The v3 rule tripped and the bid was refunded. A plain limit buy at $0.0000351 would have filled on the way down. [tx](https://explorer.solana.com/tx/4cFeVYDNZ5hhFNC9VHYQhVdna68Pwdb1beHBoDAhkJvGHHpLZ3EfecQ6JABnuPpUT33KFvEN5hrvMNzLvGS9frkS?cluster=devnet)
  - **Bid 1, Wow / SOL:** refunded once the reserve showed $0 (floor rule). Caveat: `liquidity_events` shows the $33.8k pull at **11:17:30**, before placement at 11:21; the pool endpoint still reported the old reserve. It shows the guard working, not an early catch. [tx](https://explorer.solana.com/tx/546PwMmrK4gozNH4gDxDXP32xJBeUJcr1MvqbUk75eReBvRFZLtvtQXGm2vmJcAmXY7sPHRA9Vs91ziQxzjT8axr?cluster=devnet)
- **Data limit found:**
  - Bids 3, 4 and 6 sit on pools whose removals happened 30–70 minutes before placement, yet CoinGecko still reports the pre-pull reserve.
  - `place` now refuses pools where removals in the last hour are at least 50% of the reported reserve; `npm run pool-check -w keeper -- <pool>` shows the gap.
  - Added to `JUDGING_RUBRIC.md` in the workspace root.

## 2026-12-12 (11:30–13:00 UTC): UI on devnet
- **The UI now uses the deployed program instead of the mock book:**
  - **Wallet:** a devnet burner keypair made and stored in the browser (localStorage). It signs place and cancel.
  - **Server routes:**
    - `/api/bids` builds unsigned transactions. It also reads CoinGecko live and refuses stale-reserve pools using the liquidity-events check.
    - `/api/tx` relays signed transactions, only those with Knife Guard, token, system or compute-budget instructions.
    - `/api/faucet` gives 100 test USDC, plus 0.01 SOL to empty wallets.
    - `/api/keeper/tick` runs the `AnchorExecutor`.
  - The bid list shows explorer links for each bid account and transaction.
- **Refactor:**
  - The Anchor client moved to `shared/src/chain.ts`, used by the keeper, the app and the scripts.
  - The IDL lives only in `shared/src/idl/`.
  - Public addresses are in `deployments/devnet.json`.
  - `anchor.Wallet` (Node-only) was replaced by a small keypair wallet.
- **Checked in the browser** against devnet (port 3001, because port 3000 was taken by a process that isn't mine): faucet → place on UOF / SOL → keeper pass → cancel; the test USDC came back. Type check and Next build pass.
- **Local config:** `FAUCET_KEYPAIR_PATH` points at the deploy wallet (the mint authority), in the git-ignored `.env`. For hosting, a dedicated faucet key and key storage are the user's call.

## 2026-12-12 (later): program tests on the deployed build
- 9/9 program tests pass against the deployed SBPF v3 `.so` on the Solana 4.1.2 local validator. `wsl-localnet.sh` now uses the 4.1.2 validator, because 2.1.0 cannot run v3. The validator was stopped afterwards; WSL is idle.

## 2026-12-13 (14:43–16:00 UTC): judge fixes and hosting prep
- **Independent judge review:** 41/70, not eligible yet (no public repo, hosted demo, screenshots or video). See `judging/review-2026-12-13-knife-guard.md` in the workspace root.
- **v3 snapshot:** the overdue snapshot saved 387 pools created after the freeze. The 23:00 UTC Dec 12 run was missed.
- **Claims fixed:**
  - README, UI and `lib.rs` no longer say the keeper "can only ever refund you". A fill sends the escrow to the treasury at a keeper-attested price; the README now says what the keeper is trusted for.
  - The unused wallet-transfers endpoint is gone.
  - `lib.rs` header comments are updated (no code change, so the deployed build is unchanged).
- **Re-checkable evidence:**
  - `shared/src/evidence.ts` builds and checks evidence bundles: the raw `pools/multi` and `liquidity_events` bodies, the attested numbers and the hash.
  - The keeper writes one bundle per fill or refund to `evidence/devnet/`.
  - `npm run verify-evidence -w keeper` re-checks each bundle, including the `BidClosed` event's hash in the devnet tx.
  - `--tx` reads the Starknet refund's on-chain hash (`6dc7a04d…`). Its bodies weren't kept, which the README says.
  - The keeper loop was restarted to pick this up.
- **Labels:** the app banner and the README say the pools are real mainnet pools priced by CoinGecko, and the escrow is devnet test USDC.
- **Hosting prepared, not live** (`docs/HOSTING.md`):
  - keys come from `*_JSON` env vars, and the deploy wallet is refused when `VERCEL` is set
  - `CRON_SECRET` bearer on `GET /api/keeper/tick`
  - the UI's POST is limited to one pass every 20 s
  - faucet limits of 3 per IP per hour and 60 per hour
  - `app/vercel.json` and a GitHub Actions 5-minute tick (inactive until configured)
  - Next file tracing for `Anchor.toml`, `deployments/devnet.json` and the study results
- **Screenshots:** 3, in `docs/screenshots/` and the README: a guarded bid on BEAT / SOL (bid 2 of the burner, still open), the replay save, and Show the API.
- **Checks:** 29 shared and 3 keeper tests pass, the typecheck is clean, and the Next build compiles (the anchor default-import warnings are known).
- **Blocked on the user:** commit and push, the dedicated faucet key, and refunds from `liquidity_events`.


## 2026-12-15: hosting prep and copy fix
- **Done:**
  - Dedicated devnet faucet key `2Rq2CZ…7NmH` created (git-ignored). It holds the test-USDC mint authority and has 0.5 devnet SOL (tx `3GohNz…mB4h`).
  - The local `.env` now uses it.
  - Added the "good fills lost" metric (v3: 14 of 57) to the study summary, README and replay page, replacing the "85% false refunds" headline.
  - HOSTING.md now has click-by-click Vercel steps and the env var table. The video script has the final v3 numbers.
  - Checks: tsc, 29 shared tests and `next build` pass.
- **Blocked:** a Vercel login (the user's own).
- **Next:**
  - The user deploys on Vercel and sets `KEEPER_TICK_URL` and `CRON_SECRET` on GitHub.
  - Stop the local keeper once the hosted one runs.
  - Record the video at about 19:00 UTC, then submit.

## 2026-12-15: UI redesign (trading terminal)
- **Done:**
  - New look: dark steel with a red knife and a green shield; mono numbers.
  - Hero "Catch the dip. Not the knife." with an animated signature chart (price falls toward the bid, shield refunds first).
  - A guard-status board and numbered step panels.
  - The guard rule shown as three cards (fill / refund / floor), and each bid as a placed → guarding → fill/refund timeline.
  - Replay leads with the three v3 numbers; the full tables and honest limits sit in a drawer.
  - About half the words. No logic, API, program or study changes; honesty labels kept (DEVNET chip, pills, footer).
  - Checks: tests 29 + 3, `next build`, no console errors at 1280 px and 375 px. Four new README screenshots.
- **Next:** re-cut the demo video from the new screens.
