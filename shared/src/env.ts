// Server-side only. Never import this from browser code: it reads the API key.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

let loaded = false;

/** Load KEY=VALUE pairs from the project-root .env (if present) without a dependency. */
export function loadEnv(start = process.cwd()): void {
  if (loaded) return;
  loaded = true;
  for (const dir of [start, resolve(start, ".."), resolve(start, "../..")]) {
    const p = resolve(dir, ".env");
    if (!existsSync(p)) continue;
    for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
    return;
  }
}

export function requireEnv(name: string): string {
  loadEnv();
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name}. Copy .env.example to .env and fill it in.`);
  return v;
}
