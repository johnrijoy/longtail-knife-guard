// One-time devnet setup after `anchor deploy`:
//  1. creates the test-USDC mint (6 decimals) with the deploy wallet as mint authority
//  2. creates the treasury token account (where fills go)
//  3. creates the keeper keypair (keeper/keeper-devnet-keypair.json, git-ignored) and funds it
//  4. calls `initialize(keeper)`
//  5. sends the study freeze Memos (v1, v2, v3) and writes their signatures into study/FREEZE.md
// Writes .data/devnet.json (addresses only, no secrets). Safe to re-run: finished steps are skipped.
//
//   npx tsx scripts/init-devnet.ts --wallet <path to the deploy keypair json>
// Devnet only: refuses any other cluster.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import * as anchor from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { createMint, createAccount } from "@solana/spl-token";
import { createHash } from "node:crypto";

// Run from the repo root (wsl-deploy.sh sets KG_REPO).
const ROOT = process.env.KG_REPO ?? process.cwd();
const RPC = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const STATE = resolve(ROOT, ".data", "devnet.json");
const KEEPER_PATH = resolve(ROOT, "keeper", "keeper-devnet-keypair.json");

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const loadKp = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8"))));

async function main() {
  if (!/devnet/.test(RPC)) throw new Error(`Refusing to run against ${RPC}: devnet only.`);
  const walletPath = arg("--wallet") ?? resolve(process.env.HOME ?? "", ".config/solana/id.json");
  const payer = loadKp(walletPath);
  const conn = new Connection(RPC, "confirmed");
  const provider = new anchor.AnchorProvider(conn, new anchor.Wallet(payer), { commitment: "confirmed" });
  const idlPath = [resolve(ROOT, "shared/src/idl/knife_guard.json"), resolve(ROOT, "target/idl/knife_guard.json")].find(existsSync);
  if (!idlPath) throw new Error("No IDL found. Run scripts/wsl-deploy.sh (it copies the IDL to shared/src/idl).");
  const idl = JSON.parse(readFileSync(idlPath, "utf8"));
  const program = new anchor.Program(idl, provider);
  const state: Record<string, any> = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {};
  const save = () => {
    mkdirSync(resolve(ROOT, ".data"), { recursive: true });
    writeFileSync(STATE, JSON.stringify(state, null, 2));
  };
  state.cluster = "devnet";
  state.programId = program.programId.toBase58();
  state.deployWallet = payer.publicKey.toBase58();
  console.log(`program ${state.programId}\ndeploy wallet ${state.deployWallet}`);

  if (!state.usdcMint) {
    state.usdcMint = (await createMint(conn, payer, payer.publicKey, null, 6)).toBase58();
    save();
    console.log(`test USDC mint ${state.usdcMint}`);
  }
  const usdcMint = new PublicKey(state.usdcMint);
  if (!state.treasury) {
    state.treasury = (await createAccount(conn, payer, usdcMint, payer.publicKey, Keypair.generate())).toBase58();
    save();
    console.log(`treasury ${state.treasury}`);
  }

  let keeper: Keypair;
  if (existsSync(KEEPER_PATH)) keeper = loadKp(KEEPER_PATH);
  else {
    keeper = Keypair.generate();
    writeFileSync(KEEPER_PATH, JSON.stringify(Array.from(keeper.secretKey)));
    console.log(`keeper keypair written to ${KEEPER_PATH} (git-ignored)`);
  }
  state.keeper = keeper.publicKey.toBase58();
  if ((await conn.getBalance(keeper.publicKey)) < 0.1 * LAMPORTS_PER_SOL) {
    await sendAndConfirmTransaction(conn, new Transaction().add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: keeper.publicKey, lamports: 0.3 * LAMPORTS_PER_SOL })), [payer]);
    console.log("keeper funded with 0.3 SOL");
  }

  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], program.programId);
  state.config = config.toBase58();
  if (!(await conn.getAccountInfo(config))) {
    const sig = await program.methods
      .initialize(keeper.publicKey)
      .accountsPartial({ admin: payer.publicKey, config, usdcMint, treasury: new PublicKey(state.treasury), systemProgram: SystemProgram.programId })
      .rpc();
    state.initializeTx = sig;
    console.log(`initialize ${sig}`);
  }
  save();

  // Study freeze Memos: the hash of each protocol file (LF line endings).
  state.memos = state.memos ?? {};
  const freezePath = resolve(ROOT, "study", "FREEZE.md");
  let freeze = readFileSync(freezePath, "utf8");
  for (const [v, file] of [["v1", "protocol-v1.json"], ["v2", "protocol.json"], ["v3", "protocol-v3.json"]] as const) {
    const hash = createHash("sha256").update(readFileSync(resolve(ROOT, "study", file), "utf8").replace(/\r\n/g, "\n")).digest("hex");
    const memo = `knife-guard-study-${v} ${hash}`;
    if (!freeze.includes(memo)) throw new Error(`${file} does not match FREEZE.md; not sending its memo.`);
    if (!state.memos[v]) {
      const ix = new TransactionInstruction({ programId: MEMO_PROGRAM, keys: [{ pubkey: payer.publicKey, isSigner: true, isWritable: false }], data: Buffer.from(memo, "utf8") });
      state.memos[v] = await sendAndConfirmTransaction(conn, new Transaction().add(ix), [payer]);
      save();
      console.log(`memo ${v}: ${state.memos[v]}`);
    }
    const row = new RegExp(`(\\| ${v} \\|[^\\n]*${hash}\` \\| )PENDING[^|]*\\|`);
    freeze = freeze.replace(row, `$1[${state.memos[v].slice(0, 16)}…](https://explorer.solana.com/tx/${state.memos[v]}?cluster=devnet) |`);
  }
  writeFileSync(freezePath, freeze);
  save();
  console.log(`\nSaved ${STATE}. Add to .env:\nKNIFE_GUARD_PROGRAM_ID=${state.programId}\nTEST_USDC_MINT=${state.usdcMint}\nKEEPER_KEYPAIR_PATH=./keeper/keeper-devnet-keypair.json`);
}

main().catch((e) => {
  console.error(e?.message ?? e);
  process.exit(1);
});
