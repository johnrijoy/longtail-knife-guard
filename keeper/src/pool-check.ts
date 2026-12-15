// Shows a pool's current reserve and its recent liquidity removals (CoinGecko), to spot
// pools whose reported reserve lags a pull. Usage: npm run pool-check -w keeper -- <pool> [...]
import { CoinGecko, parsePool, parseEvents } from "@kg/shared";

async function main() {
  const cg = new CoinGecko();
  for (const a of process.argv.slice(2)) {
    const s = parsePool((await cg.pool("solana", a, 0)).body);
    const ev = parseEvents((await cg.liquidityEvents("solana", a, undefined, 0)).body);
    const rm = ev.filter((e) => e.kind === "remove").map((e) => `${new Date(e.ts * 1000).toISOString().slice(0, 19)}Z $${Math.round(e.usd)}`);
    console.log(`${s?.name ?? a} reserve $${Math.round(s?.reserveUsd ?? -1)} price $${s?.priceUsd?.toPrecision(4)} removes: ${rm.join(", ") || "none"}`);
  }
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
