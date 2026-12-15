// Server-only wrapper: importing this from a client component fails the build,
// so the CoinGecko key (and the file-backed mock book) never reach the browser.
import "server-only";
import { resolve } from "node:path";
import { dataDir, repoRoot } from "@kg/shared";
export * from "@kg/shared";

export const BOOK_PATH = resolve(dataDir(), "mock-book.json");
export const RESULTS_DIR = resolve(repoRoot(), "study", "results");

/** The calls made since `start`, in the shape the "Show the API" panel shows. */
export function callsSince(log: { path: string; status: number; sha256: string; ms: number; cached: boolean }[], start: number) {
  return log.slice(start).map(({ path, status, sha256, ms, cached }) => ({ path, status, sha256, ms, cached }));
}
