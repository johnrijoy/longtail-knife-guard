// Solana Playground fallback (beta.solpg.io): paste this into client/client.ts and
// press Run, AFTER building and deploying programs/knife_guard/src/lib.rs there.
// Playground provides `pg` (program, wallet, connection) and `web3` as globals.
// It does the same as scripts/init-devnet.ts: test-USDC mint, treasury, keeper,
// initialize, and the study freeze Memos. Copy the printed JSON into
// .data/devnet.json and the keeper secret into keeper/keeper-devnet-keypair.json.
// Devnet only.
import * as splToken from "@solana/spl-token";

const MEMOS = [
  "knife-guard-study-v1 adbea539b6ad10b5f78c98a3d811f20f82a27d4b624fa593127d911d25812bc6",
  "knife-guard-study-v2 7c35286b039f05b745a08b2c950928080e8349a119a9a2a180a89a6c6f75fafa",
  "knife-guard-study-v3 30f5cc5891112b857fb4c19aa0736d5b183463612098462ba911fb970abb426b",
];

async function main() {
  const conn = pg.connection;
  const payer = pg.wallet.keypair;
  console.log("program", pg.PROGRAM_ID.toBase58(), "wallet", payer.publicKey.toBase58());

  const usdcMint = await splToken.createMint(conn, payer, payer.publicKey, null, 6);
  const treasury = await splToken.createAccount(conn, payer, usdcMint, payer.publicKey, web3.Keypair.generate());
  const keeper = web3.Keypair.generate();
  await web3.sendAndConfirmTransaction(
    conn,
    new web3.Transaction().add(web3.SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: keeper.publicKey, lamports: 0.3 * web3.LAMPORTS_PER_SOL })),
    [payer],
  );
  const [config] = web3.PublicKey.findProgramAddressSync([Buffer.from("config")], pg.PROGRAM_ID);
  const initializeTx = await pg.program.methods
    .initialize(keeper.publicKey)
    .accounts({ admin: payer.publicKey, config, usdcMint, treasury, systemProgram: web3.SystemProgram.programId })
    .rpc();

  const memos: Record<string, string> = {};
  for (const m of MEMOS) {
    const ix = new web3.TransactionInstruction({
      programId: new web3.PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"),
      keys: [{ pubkey: payer.publicKey, isSigner: true, isWritable: false }],
      data: Buffer.from(m, "utf8"),
    });
    memos[m.split(" ")[0].replace("knife-guard-study-", "")] = await web3.sendAndConfirmTransaction(conn, new web3.Transaction().add(ix), [payer]);
  }

  console.log("devnet.json:", JSON.stringify({
    cluster: "devnet", programId: pg.PROGRAM_ID.toBase58(), deployWallet: payer.publicKey.toBase58(),
    usdcMint: usdcMint.toBase58(), treasury: treasury.toBase58(), keeper: keeper.publicKey.toBase58(),
    config: config.toBase58(), initializeTx, memos,
  }, null, 2));
  console.log("KEEPER SECRET (save to keeper/keeper-devnet-keypair.json, never commit):", JSON.stringify(Array.from(keeper.secretKey)));
}

main();
