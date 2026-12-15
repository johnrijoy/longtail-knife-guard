#!/usr/bin/env bash
# Starts a local validator in WSL with the built Knife Guard program preloaded,
# so the program tests can run from Windows Node (npm run test:program).
# Needs a build first: bash scripts/wsl-deploy.sh --no-deploy. Costs no SOL.
# Stop with Ctrl+C.
set -euo pipefail
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$HOME/.avm/bin:$PATH"
# The deployed build is SBPF v3; the 2.1.0 validator cannot run it, so use the release that built it.
SBF_RELEASE="${KG_SBF_RELEASE:-4.1.2}"
REL_BIN="$HOME/.local/share/solana/install/releases/$SBF_RELEASE/solana-release/bin"
[ -x "$REL_BIN/solana-test-validator" ] && export PATH="$REL_BIN:$PATH"
solana-test-validator --version
WORK="$HOME/knife-guard-build"
SO="$WORK/target/deploy/knife_guard.so"
KP="$WORK/target/deploy/knife_guard-keypair.json"
[ -f "$SO" ] || { echo "No build at $SO. Run: bash scripts/wsl-deploy.sh --no-deploy"; exit 1; }
PROGRAM_ID="$(solana address -k "$KP")"
echo "Local validator with program $PROGRAM_ID on http://127.0.0.1:8899"
exec solana-test-validator --reset --quiet --ledger "$WORK/test-ledger" --bpf-program "$PROGRAM_ID" "$SO"
