# Hosting the live demo (devnet)

The app is ready to host on Vercel's free tier. Nothing here is live until the steps below are done.

## What runs where
| Part | Where | Keys it holds |
|---|---|---|
| Web app + API routes | Vercel (Root Directory `app`) | CoinGecko key; keeper key; dedicated faucet key (env vars) |
| Keeper passes | GitHub Actions every 5 min → `GET /api/keeper/tick` (+ a daily Vercel cron as a backstop; Hobby crons are daily only) | none (only `CRON_SECRET`) |
| Deploy wallet (upgrade authority) | stays on the builder's machine | **never on the server**: the app refuses it when `VERCEL` is set |

## One-time steps
1. **Dedicated faucet key: done (Dec 15).**
   - New devnet key `2Rq2CZN87hk6tUafgR9SQTAxesawY6fhja59FsfA7NmH`, saved at `keeper/faucet-devnet-keypair.json` (git-ignored).
   - It now holds the test-USDC mint authority, and the deploy wallet sent it 0.5 devnet SOL in one transaction ([tx](https://explorer.solana.com/tx/3GohNz3xoRos7ifNwzQidzHM9bXv2BF1qgHJQ8phTYX634dx9TNJRJEL9B4b3y7xV51GJtSmritrihR9qtQnmB4h?cluster=devnet)).
   - The keeper key stays `AR4FSGJfp9bN9AFyKvAaNFDm5yAqhs2N1M1T7Y13D82w`. It's fixed in the on-chain config, and the deploy wallet is not a hot key.
2. **Vercel project** (you log in yourself; the free Hobby plan is enough):
   1. Go to vercel.com and choose **Sign Up / Log in → Continue with GitHub**.
   2. Choose **Add New… → Project**. Under "Import Git Repository", find `longtail-knife-guard` and click **Import**. If it isn't listed, click "Adjust GitHub App Permissions" and allow that repo.
   3. On "Configure Project":
      - Set **Root Directory**: click **Edit** and choose `app`. Leave "Include files outside the root directory" **on**, because the app reads `shared/`, `study/results/` and `deployments/`.
      - Framework is Next.js, detected automatically. Leave the build and install commands as they are: `app/vercel.json` sets them.
   4. Open **Environment Variables** on the same screen and add each row of the table below, with Environment set to "Production" (all of them is fine too).
   5. Click **Deploy** and wait for "Congratulations". Copy the URL, e.g. `https://longtail-knife-guard.vercel.app`.
   6. If the build fails, open **Deployments → the failed one → Build Logs** and send the last 30 lines to the builder chat.
3. **Env vars** (Vercel → Project → Settings → Environment Variables; they are encrypted):

   | Name | Value |
   |---|---|
   | `COINGECKO_API_KEY` | your CoinGecko key (the same as in the local `.env`) |
   | `COINGECKO_API_BASE` | `https://pro-api.coingecko.com/api/v3` |
   | `SOLANA_RPC_URL` | `https://api.devnet.solana.com` |
   | `KEEPER_KEYPAIR_JSON` | the whole contents of `keeper/keeper-devnet-keypair.json` (one line, `[12,34,…]`) |
   | `FAUCET_KEYPAIR_JSON` | the whole contents of `keeper/faucet-devnet-keypair.json` |
   | `FAUCET_MIN_SOL` | `0.2` |
   | `CRON_SECRET` | a long random string (see below) |
   | `KG_DATA_DIR` | `/tmp/kg-data` (the deploy is read-only except `/tmp`) |

   To copy a key file without showing it on screen, run this in PowerShell from the repo folder, then paste into the Value box:
   `Get-Content keeper\faucet-devnet-keypair.json -Raw | Set-Clipboard`
   To make a CRON_SECRET:
   `-join ((1..48) | % { '{0:x}' -f (Get-Random -Max 16) }) | Set-Clipboard`
   Keep it in the clipboard (or a password manager) for step 4.
   After changing env vars, redeploy: **Deployments → ⋯ on the latest → Redeploy**.
4. **Scheduled keeper.** On GitHub: repo → **Settings → Secrets and variables → Actions**.
   - **Variables** tab → **New repository variable**: Name `KEEPER_TICK_URL`, Value `https://<your-app>.vercel.app/api/keeper/tick`.
   - **Secrets** tab → **New repository secret**: Name `CRON_SECRET`, Value the same string as on Vercel.

   `.github/workflows/keeper-tick.yml` then runs every 5 minutes. Until the variable is set, the job is skipped (not failed). To try it at once: **Actions → keeper-tick → Run workflow**.
5. **Check:**
   - Open the URL and use the faucet: test USDC arrives.
   - Place a small bid, then press "Run keeper": a pass is reported.
   - Run `curl -H "Authorization: Bearer $CRON_SECRET" <url>/api/keeper/tick`: it returns reports. Without the header it returns 401.
   - Put the URL in the README ("Live demo") and the Earn submission.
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
