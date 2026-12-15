# Deploying Knife Guard to devnet

**Milestone:** program on devnet by **Dec 12, 23:59 UTC**. Devnet only; never mainnet.

**Budget:**
- Installing and building: 30–60 min.
- Fixing first-build errors: up to 1 h.
- Deploying: 10 min.

**Latest safe start:** 18:00 UTC. Start earlier if you can.

## Status (2026-12-12)
- **Toolchain:** installed in WSL: Rust, Solana CLI, avm with Anchor 0.31.1 active. Node is not in WSL; the program tests run from Windows Node (below).
- **Still needed:** `sudo apt-get install pkg-config libssl-dev libudev-dev`. The build has worked without these so far.
- **Deploy wallet:** devnet-only `FVNm2FZQNgF8JA8wQfAgvMwpXQikBdnwVcV7Vw3f8X1G` at `~/.config/solana/id.json`. It needs about **4 devnet SOL** from https://faucet.solana.com.
- **Build quirk:**
  - Anchor 0.31.1 pins Solana 2.1.0 (now in `Anchor.toml` `[toolchain] solana_version`, so it stops switching releases mid-build). Its platform tools (cargo 1.79) can't parse `block-buffer 0.12.2`, which needs edition2024.
  - Passing `--tools-version v1.58` to 2.1.0's `cargo-build-sbf` fails with "can't find crate for core".
  - **What works:** the `cargo-build-sbf` from the Solana **4.1.2** release (platform tools v1.54), called directly, then `anchor idl build` separately. The script does this. Override the release with `KG_SBF_RELEASE`.
  - Only one build at a time in WSL: the toolchain is shared.
- **Devnet accepts only SBPF v3** (SIMD-0500 is active). A v0 build fails with "sbpf_version required by the executable which are not enabled". The script builds with `--arch v3` (`KG_SBF_ARCH`) and deploys with the 4.1.2 `solana` CLI, since the 2.1.0 CLI can't parse a v3 ELF ("Offset or value is out of bounds"). A failed deploy leaves a buffer holding SOL: `solana program close --buffers --url devnet` recovers it.
- **Deployed 2026-12-12:** program `93YfAQJ3RfhCrKofsjHNFYZKbp98AytdyYPXHx7bCGNo`; addresses are in the git-ignored `.data/devnet.json`.
- **Localnet tests:** 9/9 pass against the deployed SBPF v3 build. `scripts/wsl-localnet.sh` uses the 4.1.2 validator, because 2.1.0 cannot run v3.

## Route A: WSL (recommended)

### Step 1. Install the toolchain (once, about 20–30 min)
Open PowerShell and run `wsl -d Ubuntu`, then:

```bash
sudo apt-get update && sudo apt-get install -y build-essential pkg-config libudev-dev libssl-dev llvm libclang-dev protobuf-compiler curl git rsync
curl --proto '=https' --tlsv1.2 -sSfL https://solana-install.solana.workers.dev | bash
source ~/.bashrc
avm install 0.31.1 && avm use 0.31.1
rustc --version && solana --version && anchor --version      # expect anchor-cli 0.31.1
command -v node || (curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash && source ~/.bashrc && nvm install 22)
```

The installer at `solana-install.solana.workers.dev` is the one in the Solana docs (Installation page). It installs Rust, the Solana CLI and Anchor. The last line installs Node.js only if the installer did not, because the program tests need it.

### Step 2. Create and fund the deploy wallet
```bash
cd "/mnt/c/path/to/knife-guard"
bash scripts/wsl-deploy.sh --wallet-only
```

This creates a **devnet-only** wallet at `~/.config/solana/id.json` and prints its address. It then tries the airdrop.

The deploy needs about **4 devnet SOL**. If the airdrop is rate-limited, paste the address into https://faucet.solana.com: choose devnet and sign in with GitHub to get 5 SOL. Devnet SOL is free and has no value.

### Step 3. Build and test (no SOL needed)
```bash
bash scripts/wsl-deploy.sh --no-deploy     # keys sync, build (tools v1.58), IDL, Rust tests
bash scripts/wsl-localnet.sh               # local validator with the program loaded (leave it running)
```
Then, from Windows in the repo folder: `npm run test:program` (the 9 program cases; localnet only, using a throwaway wallet).

### Step 4. Deploy and initialize: one command, once the wallet is funded
```bash
bash scripts/wsl-deploy.sh
```
The script stops before deploying unless the deploy wallet has at least 4 SOL.

In order, the script:
1. Copies the repo to `~/knife-guard-build`, because the Windows path has spaces.
2. Runs `anchor build`, `anchor keys sync`, then `anchor build` again.
3. Copies the real program ID and the IDL back to the repo.
4. Runs the Rust unit tests.
5. Runs the 9 program tests on a local validator.
6. Runs `anchor deploy --provider.cluster devnet`.
7. Runs `scripts/init-devnet.ts`, which creates:
   - the test-USDC mint
   - the treasury
   - the keeper keypair (git-ignored), funded with 0.3 SOL

   It then calls `initialize` and sends the three study freeze Memos. Their signatures are written into `study/FREEZE.md`.

The script is safe to re-run: steps that already finished are skipped. `--skip-tests` skips the local-validator tests if they block the deploy. Run them afterwards.

**If the build fails,** paste the first error into the Knife Guard session. The source has not been compiled before, so a few small fixes are expected.

## Route B: Solana Playground fallback (if WSL fails)
Use this if the WSL install or build fails, or takes longer than 1 hour. It needs only a browser.

1. Open https://beta.solpg.io and create a new **Anchor** project.
2. Replace `src/lib.rs` with `programs/knife_guard/src/lib.rs`. Playground fills in `declare_id!` on build.
3. Bottom left, click **Not connected** to create the Playground wallet, then save its keypair (wallet menu → Export).
   - Fund it: run `solana airdrop 2` in the Playground terminal, or use https://faucet.solana.com with its address.
4. In the Playground terminal, run `build`, then `deploy`. Note the program ID that is printed.
5. **Initialize and send the Memos:** paste `scripts/playground-client.ts` into `client/client.ts` and press **Run**.
   - Copy the printed `devnet.json` into `.data/devnet.json`.
   - Copy the keeper secret into `keeper/keeper-devnet-keypair.json` (git-ignored).
   - Paste the Memo links into `study/FREEZE.md`.
6. Export the IDL (Build & Deploy tab → IDL → Export) to `shared/src/idl/knife_guard.json`.

   If the exported IDL has no top-level `"address"` field, it is in the pre-0.30 format. Tell the Knife Guard session: the keeper client will need the IDL converted. That is a 10-minute fix.

**Known Playground differences:**
- Playground may use an older Anchor version than 0.31.
- If the build fails on `ctx.bumps.config` or `#[derive(InitSpace)]`, report the error.
- The program logic does not depend on 0.31-only features.
- The 9 program tests do not run in Playground. Run them later in WSL, or rely on the mirror tests (`npm test`).

## After deploy (either route)
- Add `KNIFE_GUARD_PROGRAM_ID`, `TEST_USDC_MINT` and `KEEPER_KEYPAIR_PATH` to `.env`. `init-devnet` prints these lines.
- Fill in the program ID and explorer link in the README under "How Solana is used".
- Next build step: the keeper's `AnchorExecutor` and wallet connect (docs/TASKS.md).
