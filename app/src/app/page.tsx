import Trade from "@/components/Trade";

export default function Home() {
  return (
    <>
      <h1>Knife Guard</h1>
      <p className="lead">
        Every rug checker checks once. Knife Guard keeps checking until your order fills, and refunds it on-chain if the pool rugs first.
      </p>
      <div className="banner small">
        <b>Real pools, test money.</b> The pools you guard are live Solana <b>mainnet</b> pools, priced from CoinGecko
        (price, reserve and liquidity events). Your bid is escrowed in <b>devnet test USDC</b> (no real value) by the Knife
        Guard program on devnet. A refund returns your test USDC; a fill is recorded at the live mainnet price and no token
        is delivered.
      </div>
      <Trade />
    </>
  );
}
