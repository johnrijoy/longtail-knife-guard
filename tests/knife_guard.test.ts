// Program tests: the 9 cases in tests/README.md, against a LOCAL validator only.
// Run: anchor test --skip-build --provider.cluster localnet (Node in WSL), or
//      WSL: bash scripts/wsl-localnet.sh, then Windows: npm run test:program
// The same cases already pass against the TypeScript mirror: shared/src/mockbook.test.ts.
import { describe, it, before } from "node:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import * as anchor from "@coral-xyz/anchor";
import { Keypair, PublicKey, SystemProgram, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { createMint, createAccount, mintTo, getAccount, TOKEN_PROGRAM_ID } from "@solana/spl-token";

const { BN } = anchor;
process.env.ANCHOR_PROVIDER_URL ??= "http://127.0.0.1:8899";
if (!/127\.0\.0\.1|localhost/.test(process.env.ANCHOR_PROVIDER_URL)) throw new Error("Program tests run on a local validator only.");
if (!process.env.ANCHOR_WALLET) {
  // Throwaway localnet-only wallet (git-ignored .data/); airdropped below.
  const p = resolve(".data", "localnet-test-wallet.json");
  if (!existsSync(p)) {
    mkdirSync(".data", { recursive: true });
    writeFileSync(p, JSON.stringify(Array.from(Keypair.generate().secretKey)));
  }
  process.env.ANCHOR_WALLET = p;
}
const provider = anchor.AnchorProvider.env();
anchor.setProvider(provider);
const idlPath = [resolve("target/idl/knife_guard.json"), resolve("shared/src/idl/knife_guard.json")].find(existsSync);
if (!idlPath) throw new Error("No IDL: build first (scripts/wsl-deploy.sh copies it to shared/src/idl).");
// Typed loosely; target/types/knife_guard.ts has the precise types.
const program = new anchor.Program(JSON.parse(readFileSync(idlPath, "utf8")), provider) as anchor.Program<any>;
const conn = provider.connection;
const payer = (provider.wallet as anchor.Wallet).payer;
const owner = provider.wallet.publicKey;

const USDC = 1_000_000; // 6 decimals
const PRICE = (usd: number) => new BN(Math.round(usd * 1e12));

let usdcMint: PublicKey;
let ownerUsdc: PublicKey;
let treasury: PublicKey;
let keeper: Keypair;
let configPda: PublicKey;
let nextBidId = 1;

const pda = (seeds: (Buffer | Uint8Array)[]) => PublicKey.findProgramAddressSync(seeds, program.programId)[0];
const u64le = (n: number) => new BN(n).toArrayLike(Buffer, "le", 8);

async function chainNow(): Promise<number> {
  const t = await conn.getBlockTime(await conn.getSlot());
  return t ?? Math.floor(Date.now() / 1000);
}

async function snapshot(o: { price?: number; reserve?: number; age?: number } = {}) {
  return {
    priceNow: PRICE(o.price ?? 0.0009),
    reserveNowUsd: new BN(o.reserve ?? 90_000),
    observedTs: new BN((await chainNow()) - (o.age ?? 0)),
    evidenceHash: Array.from(Buffer.alloc(32, 7)),
  };
}

async function place(over: Partial<{ usdc: number; price: number; reserve: number; floor: number; maxDropBps: number; minPriceDropBps: number; priceAtPlace: number }> = {}) {
  const bidId = nextBidId++;
  const bid = pda([Buffer.from("bid"), owner.toBuffer(), u64le(bidId)]);
  const vault = pda([Buffer.from("vault"), bid.toBuffer()]);
  await program.methods
    .place({
      bidId: new BN(bidId),
      pool: Keypair.generate().publicKey,
      usdcAmount: new BN((over.usdc ?? 50) * USDC),
      bidPrice: PRICE(over.price ?? 0.001),
      reserveAtPlaceUsd: new BN(over.reserve ?? 100_000),
      floorReserveUsd: new BN(over.floor ?? 20_000),
      maxDropBps: over.maxDropBps ?? 5_000,
      priceAtPlace: PRICE(over.priceAtPlace ?? 0.00125),
      minPriceDropBps: over.minPriceDropBps ?? 0,
    })
    .accountsPartial({ owner, config: configPda, usdcMint, bid, vault, ownerUsdc, tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId })
    .rpc();
  return { bid, vault };
}

const keeperFill = async (bid: PublicKey, vault: PublicKey, snap: any, signer = keeper) =>
  program.methods
    .keeperFill(snap)
    .accountsPartial({ config: configPda, keeper: signer.publicKey, bid, vault, treasury, tokenProgram: TOKEN_PROGRAM_ID })
    .signers([signer])
    .rpc();

const guardRefund = async (bid: PublicKey, vault: PublicKey, snap: any, to = ownerUsdc, signer = keeper) =>
  program.methods
    .guardRefund(snap)
    .accountsPartial({ config: configPda, keeper: signer.publicKey, bid, vault, ownerUsdc: to, tokenProgram: TOKEN_PROGRAM_ID })
    .signers([signer])
    .rpc();

const cancel = async (bid: PublicKey, vault: PublicKey) =>
  program.methods.cancel().accountsPartial({ owner, bid, vault, ownerUsdc, tokenProgram: TOKEN_PROGRAM_ID }).rpc();

async function expectErr(p: Promise<unknown>, code: string) {
  try {
    await p;
  } catch (e: any) {
    const got = e?.error?.errorCode?.code ?? e?.message ?? String(e);
    assert.ok(String(got).includes(code) || String(e).includes(code), `expected ${code}, got ${got}`);
    return;
  }
  assert.fail(`expected ${code}, but the transaction succeeded`);
}

const balance = async (a: PublicKey) => Number((await getAccount(conn, a)).amount);
const status = async (bid: PublicKey) => Object.keys((await (program.account as any).bid.fetch(bid)).status)[0];

describe("knife_guard", () => {
  before(async () => {
    if ((await conn.getBalance(owner)) < 5 * LAMPORTS_PER_SOL) {
      await conn.confirmTransaction(await conn.requestAirdrop(owner, 10 * LAMPORTS_PER_SOL), "confirmed");
    }
    keeper = Keypair.generate();
    await conn.confirmTransaction(await conn.requestAirdrop(keeper.publicKey, LAMPORTS_PER_SOL), "confirmed");
    usdcMint = await createMint(conn, payer, owner, null, 6);
    ownerUsdc = await createAccount(conn, payer, usdcMint, owner);
    treasury = await createAccount(conn, payer, usdcMint, Keypair.generate().publicKey);
    await mintTo(conn, payer, usdcMint, ownerUsdc, payer, 1_000 * USDC);
    configPda = pda([Buffer.from("config")]);
    await program.methods
      .initialize(keeper.publicKey)
      .accountsPartial({ admin: owner, config: configPda, usdcMint, treasury, systemProgram: SystemProgram.programId })
      .rpc();
  });

  it("1. place escrows USDC; rejects zero amount, zero price and bad guard params", async () => {
    const before = await balance(ownerUsdc);
    const { vault } = await place();
    assert.equal(await balance(vault), 50 * USDC);
    assert.equal(await balance(ownerUsdc), before - 50 * USDC);
    await expectErr(place({ usdc: 0 }), "ZeroAmount");
    await expectErr(place({ price: 0 }), "ZeroPrice");
    await expectErr(place({ maxDropBps: 10_000 }), "BadGuard");
    await expectErr(place({ floor: 200_000 }), "BadGuard");
  });

  it("2. cancel returns the full vault to the owner, only while open", async () => {
    const before = await balance(ownerUsdc);
    const { bid, vault } = await place();
    await cancel(bid, vault);
    assert.equal(await balance(ownerUsdc), before);
    assert.equal(await status(bid), "cancelled");
    await expectErr(cancel(bid, vault), "NotOpen");
  });

  it("3. keeper_fill needs price <= bid and a clear guard; a non-keeper signer fails", async () => {
    const { bid, vault } = await place();
    const stranger = Keypair.generate();
    await conn.confirmTransaction(await conn.requestAirdrop(stranger.publicKey, LAMPORTS_PER_SOL), "confirmed");
    await expectErr(keeperFill(bid, vault, await snapshot(), stranger), "NotKeeper");
    await expectErr(keeperFill(bid, vault, await snapshot({ price: 0.0011 })), "PriceNotReached");
    const t0 = await balance(treasury);
    await keeperFill(bid, vault, await snapshot());
    assert.equal(await status(bid), "filled");
    assert.equal(await balance(treasury), t0 + 50 * USDC);
  });

  it("4. keeper_fill is refused when the guard is tripped", async () => {
    const { bid, vault } = await place();
    await expectErr(keeperFill(bid, vault, await snapshot({ reserve: 30_000 })), "GuardTripped");
  });

  it("5. guard_refund works when tripped and can only pay the owner", async () => {
    const { bid, vault } = await place();
    const thief = await createAccount(conn, payer, usdcMint, keeper.publicKey);
    await expectErr(guardRefund(bid, vault, await snapshot({ reserve: 10_000 }), thief), "Constraint");
    const before = await balance(ownerUsdc);
    await guardRefund(bid, vault, await snapshot({ reserve: 10_000 }));
    assert.equal(await status(bid), "refunded");
    assert.equal(await balance(ownerUsdc), before + 50 * USDC);
  });

  it("6. guard_refund with a healthy reserve fails: the keeper cannot refund at will", async () => {
    const { bid, vault } = await place();
    await expectErr(guardRefund(bid, vault, await snapshot({ reserve: 95_000 })), "GuardNotTripped");
  });

  it("7. a snapshot older than 180 s fails for both keeper instructions", async () => {
    const { bid, vault } = await place();
    await expectErr(keeperFill(bid, vault, await snapshot({ age: 181 })), "StaleSnapshot");
    await expectErr(guardRefund(bid, vault, await snapshot({ reserve: 1, age: 181 })), "StaleSnapshot");
  });

  it("9. v3 rule: a reserve drop with a flat price cannot refund; with a 10%+ price drop it can", async () => {
    const { bid, vault } = await place({ minPriceDropBps: 1_000 });
    // reserve -70%, price 0.00120 vs 0.00125 at placement (-4%): not a rug under v3
    await expectErr(guardRefund(bid, vault, await snapshot({ reserve: 30_000, price: 0.0012 })), "GuardNotTripped");
    // reserve -70%, price 0.0011 (-12%): refund
    await guardRefund(bid, vault, await snapshot({ reserve: 30_000, price: 0.0011 }));
    assert.equal(await status(bid), "refunded");
  });

  it("8. a closed bid cannot be acted on again", async () => {
    const { bid, vault } = await place();
    await guardRefund(bid, vault, await snapshot({ reserve: 1 }));
    await expectErr(keeperFill(bid, vault, await snapshot()), "NotOpen");
    await expectErr(guardRefund(bid, vault, await snapshot({ reserve: 1 })), "NotOpen");
    await expectErr(cancel(bid, vault), "NotOpen");
  });
});
