# Hosting the live demo (devnet)

The app is ready to host on Vercel's free tier. Nothing here is live until the steps below are done.

## What runs where
| Part | Where | Keys it holds |
|---|---|---|
| Web app + API routes | Vercel (Root Directory `app`) | CoinGecko key; keeper key; dedicated faucet key (env vars) |
| Keeper passes | GitHub Actions every 5 min → `GET /api/keeper/tick` (+ a daily Vercel cron as a backstop; Hobby crons are daily only) | none (only `CRON_SECRET`) |
| Deploy wallet (upgrade authority) | stays on the builder's machine | **never on the server**: the app refuses it when `VERCEL` is set |

## One-time steps
1. **Dedicated faucet key** (needs the user's OK).
   - Create a new devnet keypair.
   - From the deploy wallet: move the test-USDC mint authority to it with `spl-token authorize <mint> mint <new key> --url devnet`.
   - Send it about 1 devnet SOL for the 0.01 SOL drips.
   - The test-USDC mint is in `deployments/devnet.json`.
2. **Vercel project.** Import the GitHub repo and set Root Directory to `app`. `app/vercel.json` sets the install command (`cd .. && npm ci`, for the npm workspaces) and the build command.
3. **Env vars** (Vercel → Settings → Environment Variables, encrypted):
   - `COINGECKO_API_KEY`
   - `SOLANA_RPC_URL=https://api.devnet.solana.com`
   - `KEEPER_KEYPAIR_JSON` (the contents of `keeper/keeper-devnet-keypair.json`)
   - `FAUCET_KEYPAIR_JSON` (the dedicated key from step 1)
   - `FAUCET_MIN_SOL=0.2`
   - `CRON_SECRET` (a long random string)
4. **Scheduled keeper.** In GitHub → Settings → Secrets and variables → Actions:
   - add the variable `KEEPER_TICK_URL=https://<app>.vercel.app/api/keeper/tick`
   - add the secret `CRON_SECRET` (the same value as on Vercel)

   `.github/workflows/keeper-tick.yml` then runs every 5 minutes. It does nothing while the variable is unset.
5. **Check:**
   - Open the URL and use the faucet: test USDC arrives.
   - Place a small bid, then press "Run keeper": a pass is reported.
   - Run `curl -H "Authorization: Bearer $CRON_SECRET" <url>/api/keeper/tick`: it returns reports. Without the header it returns 401.
6. **Stop the local keeper** (`npm run keeper:devnet`) once the hosted one runs. Two keepers would race for the same bids. The program rejects the second close, but it wastes fees.

## Limits built in
- **`POST /api/keeper/tick`** (the UI button) is open, but runs at most one pass every 20 s per server instance.
- **`GET /api/keeper/tick`** needs `Authorization: Bearer $CRON_SECRET`.
- **The faucet** allows one request per wallet every 10 minutes, 3 per IP per hour and 60 per hour per instance. It stops dripping SOL at `FAUCET_MIN_SOL`.
  - These limits are kept in memory, so they're best effort and reset when an instance restarts. That's fine for valueless devnet tokens.
- **Evidence bundles:** on Vercel, a pass writes them to `/tmp` (not kept). The on-chain `evidence_hash` is still recorded.
  - To publish re-checkable bundles, run `npm run keeper:devnet` locally and commit `evidence/devnet/`.
  - Do this only with the hosted ticks stopped, or the two keepers will race.

## Read-only fallback
If hosting is not approved, the README links still let a judge check the real devnet transactions:
- the program
- the refunds
- the freeze Memos
- `npm run verify-evidence -w keeper`

None of these needs a key.
