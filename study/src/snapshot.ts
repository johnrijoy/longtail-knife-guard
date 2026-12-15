// v3 forward collection, step 1: record which young pools are listed right now.
// Run it a few times between the v3 freeze and the final collection (Dec 14), so
// pools that rug and drop off the listing early are still in the sample.
// It stores addresses and creation times only; it computes nothing.
// Usage: npm run snapshot -w study
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { CoinGecko, parsePools, GUARDABLE_DEXES } from "@kg/shared";
import { STUDY_DIR, VERSIONS } from "./protocol";
import { checkFreeze } from "./freeze";

export const SNAPSHOT_DIR = resolve(STUDY_DIR, "data", "v3-listings");

async function main() {
  const v = VERSIONS.v3;
  checkFreeze(v);
  const cg = new CoinGecko();
  const at = new Date().toISOString();
  const pools: { address: string; dex: string; name: string; createdAt: string | null }[] = [];
  for (const dex of GUARDABLE_DEXES) {
    for (let page = 1; page <= 10; page++) {
      const r = await cg.dexPools("solana", dex, page, 0);
      const ps = parsePools(r.body);
      if (r.status !== 200 || ps.length === 0) break;
      for (const p of ps) {
        const created = p.createdAt ? Date.parse(p.createdAt) / 1000 : NaN;
        if (created >= v.minCreated) pools.push({ address: p.address, dex, name: p.name, createdAt: p.createdAt });
      }
    }
  }
  mkdirSync(SNAPSHOT_DIR, { recursive: true });
  const file = resolve(SNAPSHOT_DIR, `${at.replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify({ protocol: v.memo, at, pools }, null, 1));
  console.log(`${pools.length} pools created after the v3 freeze are listed now. Saved ${file}`);
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
