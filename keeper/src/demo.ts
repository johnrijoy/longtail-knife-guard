// Seeds the mock order book with one guarded bid on a live PumpSwap pool, so the
// keeper and the UI have something to watch. Usage: npm run demo -w keeper
import { resolve } from "node:path";
import { CoinGecko, DEX_IDS, DEFAULT_GUARD, parsePools, withBook, dataDir, usdcToMicro } from "@kg/shared";

async function main() {
  const cg = new CoinGecko();
  const pools = parsePools((await cg.dexPools("solana", DEX_IDS.pumpswap)).body).filter((p) => p.reserveUsd > 10_000);
  const p = pools[0];
  if (!p) throw new Error("no PumpSwap pool with reserve > $10k found");
  const path = resolve(dataDir(), "mock-book.json");
  const bid = withBook(path, (b) => {
    b.faucet("demo-wallet", 100);
    return b.place("demo-wallet", {
      pool: p.address,
      poolName: p.name,
      usdcAmount: usdcToMicro(25),
      bidPriceUsd: p.priceUsd * 0.8,
      priceAtPlaceUsd: p.priceUsd,
      reserveAtPlaceUsd: Math.floor(p.reserveUsd),
      ...DEFAULT_GUARD,
    });
  });
  console.log(`Placed mock bid #${bid.id} on ${p.name} (${p.address}): 25 USDC at $${bid.bidPriceUsd.toPrecision(4)}, reserve $${Math.round(p.reserveUsd)}.`);
  console.log("Now run: npm run keeper:once");
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
