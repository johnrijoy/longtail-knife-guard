#!/usr/bin/env bash
# Knife Guard: one-command devnet deploy from WSL (Ubuntu).
#
#   bash scripts/wsl-deploy.sh               # build, keys sync, tests, deploy, init, memos
#   bash scripts/wsl-deploy.sh --no-deploy   # build + tests only (needs no SOL)
#   bash scripts/wsl-deploy.sh --skip-tests
#   bash scripts/wsl-deploy.sh --wallet-only # just create/show the deploy wallet and its balance
#
# Build note (2026-12-12): Solana 2.1.0 (what Anchor 0.31.1 pins) ships platform
# tools with cargo 1.79, which cannot parse a dependency that needs edition2024
# (block-buffer 0.12.2). Forcing newer tools through 2.1.0's cargo-build-sbf fails
# ("can't find crate for core", sbf-solana-solana). What works: the cargo-build-sbf
# from the Solana 4.1.2 release (platform tools v1.54), called directly, then the
# IDL built separately with `anchor idl build`. Override with KG_SBF_RELEASE.
#
# Run it from the repo folder inside WSL, e.g.
#   cd "/mnt/c/Users/<you>/.../projects/knife-guard" && bash scripts/wsl-deploy.sh
#
# The repo path has spaces, which break Rust builds, so the script builds in a copy
# at ~/knife-guard-build and copies the results back:
#   programs/knife_guard/src/lib.rs and Anchor.toml (real program id after keys sync),
#   shared/src/idl/ (IDL + types), .data/deploy/knife_guard-keypair.json (program keypair, git-ignored).
# Devnet only. Never mainnet.
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="$HOME/knife-guard-build"
WALLET="$HOME/.config/solana/id.json"
MIN_SOL=3
SBF_RELEASE="${KG_SBF_RELEASE:-4.1.2}"
# Devnet has SIMD-0500 active: only SBPF v3 programs can be deployed (v0-v2 refused with
# "sbpf_version required by the executable which are not enabled").
SBF_ARCH="${KG_SBF_ARCH:-v3}"
SBF_BIN="$HOME/.local/share/solana/install/releases/$SBF_RELEASE/solana-release/bin/cargo-build-sbf"
SKIP_TESTS=0
WALLET_ONLY=0
NO_DEPLOY=0
for a in "$@"; do
  case "$a" in
    --skip-tests) SKIP_TESTS=1 ;;
    --wallet-only) WALLET_ONLY=1 ;;
    --no-deploy) NO_DEPLOY=1 ;;
    *) echo "unknown option $a"; exit 1 ;;
  esac
done

step() { printf '\n==> %s\n' "$*"; }
# Non-login shells (e.g. `wsl -- bash script`) may not have the toolchain on PATH.
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$HOME/.avm/bin:$PATH"
need() { command -v "$1" >/dev/null 2>&1 || { echo "Missing '$1'. $2"; exit 1; }; }

need solana "Install the Solana toolchain first: see docs/DEPLOY.md, step 1."
need solana-keygen "Install the Solana toolchain first: see docs/DEPLOY.md, step 1."

step "Devnet wallet"
solana config set --url devnet >/dev/null
if [ ! -f "$WALLET" ]; then
  solana-keygen new --no-bip39-passphrase --silent --outfile "$WALLET"
  echo "Created a new DEVNET-ONLY deploy wallet at $WALLET"
fi
ADDR="$(solana address)"
echo "Deploy wallet address: $ADDR"
bal() { solana balance --lamports 2>/dev/null | awk '{print int($1/1000000000)}'; }
BAL="$(bal)"
echo "Balance: ${BAL} SOL (need about ${MIN_SOL})"
if [ "$BAL" -lt "$MIN_SOL" ]; then
  echo "Trying the devnet airdrop (rate-limited; may fail)..."
  for _ in 1 2; do solana airdrop 2 >/dev/null 2>&1 || true; sleep 2; done
  BAL="$(bal)"
  echo "Balance now: ${BAL} SOL"
fi
if [ "$WALLET_ONLY" = 1 ]; then exit 0; fi

need cargo "Install Rust: see docs/DEPLOY.md, step 1."
need anchor "Install Anchor 0.31.1 with avm: see docs/DEPLOY.md, step 1."
anchor --version | grep -q "0.31" || echo "WARNING: anchor $(anchor --version) is not 0.31.x; Anchor.toml pins 0.31.1."

step "Copy sources to $WORK"
mkdir -p "$WORK"
rsync -a --delete \
  --exclude node_modules --exclude .next --exclude target --exclude .anchor --exclude test-ledger \
  --exclude .env --exclude .data --exclude study/data --exclude study/results \
  "$SRC/" "$WORK/"
# Keep the program keypair stable across runs (it decides the program id).
if [ -f "$SRC/.data/deploy/knife_guard-keypair.json" ] && [ ! -f "$WORK/target/deploy/knife_guard-keypair.json" ]; then
  mkdir -p "$WORK/target/deploy"
  cp "$SRC/.data/deploy/knife_guard-keypair.json" "$WORK/target/deploy/"
fi
cd "$WORK"

build_program() {
  if [ -x "$SBF_BIN" ]; then
    "$SBF_BIN" --manifest-path programs/knife_guard/Cargo.toml --sbf-out-dir target/deploy --arch "$SBF_ARCH"
  else
    echo "No cargo-build-sbf at $SBF_BIN; install it with: agave-install init $SBF_RELEASE (then re-run)."
    exit 1
  fi
  mkdir -p target/idl target/types
  anchor idl build -o target/idl/knife_guard.json -t target/types/knife_guard.ts
}
step "anchor keys sync (creates the program keypair on the first run) + build with cargo-build-sbf from Solana $SBF_RELEASE"
if [ ! -f target/deploy/knife_guard-keypair.json ]; then
  mkdir -p target/deploy
  solana-keygen new --no-bip39-passphrase --silent --outfile target/deploy/knife_guard-keypair.json
fi
anchor keys sync
build_program
PROGRAM_ID="$(solana address -k target/deploy/knife_guard-keypair.json)"
echo "Program id: $PROGRAM_ID"

step "Copy program id, IDL and program keypair back to the repo"
cp programs/knife_guard/src/lib.rs "$SRC/programs/knife_guard/src/lib.rs"
cp Anchor.toml "$SRC/Anchor.toml"
mkdir -p "$SRC/shared/src/idl" "$SRC/.data/deploy"
cp target/idl/knife_guard.json "$SRC/shared/src/idl/knife_guard.json"
cp target/types/knife_guard.ts "$SRC/shared/src/idl/knife_guard.ts"
cp target/deploy/knife_guard-keypair.json "$SRC/.data/deploy/knife_guard-keypair.json"

step "Rust unit tests (guard rule)"
cargo test -p knife_guard --lib

if [ "$SKIP_TESTS" = 0 ]; then
  if command -v node >/dev/null 2>&1; then
    step "Program tests on a local validator (9 cases)"
    npm install --no-workspaces --no-audit --no-fund >/dev/null
    anchor test --skip-build --provider.cluster localnet
  else
    echo
    echo "Node is not installed in WSL. Run the program tests from Windows instead:"
    echo "  WSL:      bash scripts/wsl-localnet.sh        (local validator with the program loaded)"
    echo "  Windows:  npm run test:program                (in the repo folder)"
  fi
fi

if [ "$NO_DEPLOY" = 1 ]; then
  step "Built and tested; --no-deploy given, stopping before deploy."
  echo "Program id: $PROGRAM_ID"
  exit 0
fi

step "Funding check before deploy"
BAL="$(bal)"
echo "Deploy wallet $ADDR has ${BAL} SOL (need ${MIN_SOL})."
if [ "$BAL" -lt "$MIN_SOL" ]; then
  echo "Not enough devnet SOL. Fund $ADDR at https://faucet.solana.com (devnet, sign in with GitHub for 5 SOL),"
  echo "then run this script again (the build is cached, so it is quick)."
  exit 2
fi

step "Deploy to devnet"
# Explicit max length (the program's size + 10%) keeps the rent at about 2.4 SOL; the
# default can reserve twice the size. Upgrades that grow the program need
# `solana program extend` first.
# The 2.1.0 CLI cannot parse SBPF v3 ELFs, so deploy with the same release that built it.
export PATH="$(dirname "$SBF_BIN"):$PATH"
solana --version
SO_SIZE="$(stat -c %s target/deploy/knife_guard.so)"
if solana program show "$PROGRAM_ID" --url devnet >/dev/null 2>&1; then
  echo "Program already deployed; upgrading in place."
  solana program deploy target/deploy/knife_guard.so --program-id target/deploy/knife_guard-keypair.json --url devnet
else
  solana program deploy target/deploy/knife_guard.so --program-id target/deploy/knife_guard-keypair.json \
    --max-len "$((SO_SIZE * 11 / 10))" --url devnet
fi
echo "Balance after deploy: $(solana balance --url devnet)"
echo "Explorer: https://explorer.solana.com/address/$PROGRAM_ID?cluster=devnet"

step "Initialize (test USDC mint, treasury, keeper) and send the study freeze Memos"
if command -v node >/dev/null 2>&1; then
  [ -d node_modules/@coral-xyz/anchor ] || npm install --no-workspaces --no-audit --no-fund >/dev/null
  KG_REPO="$SRC" npx tsx scripts/init-devnet.ts --wallet "$WALLET"
else
  WINPATH="$(wslpath -w "$WALLET" 2>/dev/null || echo "$WALLET")"
  echo "Node is not in WSL. Run this from Windows PowerShell in the repo folder instead:"
  echo "  npm run init:devnet -- --wallet \"$WINPATH\""
fi

step "Done"
echo "Program id: $PROGRAM_ID"
echo "Next: put KNIFE_GUARD_PROGRAM_ID=$PROGRAM_ID in .env, then read .data/devnet.json for the mint and keeper."
