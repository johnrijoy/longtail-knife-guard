// Executor backed by the deployed knife_guard program on DEVNET (same interface
// as MockExecutor, so keeperTick is unchanged). The keeper key is read from a
// git-ignored file and never leaves this process; it can only call keeper_fill
// and guard_refund, and the program re-checks every rule on-chain.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import * as anchor from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { repoRoot, dataDir } from "./paths";
import type { Executor } from "./keeper";
import type { MockBid, Snapshot, LastCheck } from "./mockbook";
import type { EvidenceBundle } from "./evidence";
import idlJson from "./idl/knife_guard.json";

// Under ESM the CommonJS build exposes its exports on .default.
const BN: typeof anchor.BN = (anchor as any).BN ?? (anchor as any).default.BN;
import { PRICE_SCALE } from "./price";
export const DEVNET_RPC = "https://api.devnet.solana.com";

export type DevnetState = {
  cluster: string;
  programId: string;
  usdcMint: string;
  treasury: string;
  keeper: string;
  config: string;
};

export const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
export const explorerAddr = (a: string) => `https://explorer.solana.com/address/${a}?cluster=devnet`;

export function loadKeypair(path: string): Keypair {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8"))));
}

/** Public devnet addresses: .data/devnet.json (written by init) or the committed deployments/devnet.json. */
export function loadDevnetState(): DevnetState {
  for (const p of [resolve(dataDir(), "devnet.json"), resolve(repoRoot(), "deployments", "devnet.json")]) {
    if (existsSync(p)) return JSON.parse(readFileSync(p, "utf8"));
  }
  throw new Error("No devnet deployment found: run npm run init:devnet first.");
}

export function rpcUrl(): string {
  const url = process.env.SOLANA_RPC_URL ?? DEVNET_RPC;
  if (/mainnet/i.test(url)) throw new Error("Knife Guard runs on devnet only.");
  return url;
}

/** Anchor Program client for `wallet` (any keypair; only used to sign what it is allowed to). */
export function programFor(wallet: Keypair | PublicKey, st = loadDevnetState()) {
  const idl: any = idlJson;
  if (idl.address !== st.programId) throw new Error(`IDL address ${idl.address} != deployed ${st.programId}`);
  const provider = new anchor.AnchorProvider(new Connection(rpcUrl(), "confirmed"), wallet instanceof Keypair ? keypairWallet(wallet) : readOnlyWallet(wallet), { commitment: "confirmed" });
  return new anchor.Program(idl, provider) as anchor.Program<any>;
}

/** Signs with a local keypair (anchor.Wallet is Node-only and missing from bundled builds). */
function keypairWallet(kp: Keypair): anchor.Wallet {
  const sign = <T extends Transaction | VersionedTransaction>(tx: T): T => {
    if (tx instanceof VersionedTransaction) tx.sign([kp]);
    else tx.partialSign(kp);
    return tx;
  };
  return { publicKey: kp.publicKey, payer: kp, signTransaction: async (tx: any) => sign(tx), signAllTransactions: async (txs: any[]) => txs.map(sign) } as unknown as anchor.Wallet;
}

/** A wallet that cannot sign: for reads and for building transactions another key signs. */
function readOnlyWallet(pk: PublicKey): anchor.Wallet {
  const refuse = async () => {
    throw new Error("read-only wallet");
  };
  return { publicKey: pk, payer: undefined as any, signTransaction: refuse, signAllTransactions: refuse } as unknown as anchor.Wallet;
}

export const priceToChain = (usd: number) => new BN(Math.round(usd * PRICE_SCALE).toString());
export const priceFromChain = (v: { toString(): string }) => Number(v.toString()) / PRICE_SCALE;

export function snapshotToChain(s: Snapshot) {
  const hash = Buffer.from(s.evidenceHash, "hex");
  if (hash.length !== 32) throw new Error("evidence hash must be 32 bytes");
  return {
    priceNow: priceToChain(s.priceUsd),
    reserveNowUsd: new BN(Math.floor(s.reserveUsd).toString()),
    observedTs: new BN(s.observedTs),
    evidenceHash: Array.from(hash),
  };
}

export type ChainBid = MockBid & { account: string };

/** Converts a fetched Bid account into the MockBid shape keeperTick uses. */
export function toMockBid(id: number, account: PublicKey, a: any): ChainBid {
  return {
    id,
    account: account.toBase58(),
    owner: a.owner.toBase58(),
    pool: a.pool.toBase58(),
    usdcAmount: Number(a.usdcAmount.toString()),
    bidPriceUsd: priceFromChain(a.bidPrice),
    priceAtPlaceUsd: priceFromChain(a.priceAtPlace),
    reserveAtPlaceUsd: Number(a.reserveAtPlaceUsd.toString()),
    floorReserveUsd: Number(a.floorReserveUsd.toString()),
    maxDropBps: a.maxDropBps,
    minPriceDropBps: a.minPriceDropBps,
    status: Object.keys(a.status)[0] as MockBid["status"],
    createdTs: Number(a.createdTs.toString()),
    fillPriceUsd: a.fillPrice && !a.fillPrice.isZero() ? priceFromChain(a.fillPrice) : undefined,
  };
}

export class AnchorExecutor implements Executor {
  readonly name = "knife_guard on devnet";
  private ids = new Map<number, ChainBid>();
  private st = loadDevnetState();
  readonly program: anchor.Program<any>;
  readonly config: PublicKey;

  constructor(private keeper: Keypair) {
    if (keeper.publicKey.toBase58() !== this.st.keeper) throw new Error(`keeper key ${keeper.publicKey.toBase58()} is not the configured keeper ${this.st.keeper}`);
    this.program = programFor(keeper, this.st);
    this.config = new PublicKey(this.st.config);
  }

  /** All bid accounts (any status), sorted by creation time. */
  async listAll(): Promise<ChainBid[]> {
    const all = await (this.program.account as any).bid.all();
    all.sort((x: any, y: any) => Number(x.account.createdTs) - Number(y.account.createdTs) || x.publicKey.toBase58().localeCompare(y.publicKey.toBase58()));
    this.ids.clear();
    return all.map((b: any, i: number) => {
      const m = toMockBid(i + 1, b.publicKey, b.account);
      this.ids.set(m.id, m);
      return m;
    });
  }

  async listOpen() {
    return (await this.listAll()).filter((b) => b.status === "open");
  }

  private bid(id: number) {
    const b = this.ids.get(id);
    if (!b) throw new Error(`unknown bid ${id}: call listOpen first`);
    const bid = new PublicKey(b.account);
    const vault = PublicKey.findProgramAddressSync([Buffer.from("vault"), bid.toBuffer()], this.program.programId)[0];
    return { b, bid, vault };
  }

  async fill(id: number, snap: Snapshot) {
    const { bid, vault } = this.bid(id);
    return this.program.methods
      .keeperFill(snapshotToChain(snap))
      .accountsPartial({ config: this.config, keeper: this.keeper.publicKey, bid, vault, treasury: new PublicKey(this.st.treasury), tokenProgram: TOKEN_PROGRAM_ID })
      .rpc();
  }

  async refund(id: number, snap: Snapshot) {
    const { b, bid, vault } = this.bid(id);
    const ownerUsdc = getAssociatedTokenAddressSync(new PublicKey(this.st.usdcMint), new PublicKey(b.owner));
    return this.program.methods
      .guardRefund(snapshotToChain(snap))
      .accountsPartial({ config: this.config, keeper: this.keeper.publicKey, bid, vault, ownerUsdc, tokenProgram: TOKEN_PROGRAM_ID })
      .rpc();
  }

  /** Last keeper check per bid account, kept locally (git-ignored) for the UI. */
  async recordCheck(id: number, check: LastCheck) {
    const { b } = this.bid(id);
    const p = resolve(dataDir(), "devnet-checks.json");
    const all = existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : {};
    all[b.account] = check;
    mkdirSync(dataDir(), { recursive: true });
    writeFileSync(p, JSON.stringify(all, null, 2));
  }

  /** Raw CoinGecko bodies behind each fill or refund: public data, safe to commit (no key inside). */
  async saveEvidence(id: number, ev: EvidenceBundle) {
    const { b } = this.bid(id);
    const dir = evidenceDir();
    mkdirSync(dir, { recursive: true });
    writeFileSync(resolve(dir, `${b.account}.json`), JSON.stringify({ ...ev, bidAccount: b.account }, null, 2));
  }

  accountOf(id: number) {
    return this.ids.get(id)?.account;
  }
}

/** Where evidence bundles go: evidence/devnet in the repo, or EVIDENCE_DIR (e.g. /tmp on a host). */
export function evidenceDir(): string {
  if (process.env.EVIDENCE_DIR) return resolve(process.env.EVIDENCE_DIR);
  if (process.env.VERCEL) return "/tmp/kg-evidence"; // read-only deploy; not kept between runs
  return resolve(repoRoot(), "evidence", "devnet");
}

export function keeperKeypairPath(): string {
  return resolve(repoRoot(), process.env.KEEPER_KEYPAIR_PATH ?? "keeper/keeper-devnet-keypair.json");
}
