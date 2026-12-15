// In-memory / JSON-file order book that mirrors programs/knife_guard rule for
// rule (same checks, same error names). The keeper and the UI use it until the
// program is deployed on devnet; then the Anchor executor replaces it.
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { dirname } from "node:path";
import { guardTripped } from "./guard";
import { usdcToMicro } from "./price";

/** Mirrors programs/knife_guard/src/lib.rs. */
export const MAX_SNAPSHOT_AGE_SECS = 180;
export const MOCK_KEEPER = "mock-keeper";
export const MOCK_TREASURY = "mock-treasury";

export type BidStatus = "open" | "filled" | "refunded" | "cancelled";
export type KgErrorCode =
  | "ZeroAmount" | "ZeroPrice" | "BadGuard" | "NotOpen" | "NotKeeper" | "NotOwner"
  | "StaleSnapshot" | "PriceNotReached" | "GuardTripped" | "GuardNotTripped" | "InsufficientFunds" | "UnknownBid";

export class KgError extends Error {
  constructor(public code: KgErrorCode, msg?: string) {
    super(`${code}${msg ? `: ${msg}` : ""}`);
  }
}

export type PlaceArgs = {
  pool: string;
  poolName?: string;
  usdcAmount: number; // micro-USDC
  bidPriceUsd: number;
  priceAtPlaceUsd: number;
  reserveAtPlaceUsd: number;
  floorReserveUsd: number;
  maxDropBps: number;
  /** v3 guard: reserve drop counts only with a price drop of at least this much. 0 = first frozen rule. */
  minPriceDropBps?: number;
};

/** What the keeper attests (same fields as the on-chain Snapshot). */
export type Snapshot = { priceUsd: number; reserveUsd: number; observedTs: number; evidenceHash: string };

export type LastCheck = { at: number; priceUsd: number; reserveUsd: number; level: string; reasons: string[]; action: string };

export type MockBid = PlaceArgs & {
  id: number;
  owner: string;
  status: BidStatus;
  createdTs: number;
  closedTs?: number;
  fillPriceUsd?: number;
  fillTokens?: number;
  evidenceHash?: string;
  lastCheck?: LastCheck;
};

export type BookState = {
  nextId: number;
  keeper: string;
  balances: Record<string, number>; // micro-USDC per owner (test USDC)
  vaults: Record<string, number>; // bid id -> micro-USDC in escrow
  bids: MockBid[];
  log: { ts: number; bid: number; action: string; detail: string; evidenceHash?: string }[];
};

export const emptyState = (): BookState => ({ nextId: 1, keeper: MOCK_KEEPER, balances: {}, vaults: {}, bids: [], log: [] });

export class MockOrderBook {
  constructor(public state: BookState = emptyState(), private now: () => number = () => Math.floor(Date.now() / 1000)) {}

  /** Devnet faucet stand-in: mint test USDC to an owner. */
  faucet(owner: string, usdc = 100): number {
    this.state.balances[owner] = (this.state.balances[owner] ?? 0) + usdcToMicro(usdc);
    return this.state.balances[owner];
  }

  get(id: number): MockBid {
    const b = this.state.bids.find((x) => x.id === id);
    if (!b) throw new KgError("UnknownBid", String(id));
    return b;
  }

  open(): MockBid[] {
    return this.state.bids.filter((b) => b.status === "open");
  }

  place(owner: string, a: PlaceArgs): MockBid {
    if (!(a.usdcAmount > 0)) throw new KgError("ZeroAmount");
    if (!(a.bidPriceUsd > 0)) throw new KgError("ZeroPrice");
    if (!(a.maxDropBps > 0 && a.maxDropBps < 10_000)) throw new KgError("BadGuard", "max_drop_bps must be 1..9999");
    if (!(a.reserveAtPlaceUsd > a.floorReserveUsd)) throw new KgError("BadGuard", "reserve at placement must be above the floor");
    if (!((a.minPriceDropBps ?? 0) >= 0 && (a.minPriceDropBps ?? 0) < 10_000)) throw new KgError("BadGuard", "min_price_drop_bps must be 0..9999");
    if (!(a.priceAtPlaceUsd > 0)) throw new KgError("ZeroPrice", "price at placement");
    if ((this.state.balances[owner] ?? 0) < a.usdcAmount) throw new KgError("InsufficientFunds");
    const bid: MockBid = { ...a, id: this.state.nextId++, owner, status: "open", createdTs: this.now() };
    this.state.balances[owner] -= a.usdcAmount;
    this.state.vaults[bid.id] = a.usdcAmount;
    this.state.bids.push(bid);
    this.record(bid.id, "place", `escrowed ${a.usdcAmount / 1e6} USDC at ${a.bidPriceUsd.toPrecision(4)}`);
    return bid;
  }

  cancel(owner: string, id: number): MockBid {
    const b = this.get(id);
    if (b.owner !== owner) throw new KgError("NotOwner");
    if (b.status !== "open") throw new KgError("NotOpen");
    this.payOut(b, owner);
    this.close(b, "cancelled");
    this.record(id, "cancel", "returned to owner");
    return b;
  }

  keeperFill(signer: string, id: number, snap: Snapshot): MockBid {
    const b = this.get(id);
    if (signer !== this.state.keeper) throw new KgError("NotKeeper");
    if (b.status !== "open") throw new KgError("NotOpen");
    this.checkFresh(snap);
    if (!(snap.priceUsd <= b.bidPriceUsd)) throw new KgError("PriceNotReached");
    if (guardTripped(b, Math.floor(snap.reserveUsd), snap.priceUsd)) throw new KgError("GuardTripped");
    const amount = this.payOut(b, MOCK_TREASURY);
    b.fillPriceUsd = snap.priceUsd;
    b.fillTokens = amount / 1e6 / snap.priceUsd;
    b.evidenceHash = snap.evidenceHash;
    this.close(b, "filled");
    this.record(id, "keeper_fill", `filled at ${snap.priceUsd.toPrecision(4)}`, snap.evidenceHash);
    return b;
  }

  guardRefund(signer: string, id: number, snap: Snapshot): MockBid {
    const b = this.get(id);
    if (signer !== this.state.keeper) throw new KgError("NotKeeper");
    if (b.status !== "open") throw new KgError("NotOpen");
    this.checkFresh(snap);
    if (!guardTripped(b, Math.floor(snap.reserveUsd), snap.priceUsd)) throw new KgError("GuardNotTripped");
    // Refund-only: the destination is always the bid owner.
    this.payOut(b, b.owner);
    b.evidenceHash = snap.evidenceHash;
    this.close(b, "refunded");
    this.record(id, "guard_refund", `reserve $${Math.round(snap.reserveUsd)} tripped the guard`, snap.evidenceHash);
    return b;
  }

  private checkFresh(s: Snapshot) {
    const now = this.now();
    if (s.observedTs > now + 5 || now - s.observedTs > MAX_SNAPSHOT_AGE_SECS) throw new KgError("StaleSnapshot");
  }

  private payOut(b: MockBid, to: string): number {
    const amount = this.state.vaults[b.id] ?? 0;
    this.state.vaults[b.id] = 0;
    if (to !== MOCK_TREASURY) this.state.balances[to] = (this.state.balances[to] ?? 0) + amount;
    return amount;
  }

  private close(b: MockBid, status: BidStatus) {
    b.status = status;
    b.closedTs = this.now();
  }

  private record(bid: number, action: string, detail: string, evidenceHash?: string) {
    this.state.log.push({ ts: this.now(), bid, action, detail, evidenceHash });
    if (this.state.log.length > 300) this.state.log.shift();
  }
}

// ---------- JSON file persistence (git-ignored .data/) ----------

export function loadBook(path: string): MockOrderBook {
  const state = existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as BookState) : emptyState();
  return new MockOrderBook(state);
}

export function saveBook(path: string, book: MockOrderBook): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(book.state, null, 2));
  renameSync(tmp, path);
}

/** Load, change and save in one step. */
export function withBook<T>(path: string, fn: (book: MockOrderBook) => T): T {
  const book = loadBook(path);
  const out = fn(book);
  saveBook(path, book);
  return out;
}
