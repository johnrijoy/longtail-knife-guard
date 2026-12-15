// The frozen protocols and their hashes. Line endings are normalised to \n so
// the hash is the same on Windows and Linux checkouts.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

export const STUDY_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const FREEZE_PATH = resolve(STUDY_DIR, "FREEZE.md");

const HOUR = 3600;

/** What differs between protocol versions (everything else is PROTOCOL_V1 in @kg/shared). */
export type StudyVersion = {
  id: "v1" | "v2" | "v3";
  memo: string;
  file: string;
  dataset: string;
  placementsSec: number[]; // offsets from pool_created_at
  minWindowSec: number;
  maxWindowSec: number;
  perDex: number;
  minCreated: number; // unix s
  minPriceDropBps: number; // 0 = the first frozen rule (reserve only)
};

const MAY_1 = Date.parse("2026-05-01T00:00:00Z") / 1000;
/** v3 is forward-only: pools created after its freeze. */
export const V3_MIN_CREATED = Date.parse("2026-12-12T01:00:00Z") / 1000;

export const VERSIONS: Record<"v1" | "v2" | "v3", StudyVersion> = {
  v1: {
    id: "v1", memo: "knife-guard-study-v1", file: "protocol-v1.json", dataset: "replay-input-v1.json.gz",
    placementsSec: [HOUR, HOUR + 24 * HOUR, HOUR + 48 * HOUR], minWindowSec: 24 * HOUR, maxWindowSec: 24 * HOUR, perDex: 100, minCreated: MAY_1, minPriceDropBps: 0,
  },
  v2: {
    id: "v2", memo: "knife-guard-study-v2", file: "protocol.json", dataset: "replay-input.json.gz",
    placementsSec: [10 * 60, 2 * HOUR, 6 * HOUR], minWindowSec: 2 * HOUR, maxWindowSec: 24 * HOUR, perDex: 150, minCreated: MAY_1, minPriceDropBps: 0,
  },
  v3: {
    id: "v3", memo: "knife-guard-study-v3", file: "protocol-v3.json", dataset: "replay-input-v3.json.gz",
    placementsSec: [10 * 60, 2 * HOUR, 6 * HOUR], minWindowSec: 2 * HOUR, maxWindowSec: 24 * HOUR, perDex: 150,
    minCreated: V3_MIN_CREATED, minPriceDropBps: 1000,
  },
};

export function protocolText(v: StudyVersion): string {
  return readFileSync(resolve(STUDY_DIR, v.file), "utf8").replace(/\r\n/g, "\n");
}

export function protocolHash(v: StudyVersion): string {
  return createHash("sha256").update(protocolText(v)).digest("hex");
}

/** Bid placement times and observation windows for one pool under a protocol version. */
export function placements(v: StudyVersion, createdAt: number, runTime: number): { k: number; tPlace: number; windowSec: number }[] {
  const out: { k: number; tPlace: number; windowSec: number }[] = [];
  v.placementsSec.forEach((off, k) => {
    const tPlace = createdAt + off;
    const windowSec = Math.min(v.maxWindowSec, runTime - tPlace);
    if (windowSec >= v.minWindowSec) out.push({ k, tPlace, windowSec });
  });
  return out;
}
