// Lists a few live pools on the guardable DEXes (PumpSwap, Meteora DAMM v2)
// with their reserve and how many liquidity events CoinGecko returns.
// Use it to fill keeper/watchlist.json. Usage: npm run find-pools -w keeper
import { CoinGecko, DEX_IDS } from "@kg/shared";

async function main() {
  const cg = new CoinGecko();
  for (const dex of [DEX_IDS.pumpswap, DEX_IDS.meteoraDammV2]) {
    const r: any = (await cg.dexPools("solana", dex)).body;
    for (const p of (r.data ?? []).slice(0, 5)) {
      const a = p.attributes;
      const ev: any = (await cg.liquidityEvents("solana", a.address)).body;
      const reserve = Math.round(Number(a.reserve_in_usd));
      console.log([dex, a.address, a.name, "reserve USD " + reserve, "events " + (ev.data ?? []).length].join(" | "));
    }
  }
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
