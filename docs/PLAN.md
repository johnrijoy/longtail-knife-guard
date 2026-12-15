# Knife Guard: build plan

**Track:** Trading & Financial Markets.
**Deadline:** Dec 15, 23:59 UTC.
**Network:** devnet only, on a strict $0 budget.

**Sources:**
- `brainstorm-r6/trading_top5.md` §1
- `brainstorm-r6/trading.md`, final-judge conditions
- `DATA_CHECKS.md` (all in the research root)

## 1. Goal and pitch
"Every rug checker checks once. Knife Guard keeps checking until your order fills, and can only ever refund you."

How it works:
- A dip-buy bid waits in a devnet escrow.
- If the pool is drained before the bid fills, the keeper asks the program for a refund.
- The program re-checks the rug rule itself, and it can only send the money back to the owner.

**Judged:** 47/70 as an idea. About 50 is reachable if the conditions in §10 are met.

## 2. User story
Maya is a part-time memecoin trader who lost $400 to a "dip" that was really the developers emptying the pool.
- She places a $50 guarded dip bid.
- If the pool's reserves collapse overnight, she wakes up to a refund instead of a dead bag.

## 3. Architecture
| Part | Folder | What it does |
|---|---|---|
| Anchor program | `programs/knife_guard` | `initialize` (one-time), then `place`, `cancel`, `keeper_fill`, `guard_refund`. Bid PDA plus a USDC vault PDA. The rug rule is re-checked on-chain. A keeper snapshot older than 180 s is rejected. |
| Keeper | `keeper/` | Polls CoinGecko for the watched pools, runs `decide()`, and signs `keeper_fill` or `guard_refund` with its devnet key. It can never move funds anywhere except to the owner or the treasury, on the program's checks. |
| Shared | `shared/` | Server-only CoinGecko client (key from `.env`, every call logged with a sha256), plus the guard rule mirrored from Rust. |
| Study | `study/` | The backwards replay. It will not run until the protocol is frozen (§6). |
| UI | `app/` (Next.js) | Wallet connect (devnet), a test-USDC faucet, placing and cancelling a bid, bid status, the "Spin a real rug" replay, the Show-the-API toggle, and "Data by CoinGecko" on every screen. The key is used only in API routes. |

## 4. CoinGecko endpoints
All confirmed with the Analyst key in DATA_CHECKS on Dec 10.

| Endpoint | Use | Notes |
|---|---|---|
| `/onchain/networks/solana/pools/{pool}` and `pools/multi/{a,b,…}` | Price, `reserve_in_usd`, `pool_created_at` | Current values only; there is no reserve history |
| `/onchain/networks/solana/pools/{pool}/liquidity_events` | Rug signal (remove events with USD amounts, `tx_hash`, `block_timestamp`) | GO, but **sparse**. Only `pumpswap` and `meteora-damm-v2`, from May 2026. Pair it with reserve and price drops |
| `/onchain/networks/solana/dexes/{pumpswap|meteora-damm-v2}/pools` | The guardable universe; `keeper find-pools` | Verified live Dec 10 |
| `/onchain/networks/solana/pools/{pool}/ohlcv/{minute|hour|day}` | Price path for the replay | Second-level data is unverified |
| `/onchain/networks/solana/wallets/{a}/transfers` | **Stretch only:** insider-transfer signal | GO (no native SOL) |

**Gotcha:** the pool `trades` endpoint probably covers recent trades only. Verify that before relying on it for replays.

## 5. Solana design (devnet)
**Test USDC:** our own SPL mint, handed out by a faucet API route that uses a devnet key.

**Bid:**
- seeds `[bid, owner, bid_id]`
- vault seeds `[vault, bid]`
- prices are USD × 10¹²; reserves are whole USD

**Rug rule:** the guard trips if either holds:
- `reserve_now < floor`
- `reserve_now·10⁴ < reserve_at_place·(10⁴ − max_drop_bps)`

**Fill:** moves the escrowed USDC to the treasury and *records* the token amount at the attested price. On devnet this is not a real swap, and the README says so.

**Keeper authority:** the keeper is the config signer. Each decision carries an `evidence_hash` (sha256 of the cached CoinGecko responses), so anyone can re-check it.

## 6. Replay study and freeze
1. Fill in `study/protocol.json` before looking at any outcomes:
   - the sample rule
   - the rug definition
   - the bid definition
   - the guard parameters
   - the lag assumption
   - the controls
2. `npm run hash -w study` gives the protocol hash. Send the memo `knife-guard-study-v1 <hash>` on devnet. Record the signature and time in `study/FREEZE.md`.
3. **Freeze by Dec 11 12:00 UTC.** Only after that run `npm run study`, which outputs:
   - the confusion matrix (caught early / caught late / false refund / missed)
   - a lead-time histogram
   - cached data, so judges can rerun it without a key

## 7. Demo script (3 minutes or less)
| Time | What's on screen |
|---|---|
| 0:00–0:15 | **Hook.** A plain limit order filling into a rug, then Knife Guard refunding. |
| 0:15–0:50 | Connect a wallet, get test USDC, place a guarded bid on a real pool, turn on Show the API. |
| 0:50–1:40 | **"Spin a real rug":** a random rug from the frozen sample plays, with a marker where the refund would fire. Then a live devnet `guard_refund` transaction on the explorer. |
| 1:40–2:20 | The confusion matrix and lead times, and the Memo proving the freeze. |
| 2:20–2:45 | The honest-limits panel: refund-only keeper; data lag means one-transaction pulls can win; how often that happened. |
| 2:45–3:00 | "An order type CoinGecko's Solana trading product could ship." Data by CoinGecko. |

## 8. README and submission checklist
From `HACKATHON_BRIEF.md`:
- **README sections:** setup, `.env.example`, "How CoinGecko API is used", "How Solana is used" (with the program ID and an explorer link), 2–4 screenshots, live demo link, video link.
- **The rest:**
  - MIT license
  - "Data by CoinGecko" wherever data is shown
  - a public repo with no secrets (`git grep -iE "api[_-]?key|secret|private"`)
  - a video of 3 minutes or less with a public link
  - the Superteam Earn form submitted
  - a README note on what is new since Dec 1
- One README line on how this differs from the Agents entry, Gecko OTC Desk: a guarded order type versus an agent-negotiated block trade. **No silent code sharing.**

## 9. Risks and switch rule
| Risk | Fix |
|---|---|
| Scope creep (estimated 19 h against a 16 h budget) | Hold the scope at the 4 instructions plus one replay screen. Insider signal only if everything else is done by Dec 13 |
| Sparse events | Combine with reserve and price drops; state which DEXes are covered |
| Keeper trust and lag | Refund-only authority, rechecked on-chain; publish the "caught late" count |
| Mock token caps the score | Make the labelled real-data replay central |
| No toolchain yet | Install today (see README) |

**Switch rule:** move to **Leak-Out Vesting v2** if any of these happens:
- the program is not on devnet by **Dec 12 23:59 UTC**
- the events data fails the check
- the AI Agents track commits to an overlapping rug product

The scaffold and keeper carry over.

## 10. Schedule (UTC)
| When | Task | Hours |
|---|---|---|
| Dec 10 | Scaffold (done). Install Rust, Solana and Anchor in WSL. First `anchor build`; fix compile errors | 2 |
| Dec 11, by 12:00 | Fill in the protocol, hash it, **send the freeze Memo** | 1 |
| Dec 11 | Program tests (8 cases in `tests/README.md`); keeper reads bids and sends transactions | 5 |
| **Dec 12, by 23:59** | **Milestone: program deployed on devnet**; faucet; end-to-end refund on devnet | 3 |
| Dec 13 | Run the study; UI for place, cancel and status; "Spin a real rug"; Show the API | 4 |
| Dec 14 | Hosting (Vercel), README, screenshots, honest-limits panel; stretch: insider signal | 2.5 |
| Dec 15 | Video, secret scan, make the repo public, submit by about 18:00 UTC (buffer) | 2.5 |
