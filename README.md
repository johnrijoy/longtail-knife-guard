# Knife Guard

> The dip bid that refunds itself if the pool rugs before it fills.

**Track:** Trading & Financial Markets · **Hackathon:** Long Tail (CoinGecko × Superteam, Solana) · **Live demo:** https://longtail-knife-guard.vercel.app · **Demo video:** _TBD_

## What it does
Every rug checker checks once. Knife Guard keeps checking until your order fills, and refunds it on-chain if the pool rugs first.

You place a dip-buy bid into an on-chain escrow (devnet). A keeper watches the pool's price and liquidity through the CoinGecko API.
- If the price reaches your bid while the pool is healthy, the bid fills.
- If liquidity is pulled first, the program re-checks the rug rule on-chain and refunds you. A refund can only go to your own USDC account (an account constraint in the program).

**What you trust the keeper for.** The keeper signs the price and reserve it read from CoinGecko; there is no on-chain oracle. With that snapshot it can do only two things, and the program re-checks the rule for each: refund you (rule tripped) or fill (price reached your bid while the guard was clear; on devnet the escrow then goes to the treasury). A dishonest keeper could fill a bid at a made-up price, so every decision stores an `evidence_hash` on-chain, and the keeper saves the raw CoinGecko responses behind it in [`evidence/devnet/`](evidence/devnet/). Anyone can re-check them with `npm run verify-evidence -w keeper`, with no key needed.

Knife Guard is an *order type*: one user's bid, guarded on-chain. It is not an agent negotiating block trades, so it is a different product from Gecko OTC Desk (also in this hackathon). The two share no code.

### What the replay study found
We hash-froze a study protocol before computing anything, then replayed dip bids on real PumpSwap and Meteora DAMM v2 pools ([study/FREEZE.md](study/FREEZE.md), [results](study/results/SUMMARY.md)).

- **Rule v3 (the app's default, forward test):** a liquidity pull counts only if the price also falls at least 10%. It was frozen on Dec 12 *before* any v3 data existed and scored only on pools created after the freeze (317 bids kept, collected Dec 14).
  - **Refunded before the fill in 11 of the 40 rugs** a plain limit order would have bought into (28%), a median 48 min early.
  - **Late in 29 rugs:** in most of them the pull and the price crash landed in the same minute, faster than any poller can act.
  - **Cost: 14 of 57 good fills lost.** Of the non-rug bids a plain limit order would have filled, the guard refunded 14 first. The guard also trips on many other non-rug pools, but those bids would never have filled anyway, so nothing is lost there.
- **The first frozen rule (v1/v2, reserve drop alone):** refunded first in 22 of 53 rugs (42%), a median 2.4 h early, and lost 24 of 61 good fills.
- **What we'd change next (exploratory, not evidence):** waiting 2 minutes after the price touches the bid before filling would have refunded 29 of 40 rugs first, at the cost of 30 of 57 good fills. Untested forward; not shipped.


**Status:** deployed and running on Solana devnet (details below). Build history: [docs/PLAN.md](docs/PLAN.md), [docs/DEVLOG.md](docs/DEVLOG.md).
- **Works now, on Solana devnet:**
  - The app gives each visitor a burner wallet made in their browser, plus a test-USDC faucet.
  - Guarded bids are escrowed by the deployed program. Your browser signs place and cancel; the server only builds the transactions.
  - The keeper refunds or fills from live CoinGecko data, and the program re-checks every rule.
  - Every bid and transaction links to Solana Explorer. Also working: the replay study and Show the API.
- **The mock order book** (same rules, JSON file) stays for unit tests and offline keeper runs (`npm run keeper`).
- **Deploy:** one command from WSL, `bash scripts/wsl-deploy.sh`. A browser-only fallback uses Solana Playground. See [docs/DEPLOY.md](docs/DEPLOY.md).
- **First real refunds:** on Dec 12 a bid on Starknet / SOL was refunded on-chain three minutes after placement, when the price fell 97% ([tx](https://explorer.solana.com/tx/4cFeVYDNZ5hhFNC9VHYQhVdna68Pwdb1beHBoDAhkJvGHHpLZ3EfecQ6JABnuPpUT33KFvEN5hrvMNzLvGS9frkS?cluster=devnet)).

## Screenshots
| | |
|---|---|
| ![Hero: catch the dip, not the knife](docs/screenshots/1-hero.jpg) | **Catch the dip, not the knife.** One line on what it is, a live guard-status board, and the four steps: wallet, live pool, guard, bids. |
| ![A guarded bid on devnet](docs/screenshots/2-bid-timeline.jpg) | **A guarded bid on devnet.** A 25 test-USDC bid on a live mainnet pool (priced by CoinGecko), shown as a timeline: placed → guarding → fill or refund. Every keeper decision carries an evidence hash. |
| ![Replay: the forward-test numbers](docs/screenshots/3-replay-results.jpg) | **Would the guard have saved you?** The frozen v3 forward test: 11 of 40 rugs refunded before a plain limit order would have bought in, at a cost of 14 of 57 good fills. |
| ![Spin a real rug](docs/screenshots/4-spin-a-rug.jpg) | **Spin a real rug.** A rug from the study, replayed: CoinGecko `liquidity_events` (orange) trip the guard before a plain limit order would have filled. |

## How CoinGecko API is used
All calls run server-side (the API key never reaches the browser). The app's "Show the API" toggle lists every call made, with a hash of each response.

| Feature | Endpoint | Why |
|---|---|---|
| Price and liquidity | `/onchain/networks/solana/pools/{pool}`, `/pools/multi/{addresses}` | Current price and `reserve_in_usd` for each guarded pool |
| Rug signal | `/onchain/networks/solana/pools/{pool}/liquidity_events` | Liquidity add and remove events (PumpSwap, Meteora DAMM v2) |
| Guardable pools | `/onchain/networks/solana/dexes/{dex}/pools` | Lists pools on the supported DEXes |
| Replay price path | `/onchain/networks/solana/pools/{pool}/ohlcv/minute` | 1-minute price history for the replay study |

## How Solana is used
- **Anchor program (devnet):** `initialize`, `place`, `cancel`, `keeper_fill` and `guard_refund`. Each bid's USDC sits in a program-owned vault.
- **On-chain guard:** `guard_refund` re-checks the rug rule against the keeper's snapshot: the reserve is below the floor, or it dropped more than the allowed % **and** the price fell at least `min_price_drop_bps` (v3; 0 gives the first frozen rule). Stale snapshots (over 180 s) are rejected, and each decision records an `evidence_hash` on-chain. From Dec 13 the keeper also saves the raw CoinGecko responses behind each fill or refund in `evidence/devnet/`, and `npm run verify-evidence -w keeper` checks them against the hash in the devnet transaction. The two refunds on Dec 12 came before this: only their hashes are on-chain (`npm run verify-evidence -w keeper -- --tx <sig>` prints one).
- **Real pools, test money:** the guarded pools are live Solana **mainnet** pools priced from CoinGecko. The escrow is devnet test USDC from our own mint. A fill is recorded at the live mainnet price; no token is delivered.
- **Study freeze:** the replay protocol's hash is written to a devnet Memo before results are computed.
- **Program ID (devnet):** [`93YfAQJ3RfhCrKofsjHNFYZKbp98AytdyYPXHx7bCGNo`](https://explorer.solana.com/address/93YfAQJ3RfhCrKofsjHNFYZKbp98AytdyYPXHx7bCGNo?cluster=devnet) · [deploy tx](https://explorer.solana.com/tx/EaXucxRw4RAYsFJ7cZGawdk5fYvrSqAynh8eUTX9oE5UDsYdyZFwcHZy8SjP8AmdeFNkt3h3xiyS85vxWPpHAbe?cluster=devnet) · [initialize tx](https://explorer.solana.com/tx/3eM8vswrQg7rWrWninSaPfZ2Nn1LPuzLTxbsVoTq8J2bUzzqS5HF3E29fjvjH6sKnzxeJNpoHVs1PyV44Sf35eRd?cluster=devnet). Built as SBPF v3, the only version devnet accepts for new deploys.
- **Study freeze Memos:** v1, v2 and v3 are on devnet; links are in [study/FREEZE.md](study/FREEZE.md).
- **Keeper on devnet:** `npm run keeper:devnet` runs the same keeper loop against the deployed program. `npm run devnet -- list | place | tick` lists bids, places a guarded bid on a live pool, or runs one pass.

## Setup
Requires Node 20+. The program also needs Rust, the Solana CLI and Anchor 0.31. On Windows, install them in WSL ([docs/PLAN.md](docs/PLAN.md)).

```bash
npm install
cp .env.example .env          # add your CoinGecko API key (server-side only)
npm test                      # unit tests: guard rule, keeper decisions, the 9 program cases on the mock book, replay rules
npm run typecheck
npm run dev                   # web app on http://localhost:3000 (devnet; needs .data/devnet.json or deployments/devnet.json,
                              #   the keeper key at KEEPER_KEYPAIR_PATH, and FAUCET_KEYPAIR_PATH for the faucet)
npm run keeper:devnet         # keeper loop against the deployed program
npm run demo                  # place a demo bid on a live PumpSwap pool
npm run keeper:once           # one keeper pass over every open bid (npm run keeper to loop)
npm run find-pools -w keeper  # list live guardable pools
npm run study                 # re-run the frozen replay from cached inputs (no API key needed)
npm run collect               # re-collect the study inputs (needs the key; ~5 min)
npm run hash -w study         # print the protocol hashes for the freeze Memos
npm run snapshot -w study     # v3 forward study: record young listed pools (run a few times until Dec 14)
npm run collect -w study -- --v3   # v3 final collection (from Dec 14 06:00 UTC)
```

Program: the easiest route is `bash scripts/wsl-deploy.sh` ([docs/DEPLOY.md](docs/DEPLOY.md)). By hand, from a path without spaces, e.g. inside WSL:
```bash
anchor build && anchor keys sync && anchor build
anchor test --provider.cluster localnet     # the 9 cases in tests/knife_guard.test.ts
cargo test -p knife_guard                   # guard-rule unit test (same numbers as the TypeScript test)
solana config set --url devnet
anchor deploy --provider.cluster devnet
```

## Project tracking
- [Plan](docs/PLAN.md)
- [Devlog](docs/DEVLOG.md)
- [Tasks](docs/TASKS.md)
- [Decisions](docs/DECISIONS.md)

## License
MIT. See [LICENSE](LICENSE).

---
Data by [CoinGecko](https://www.coingecko.com/en/api)
