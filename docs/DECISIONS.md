# Decisions: Knife Guard

## 2026-12-10: stack and scope
- **Program:** Anchor 0.31, classic SPL token, devnet only (strict $0). `initialize` plus the 4 user instructions. Fill is recorded at the attested price, not a real swap. Keeper = config signer with refund-only authority, rechecked on-chain; snapshot max age 180 s; `evidence_hash` on every decision.
- **Off-chain:** TypeScript monorepo (npm workspaces): `shared` (server-only CoinGecko client), `keeper`, `study`, `app` (Next.js 15; key used only in API routes, via the `server-only` wrapper).
- **Study:** backwards replay on `liquidity_events` with a devnet-Memo freeze; the forward live study is cut.
- **Cut:** sell-side escrow, hidden bids. Insider-transfer signal is a stretch goal.
- **Known:** npm audit flags postcss 8.4.31 inside Next (a build-time dependency); revisit before submission.

## 2026-12-11: milestone 1 (everything that doesn't need Anchor)
- **Mock order book, not a fake chain.** `shared/src/mockbook.ts` mirrors the program's rules exactly: the same checks, error names, 180 s snapshot limit and refund-only destination. The 8 program test cases run against it today. The keeper talks to an `Executor` interface, so the Anchor client replaces `MockExecutor` without touching the keeper or the UI.
- **The guard decides on reserves only.** The on-chain rule uses `reserve_in_usd`, which the program can re-check. Liquidity-remove events and price drops are *signals*: they are shown to the user, set the "watch" level, and are hashed into `evidence_hash`, but they never trigger a refund by themselves.
- **Placement reads the live pool on the server.** The reference reserve the guard is measured against comes from CoinGecko at placement, not from the client.
- **Cache:** the server keeps an in-memory cache (pool 30 s, events 60 s, OHLCV 5 min), but the keeper always fetches fresh data (TTL 0). Every call and cache hit is logged for Show the API, together with the response sha256.
- **Study v1 → v2 amendment.** v1 required pools at least 25 h old; CoinGecko's listing is mostly younger pools, so only 5 qualified. v2 was written and hash-frozen *before any outcome was computed*. It places bids 10 min, 2 h and 6 h after pool creation, with a right-censored 2–24 h window. Both versions are reported. The devnet Memos are pending a funded wallet; until then the repo is the only timestamp, and the README says so.
- **The study collector keeps every response hash** (the call-log cap is lifted for it). The cached inputs are committed as a 0.4 MB gzip, so the study re-runs without a key.
- **Anchor test cluster is localnet by default** (`Anchor.toml`). Devnet deploys are explicit (`--provider.cluster devnet`), so a test run cannot spend devnet SOL by accident.
- **Wallet:** a mock `demo-xxxx` wallet with a faucet until the program is deployed. Phantom or Solflare wallet connect comes with the devnet client.

## 2026-12-12: v3 rule and deploy path
- **The first frozen rule stays reported.** v1/v2 results (42% of rugs refunded first, 88% false refunds) appear unchanged in the README, on the replay page and in SUMMARY.md.
- **v3 = a reserve drop counts only with a price drop of at least 10%** (floor rule unchanged). The reasoning: an LP withdrawal alone doesn't move the price, but a rug does. 10% is half the 20% bid discount, so a slow slide still trips before the fill.
  - Frozen before any v3 data, and scored forward-only on pools created after the freeze.
  - A post-hoc run on v2 data (labelled "not evidence") gives 77% false refunds. Expectations stay modest.
- **On-chain:** `Bid` gained `price_at_place` and `min_price_drop_bps`. Setting it to 0 reproduces the first rule, so a single program serves both. The keeper attests `price_now` in the snapshot it already sends.
- **The creator-pull signal was not used on-chain.** The program cannot verify who removed liquidity, and attesting it would widen keeper trust. It stays a possible UI warning.
- **Deploy from a copy** (`~/knife-guard-build`), because the Windows path has spaces. The program keypair is backed up to the git-ignored `.data/deploy/`. The IDL is copied to `shared/src/idl/` (used by the keeper, the app and the tests) and committed.
- **Memos via the Memo program from Node** (`init-devnet.ts`), not `solana transfer`. They fill in `study/FREEZE.md` automatically.
- **Fallback:** Solana Playground in the browser. Its Anchor version may be older, so the IDL format may need converting.

## 2026-12-12: stale reserves
- CoinGecko's `reserve_in_usd` can lag a PumpSwap liquidity pull by more than an hour, while `liquidity_events` shows the pull quickly.
- **Placement now checks events** (refuses if removals in the last hour are at least 50% of the reserve).
- **The keeper still attests the pool endpoint's reserve as reported.** Attesting "reserve minus recent removes" would mean the keeper derives the number rather than relays it, which widens trust. That needs a deliberate decision (and a note in the README's honest limits) before we do it.

## 2026-12-12: burner wallet and faucet
- **Burner wallet instead of Phantom by default.** Judges get a working devnet wallet in one click, with no extension, no network switch and no devnet SOL faucet. The key never leaves the browser, and the server only builds transactions and relays signed ones. That keeps "the app can't move your funds" true. Phantom connect is optional later.
- **The relay only forwards** Knife Guard, SPL Token, ATA, System and Compute Budget instructions. Anything else is refused.
- **Faucet signer = the test-USDC mint authority,** loaded from `FAUCET_KEYPAIR_PATH`. Locally this is the deploy wallet. For a hosted demo, moving the mint authority to a dedicated faucet key would keep the program's upgrade authority off the server (user decision).
- **SOL drip:** 0.01 SOL per empty wallet (rent for the USDC account and about two bids). It stops when the faucet's balance reaches `FAUCET_MIN_SOL` (1.5), which keeps a reserve for keeper fees and a program upgrade buffer.

## 2026-12-13: re-checkable evidence and hosting shape
- **Evidence bundles, not just a hash.** An on-chain hash nobody can reproduce proves nothing. The keeper now keeps the raw CoinGecko bodies behind every fill or refund (public data; no key in them), and a verifier recomputes everything from the bodies to the hash in the devnet tx. It doesn't remove keeper trust; it makes a dishonest keeper detectable after the fact.
- **Honest trust statement.** `keeper_fill` can move escrow to the treasury at an attested price, so "can only ever refund you" was wrong. The README now names exactly what the keeper is trusted for.
- **Hosting shape:**
  - The deploy wallet (upgrade authority) never goes on a server; the app refuses it when hosted.
  - The faucet needs a dedicated mint-authority key (user decision).
  - Scheduled keeper passes come from GitHub Actions every 5 minutes with a bearer secret, because Vercel Hobby crons run daily only.
  - The UI button stays open but rate-limited.


## 2026-12-15: report "good fills lost", not the false-refund rate
- The false-refund rate (85% on v3) counts every guard trip on a non-rug pool. Most of those bids would never have filled, so the refund cost nothing.
- The real cost is the good dips the guard gave up: non-rug bids a plain limit order would have filled, refunded first. That's 14 of 57 on v3 (24 of 61 on v2).
- `summarize()` now reports `goodFills`. The bids and outcomes are unchanged; it's a re-summary of the same frozen results, not a new analysis.
- v4 (a 2-minute fill wait) is not shipped. Its exploratory numbers are in the README, labelled as such.
- The dedicated faucet key now holds the test-USDC mint authority. The keeper key is unchanged.
