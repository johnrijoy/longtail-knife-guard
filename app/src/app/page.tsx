import Trade from "@/components/Trade";

/** The signature visual: the price falls toward your bid, the pool is pulled, the shield refunds before the knife lands. */
function Signature() {
  return (
    <svg className="signature" viewBox="0 0 480 300" role="img" aria-label="A price line falls toward a dip bid; the guard refunds before the rug lands">
      <line x1="20" x2="460" y1="168" y2="168" stroke="#6cb6ff" strokeDasharray="5 5" strokeWidth="1.5" />
      <text x="462" y="160" fill="#6cb6ff" fontSize="12" textAnchor="end" fontFamily="monospace">YOUR DIP BID</text>
      <path className="price" d="M20,70 L60,62 L95,82 L130,70 L165,96 L195,88 L228,122 L250,140" fill="none" stroke="#e6edf3" strokeWidth="3" strokeLinejoin="round" />
      <g className="after">
        <path d="M250,140 L268,205 L292,262 L340,272 L460,280" fill="none" stroke="#ff3b3b" strokeWidth="3" strokeDasharray="6 5" />
        <text x="212" y="262" fontSize="30">🔪</text>
        <text x="462" y="246" fill="#ff3b3b" fontSize="13" fontFamily="monospace" textAnchor="end">RUG: LIQUIDITY PULLED</text>
        <text x="120" y="210" fill="#3ddc84" fontSize="14" fontFamily="monospace" fontWeight="700">REFUNDED FIRST ✓</text>
      </g>
      <g className="shieldmark">
        <circle cx="250" cy="140" r="26" fill="rgba(61,220,132,0.14)" stroke="#3ddc84" strokeWidth="2" />
        <text x="250" y="152" fontSize="30" textAnchor="middle">🛡️</text>
      </g>
      <text x="20" y="290" fill="#8b98a5" fontSize="11" fontFamily="monospace">price: CoinGecko · guard: Solana program</text>
    </svg>
  );
}

export default function Home() {
  return (
    <>
      <section className="hero">
        <div>
          <h1>
            Catch the dip.<br />
            <span className="knife">Not the knife.</span>
          </h1>
          <p className="lead">A dip bid that refunds itself on-chain if the pool rugs before it fills.</p>
          <div className="pills">
            <span className="pill"><b>live</b> mainnet pools</span>
            <span className="pill"><b>devnet</b> test USDC</span>
            <span className="pill"><b>on-chain</b> refund rule</span>
          </div>
          <details className="how">
            <summary>How it works · what&apos;s real</summary>
            <ul>
              <li>The pools are live Solana <b>mainnet</b> pools, priced by CoinGecko (price, reserve, liquidity events).</li>
              <li>Your bid is escrowed in <b>devnet test USDC</b> (no real value) by the Knife Guard program on devnet.</li>
              <li>A keeper checks every open bid. If liquidity is pulled and the price falls, the program re-checks the rule and refunds you. A refund can only go back to you.</li>
              <li>If the price reaches your bid while the guard is clear, the bid fills. On devnet a fill is recorded at the live price; no token is delivered.</li>
            </ul>
          </details>
        </div>
        <Signature />
      </section>
      <Trade />
    </>
  );
}
