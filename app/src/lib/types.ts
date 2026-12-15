// Types shared by client components (no runtime imports from @kg/shared here).
export type ApiCall = { path: string; status: number; sha256: string; ms: number; cached: boolean };
export type { MockBid, BookState } from "@kg/shared/src/mockbook";
export type { GuardSignals } from "@kg/shared/src/signals";
export type { PoolSnapshot, LiquidityEvent } from "@kg/shared/src/parse";
import type { MockBid as _MockBid, LastCheck as _LastCheck } from "@kg/shared/src/mockbook";
/** An on-chain bid as /api/bids returns it (devnet). */
export type UiBid = _MockBid & { account: string; poolName?: string; lastCheck?: _LastCheck; txs: { sig: string; at: number | null; ok: boolean }[] };
