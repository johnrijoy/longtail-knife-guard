# Evidence behind keeper decisions

The keeper writes one file per fill or refund to `devnet/<bid account>.json`. Each file holds:
- the raw CoinGecko API responses it read: `pools/multi` and `liquidity_events` (no API key inside)
- the price and reserve it attested
- the `evidence_hash` it sent to the program

Re-check every file against its devnet transaction (no key needed):

```bash
npm run verify-evidence -w keeper
```

The check does four things:
- recomputes the sha256 of each response body
- confirms the attested price and reserve match what CoinGecko returned
- recomputes the evidence hash
- reads the transaction's `BidClosed` event on devnet and compares the hash

Data by [CoinGecko](https://www.coingecko.com/en/api).
