// Shape of the cached study input (study/data/replay-input*.json.gz).
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { resolve } from "node:path";
import type { LiquidityEvent, MiniCandle } from "@kg/shared";
import { STUDY_DIR, type StudyVersion } from "./protocol";

export type PoolRecord = {
  pool: string;
  dex: string;
  name: string;
  createdAt: number; // unix s
  reserveNowUsd: number;
  events: LiquidityEvent[];
  candles: MiniCandle[];
};

export type Dataset = {
  protocolSha256: string;
  runTime: number;
  collectedAt: string;
  counts: Record<string, number>;
  pools: PoolRecord[];
  calls: { path: string; status: number; sha256: string }[];
};

const pathFor = (v: StudyVersion) => resolve(STUDY_DIR, "data", v.dataset);

export function saveDataset(v: StudyVersion, d: Dataset) {
  mkdirSync(resolve(STUDY_DIR, "data"), { recursive: true });
  writeFileSync(pathFor(v), gzipSync(JSON.stringify(d)));
}

export function loadDataset(v: StudyVersion): Dataset | null {
  if (!existsSync(pathFor(v))) return null;
  return JSON.parse(gunzipSync(readFileSync(pathFor(v))).toString("utf8"));
}
