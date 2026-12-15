// Finds the repo root (the folder with Anchor.toml), so the keeper, the study
// and the Next.js app all agree on where local state lives.
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";

export function repoRoot(start = process.cwd()): string {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(resolve(dir, "Anchor.toml"))) return dir;
    const up = dirname(dir);
    if (up === dir) return resolve(start);
    dir = up;
  }
}

/** Local, git-ignored runtime state (mock order book). */
export function dataDir(): string {
  return process.env.KG_DATA_DIR ?? resolve(repoRoot(), ".data");
}
