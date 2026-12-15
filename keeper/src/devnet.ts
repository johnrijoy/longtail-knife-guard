// Devnet helper for the deployed program. Devnet only; test USDC has no value.
//   npm run devnet -w keeper -- list
//   npm run devnet -w keeper -- place --wallet <owner keypair> --pool <pool> [--usdc 10] [--first-rule]
//   npm run devnet -w keeper -- tick            one keeper pass against devnet
// The owner wallet signs place (it escrows its own test USDC). If it is the test-USDC
// mint authority (the deploy wallet), the test USDC is minted to it first.
import { PublicKey } from "@solana/web3.js";
import { getOrCreateAssociatedTokenAccount, getMint, mintTo, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { SystemProgram } from "@solana/web3.js";
import * as anchor from "@coral-xyz/anchor";
import { CoinGecko, DEFAULT_GUARD, FIRST_FROZEN_GUARD, parsePool, parseEvents, keeperTick, usdcToMicro } from "@kg/shared";
import { AnchorExecutor, loadDevnetState, loadKeypair, programFor, priceToChain, keeperKeypairPath, explorerTx, explorerAddr } from "@kg/shared";

// Under ESM the CommonJS build exposes its exports on .default.
const BN: typeof anchor.BN = (anchor as any).BN ?? (anchor as any).default.BN;
const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};

async function list() {
  const ex = new AnchorExecutor(loadKeypair(keeperKeypairPath()));
  for (const b of await ex.listAll()) {
    console.log(
      `#${b.id} ${b.status.padEnd(9)} ${(b.usdcAmount / 1e6).toFixed(2)} USDC @ $${b.bidPriceUsd.toPrecision(4)} pool ${b.pool} ` +
        `reserve@place $${b.reserveAtPlaceUsd} floor $${b.floorReserveUsd} drop ${b.maxDropBps / 100}% priceDrop ${(b.minPriceDropBps ?? 0) / 100}%  ${explorerAddr(b.account)}`,
    );
  }
}

async function place() {
  const walletPath = arg("wallet");
  const pool = arg("pool");
  if (!walletPath || !pool) throw new Error("usage: place --wallet <owner keypair> --pool <pool address> [--usdc 10] [--first-rule]");
  const usdc = Number(arg("usdc") ?? 10);
  const guard = process.argv.includes("--first-rule") ? FIRST_FROZEN_GUARD : DEFAULT_GUARD;
  const owner = loadKeypair(walletPath);
  const st = loadDevnetState();
  const program = programFor(owner, st);
  const conn = program.provider.connection;
  const mint = new PublicKey(st.usdcMint);

  const snap = parsePool((await new CoinGecko().pool("solana", pool, 0)).body);
  if (!snap || !(snap.priceUsd > 0) || !(snap.reserveUsd > 0)) throw new Error(`no CoinGecko data for pool ${pool}`);
  if (snap.reserveUsd <= guard.floorReserveUsd) throw new Error(`reserve $${Math.round(snap.reserveUsd)} is already at or below the floor`);

  // CoinGecko's pool reserve can lag a liquidity pull by minutes. Refuse pools whose
  // liquidity events show a large removal in the last hour (seen live on Dec 12: a
  // $33.8k pull at 11:17 UTC while the pool endpoint still reported $33.6k at 11:21).
  const cg2 = new CoinGecko();
  const ev = parseEvents((await cg2.liquidityEvents("solana", pool, undefined, 0)).body);
  const hourAgo = Math.floor(Date.now() / 1000) - 3600;
  const removed = ev.filter((e) => e.kind === "remove" && e.ts >= hourAgo).reduce((t, e) => t + e.usd, 0);
  if (removed >= 0.5 * snap.reserveUsd && !process.argv.includes("--force")) {
    throw new Error(`${Math.round(removed)} of liquidity was removed in the last hour (reserve shows ${Math.round(snap.reserveUsd)}); the reserve may be stale. Not placing.`);
  }

  const ata = await getOrCreateAssociatedTokenAccount(conn, owner, mint, owner.publicKey);
  const need = BigInt(usdcToMicro(usdc));
  if (ata.amount < need) {
    const m = await getMint(conn, mint);
    if (!m.mintAuthority?.equals(owner.publicKey)) throw new Error(`owner has ${ata.amount} micro test USDC; need ${need}`);
    await mintTo(conn, owner, mint, ata.address, owner, Number(need - ata.amount) + usdcToMicro(100));
  }

  const mine = await (program.account as any).bid.all([{ memcmp: { offset: 8, bytes: owner.publicKey.toBase58() } }]);
  const bidId = mine.reduce((m: number, b: any) => Math.max(m, Number(b.account.bidId)), 0) + 1;
  const bid = PublicKey.findProgramAddressSync([Buffer.from("bid"), owner.publicKey.toBuffer(), new BN(bidId).toArrayLike(Buffer, "le", 8)], program.programId)[0];
  const vault = PublicKey.findProgramAddressSync([Buffer.from("vault"), bid.toBuffer()], program.programId)[0];
  const bidPriceUsd = snap.priceUsd * 0.8;
  const sig = await program.methods
    .place({
      bidId: new BN(bidId),
      pool: new PublicKey(pool),
      usdcAmount: new BN(usdcToMicro(usdc)),
      bidPrice: priceToChain(bidPriceUsd),
      reserveAtPlaceUsd: new BN(Math.floor(snap.reserveUsd)),
      floorReserveUsd: new BN(guard.floorReserveUsd),
      maxDropBps: guard.maxDropBps,
      priceAtPlace: priceToChain(snap.priceUsd),
      minPriceDropBps: guard.minPriceDropBps,
    })
    .accountsPartial({ owner: owner.publicKey, config: new PublicKey(st.config), usdcMint: mint, bid, vault, ownerUsdc: ata.address, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId })
    .rpc();
  console.log(
    `placed bid ${bidId} on ${snap.name} (${pool}): ${usdc} test USDC at $${bidPriceUsd.toPrecision(4)} (price $${snap.priceUsd.toPrecision(4)}, reserve $${Math.round(snap.reserveUsd)})`,
  );
  console.log(`  bid account ${explorerAddr(bid.toBase58())}`);
  console.log(`  tx ${explorerTx(sig)}`);
}

async function tick() {
  const ex = new AnchorExecutor(loadKeypair(keeperKeypairPath()));
  const reports = await keeperTick(new CoinGecko(), ex);
  if (reports.length === 0) console.log("no open bids on devnet");
  for (const r of reports) {
    console.log(
      JSON.stringify({ at: new Date().toISOString(), bid: ex.accountOf(r.bid), pool: r.pool, action: r.action, reason: r.reason, level: r.signals?.level, reserve_usd: r.signals?.reserveNowUsd, price_usd: r.signals?.priceNowUsd, tx: r.tx ? explorerTx(r.tx) : undefined }),
    );
  }
}

const cmd = process.argv[2];
const run = cmd === "list" ? list : cmd === "place" ? place : cmd === "tick" ? tick : null;
if (!run) {
  console.error("usage: devnet <list | place | tick>");
  process.exit(1);
}
run().catch((e) => {
  console.error(e?.error?.errorCode?.code ?? e?.message ?? e);
  if (e?.logs) console.error(e.logs.join("\n"));
  process.exit(1);
});
