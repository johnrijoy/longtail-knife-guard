// Server-only devnet helpers for the API routes. The browser holds its own burner
// key and signs; the server never sees it. The server holds only:
//   - the keeper key (KEEPER_KEYPAIR_PATH): keeper_fill / guard_refund, refund-only to the owner;
//   - the faucet key (FAUCET_KEYPAIR_PATH): mints valueless test USDC and drips a little devnet SOL.
import "server-only";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as anchor from "@coral-xyz/anchor";
import { ComputeBudgetProgram, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  CoinGecko,
  dataDir,
  keeperKeypairPath,
  loadDevnetState,
  loadKeypair,
  parsePools,
  priceToChain,
  programFor,
  repoRoot,
  toMockBid,
  usdcToMicro,
  loadEnv,
  type ChainBid,
  type LastCheck,
} from "@kg/shared";

loadEnv();

const BN: typeof anchor.BN = (anchor as any).BN ?? (anchor as any).default.BN;

export const FAUCET_USDC = 100;
export const DRIP_LAMPORTS = 0.01 * LAMPORTS_PER_SOL; // covers the USDC account and about two bids' rent
const FAUCET_MIN_SOL = Number(process.env.FAUCET_MIN_SOL ?? 1.5); // keep a reserve for keeper fees and upgrades
const FAUCET_COOLDOWN_MS = 10 * 60_000;

export const state = () => loadDevnetState();
export const readProgram = (who: PublicKey) => programFor(who);
const pda = (programId: PublicKey, seeds: Buffer[]) => PublicKey.findProgramAddressSync(seeds, programId)[0];

/**
 * A server-side key, from `<NAME>_JSON` (the secret-key byte array, for a host's
 * encrypted env vars) or from the file at `<NAME>_PATH` (local runs).
 */
function keyFromEnv(name: string, defaultPath?: string): Keypair | null {
  const json = process.env[`${name}_JSON`];
  if (json) {
    // Never let a parse error echo part of the secret into an API response (Node's JSON errors quote the input).
    try {
      return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(json)));
    } catch {
      throw new Error(`${name}_JSON is not a valid secret-key array`);
    }
  }
  const p = process.env[`${name}_PATH`] ?? defaultPath;
  if (!p) return null;
  const path = resolve(repoRoot(), p);
  return existsSync(path) ? loadKeypair(path) : null;
}

/** On a host, refuse to load the deploy wallet (it holds the program's upgrade authority). */
function notDeployWallet(k: Keypair | null, what: string): Keypair | null {
  if (!k || !process.env.VERCEL) return k;
  const deployWallet = (state() as { deployWallet?: string }).deployWallet;
  if (deployWallet && k.publicKey.toBase58() === deployWallet) {
    throw new Error(`${what} must not be the deploy wallet on a hosted server; use a dedicated key (docs/HOSTING.md)`);
  }
  return k;
}
export const keeperKey = () => notDeployWallet(keyFromEnv("KEEPER_KEYPAIR", keeperKeypairPath()), "the keeper key");
export const faucetKey = () => notDeployWallet(keyFromEnv("FAUCET_KEYPAIR"), "the faucet key");

export function parseOwner(s: unknown): PublicKey | null {
  try {
    const pk = new PublicKey(String(s ?? ""));
    return PublicKey.isOnCurve(pk.toBytes()) ? pk : null;
  } catch {
    return null;
  }
}

const names = new Map<string, string>();
async function poolNames(pools: string[]) {
  const missing = [...new Set(pools)].filter((p) => !names.has(p));
  for (let i = 0; i < missing.length; i += 30) {
    const r = await new CoinGecko().poolsMulti("solana", missing.slice(i, i + 30));
    for (const p of parsePools(r.body)) names.set(p.address, p.name);
  }
}

function lastChecks(): Record<string, LastCheck> {
  const p = resolve(dataDir(), "devnet-checks.json");
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : {};
}

export type UiBid = ChainBid & { poolName?: string; lastCheck?: LastCheck; txs: { sig: string; at: number | null; ok: boolean }[] };

/** The owner's bids (any status), newest first, with pool names, last keeper check and tx history. */
export async function bidsOf(owner: PublicKey): Promise<UiBid[]> {
  const program = readProgram(owner);
  const raw = await (program.account as any).bid.all([{ memcmp: { offset: 8, bytes: owner.toBase58() } }]);
  const bids: ChainBid[] = raw.map((b: any) => toMockBid(Number(b.account.bidId), b.publicKey, b.account));
  await poolNames(bids.map((b) => b.pool)).catch(() => undefined);
  const checks = lastChecks();
  const conn = program.provider.connection;
  const out: UiBid[] = [];
  for (const b of bids.sort((x, y) => y.id - x.id)) {
    const sigs = await conn.getSignaturesForAddress(new PublicKey(b.account), { limit: 10 }).catch(() => []);
    out.push({ ...b, poolName: names.get(b.pool), lastCheck: checks[b.account], txs: sigs.map((s) => ({ sig: s.signature, at: s.blockTime ?? null, ok: !s.err })).reverse() });
  }
  return out;
}

export async function balancesOf(owner: PublicKey) {
  const st = state();
  const conn = readProgram(owner).provider.connection;
  const ata = getAssociatedTokenAddressSync(new PublicKey(st.usdcMint), owner);
  const [lamports, tok] = await Promise.all([conn.getBalance(owner), conn.getTokenAccountBalance(ata).catch(() => null)]);
  return { sol: lamports / LAMPORTS_PER_SOL, usdcMicro: Number(tok?.value.amount ?? 0), usdcAccount: ata.toBase58() };
}

async function finish(tx: Transaction, feePayer: PublicKey) {
  const conn = readProgram(feePayer).provider.connection;
  tx.feePayer = feePayer;
  tx.recentBlockhash = (await conn.getLatestBlockhash("confirmed")).blockhash;
  return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
}

export type PlaceInput = {
  pool: string;
  usdc: number;
  bidPriceUsd: number;
  priceAtPlaceUsd: number;
  reserveAtPlaceUsd: number;
  floorReserveUsd: number;
  maxDropBps: number;
  minPriceDropBps: number;
};

/** Unsigned place transaction; the owner's browser signs it. */
export async function buildPlace(owner: PublicKey, a: PlaceInput) {
  const st = state();
  const program = readProgram(owner);
  const mine = await (program.account as any).bid.all([{ memcmp: { offset: 8, bytes: owner.toBase58() } }]);
  const bidId = mine.reduce((m: number, b: any) => Math.max(m, Number(b.account.bidId)), 0) + 1;
  const bid = pda(program.programId, [Buffer.from("bid"), owner.toBuffer(), new BN(bidId).toArrayLike(Buffer, "le", 8)]);
  const vault = pda(program.programId, [Buffer.from("vault"), bid.toBuffer()]);
  const mint = new PublicKey(st.usdcMint);
  const tx = await program.methods
    .place({
      bidId: new BN(bidId),
      pool: new PublicKey(a.pool),
      usdcAmount: new BN(usdcToMicro(a.usdc)),
      bidPrice: priceToChain(a.bidPriceUsd),
      reserveAtPlaceUsd: new BN(Math.floor(a.reserveAtPlaceUsd)),
      floorReserveUsd: new BN(Math.floor(a.floorReserveUsd)),
      maxDropBps: a.maxDropBps,
      priceAtPlace: priceToChain(a.priceAtPlaceUsd),
      minPriceDropBps: a.minPriceDropBps,
    })
    .accountsPartial({ owner, config: new PublicKey(st.config), usdcMint: mint, bid, vault, ownerUsdc: getAssociatedTokenAddressSync(mint, owner), tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId })
    .transaction();
  return { tx: await finish(tx, owner), bidId, bid: bid.toBase58() };
}

/** Unsigned cancel transaction for one of the owner's open bids. */
export async function buildCancel(owner: PublicKey, bidAccount: PublicKey) {
  const st = state();
  const program = readProgram(owner);
  const b = await (program.account as any).bid.fetch(bidAccount);
  if (!b.owner.equals(owner)) throw new Error("not your bid");
  const vault = pda(program.programId, [Buffer.from("vault"), bidAccount.toBuffer()]);
  const tx = await program.methods
    .cancel()
    .accountsPartial({ owner, bid: bidAccount, vault, ownerUsdc: getAssociatedTokenAddressSync(new PublicKey(st.usdcMint), owner), tokenProgram: TOKEN_PROGRAM_ID })
    .transaction();
  return { tx: await finish(tx, owner) };
}

const ALLOWED_PROGRAMS = () =>
  new Set([state().programId, TOKEN_PROGRAM_ID.toBase58(), ASSOCIATED_TOKEN_PROGRAM_ID.toBase58(), SystemProgram.programId.toBase58(), ComputeBudgetProgram.programId.toBase58()]);

/** Relays a transaction the browser signed. Only Knife Guard (and token/system plumbing) instructions are relayed. */
export async function relay(base64: string) {
  const tx = Transaction.from(Buffer.from(base64, "base64"));
  const allowed = ALLOWED_PROGRAMS();
  for (const ix of tx.instructions) if (!allowed.has(ix.programId.toBase58())) throw new Error(`instruction for ${ix.programId.toBase58()} is not relayed`);
  if (!tx.verifySignatures()) throw new Error("transaction is not fully signed");
  const conn = readProgram(tx.feePayer!).provider.connection;
  const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: false });
  await conn.confirmTransaction(sig, "confirmed");
  return sig;
}

const lastDrip = new Map<string, number>();

/** Test-USDC faucet: mints FAUCET_USDC to the owner (creating its USDC account) and drips a little devnet SOL for rent and fees. */
// Burner wallets are free to make, so the per-wallet cooldown alone can't stop a
// drain. Also cap requests per client IP and per server instance (in memory: a
// best-effort limit for a devnet faucet, reset when the instance restarts).
const FAUCET_PER_IP_PER_HOUR = Number(process.env.FAUCET_PER_IP_PER_HOUR ?? 3);
const FAUCET_PER_HOUR = Number(process.env.FAUCET_PER_HOUR ?? 60);
const ipHits = new Map<string, number[]>();
const allHits: number[] = [];
function takeFaucetSlot(ip: string) {
  const now = Date.now();
  const hour = now - 3_600_000;
  const mine = (ipHits.get(ip) ?? []).filter((t) => t > hour);
  while (allHits.length && allHits[0] <= hour) allHits.shift();
  if (mine.length >= FAUCET_PER_IP_PER_HOUR) throw new Error(`faucet: at most ${FAUCET_PER_IP_PER_HOUR} requests per hour from one address`);
  if (allHits.length >= FAUCET_PER_HOUR) throw new Error("faucet: busy, try again later");
  mine.push(now);
  allHits.push(now);
  ipHits.set(ip, mine);
}

export async function faucet(owner: PublicKey, ip?: string) {
  const key = faucetKey();
  if (!key) throw new Error("faucet is not configured on this server (FAUCET_KEYPAIR_PATH)");
  const last = lastDrip.get(owner.toBase58()) ?? 0;
  if (Date.now() - last < FAUCET_COOLDOWN_MS) throw new Error("faucet: one request per wallet every 10 minutes");
  if (ip) takeFaucetSlot(ip);
  const st = state();
  const mint = new PublicKey(st.usdcMint);
  const conn = readProgram(key.publicKey).provider.connection;
  const ata = getAssociatedTokenAddressSync(mint, owner);
  const tx = new Transaction().add(
    createAssociatedTokenAccountIdempotentInstruction(key.publicKey, ata, owner, mint),
    createMintToInstruction(mint, ata, key.publicKey, usdcToMicro(FAUCET_USDC)),
  );
  let dripped = 0;
  const [ownerLamports, faucetLamports] = await Promise.all([conn.getBalance(owner), conn.getBalance(key.publicKey)]);
  if (ownerLamports < DRIP_LAMPORTS / 2 && faucetLamports / LAMPORTS_PER_SOL > FAUCET_MIN_SOL) {
    tx.add(SystemProgram.transfer({ fromPubkey: key.publicKey, toPubkey: owner, lamports: DRIP_LAMPORTS }));
    dripped = DRIP_LAMPORTS / LAMPORTS_PER_SOL;
  }
  if (ownerLamports < DRIP_LAMPORTS / 2 && dripped === 0) throw new Error("faucet SOL reserve reached; fund this wallet with devnet SOL at faucet.solana.com");
  const sig = await sendAndConfirmTransaction(conn, tx, [key], { commitment: "confirmed" });
  lastDrip.set(owner.toBase58(), Date.now());
  return { sig, usdc: FAUCET_USDC, sol: dripped };
}
