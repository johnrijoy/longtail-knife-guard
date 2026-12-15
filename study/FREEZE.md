# Study freeze

Each protocol's sha256 (of the file with LF line endings) is recorded here before any outcome under it was computed. `npm run study` and `npm run collect -w study` refuse to run if a protocol file no longer matches its line below. Check with `npm run hash -w study`.

| Version | File | Frozen in the repo (UTC) | Memo text | Devnet Memo signature |
|---|---|---|---|---|
| v1 | `protocol-v1.json` | 2026-12-11 01:20 | `knife-guard-study-v1 adbea539b6ad10b5f78c98a3d811f20f82a27d4b624fa593127d911d25812bc6` | [2CdMA4qeNUbGeRk1…](https://explorer.solana.com/tx/2CdMA4qeNUbGeRk15eLzT7XuYA4U2dYrc6qgGUMek7utbuwYwob4NWze7RmZrcy2eEvWgYgCm1tfGyw8TDziEUJf?cluster=devnet) |
| v2 | `protocol.json` | 2026-12-11 01:24 | `knife-guard-study-v2 7c35286b039f05b745a08b2c950928080e8349a119a9a2a180a89a6c6f75fafa` | [43gDMBfTLaC6fSNK…](https://explorer.solana.com/tx/43gDMBfTLaC6fSNKVZvijVExfvk4F6nBo3mfHb5n67ZeKMbxnxSfSxF8sGUJ8THpAqDacR1QB7Se6A5NoN5mc38k?cluster=devnet) |
| v3 | `protocol-v3.json` | 2026-12-12 00:50 | `knife-guard-study-v3 30f5cc5891112b857fb4c19aa0736d5b183463612098462ba911fb970abb426b` | [kpiv59ZrTk4hnXZ2…](https://explorer.solana.com/tx/kpiv59ZrTk4hnXZ2RHdaGScRMesKTpXLPyHEwNpr9Gh66xQQHjiTpN5PmtdnxA8gSMWxBrJcbu74fDjofcXcDjP?cluster=devnet) |

## What happened between v1 and v2
- **01:20:** v1 frozen.
- **01:21:** the v1 collection ran. It only fetches inputs and counts eligible pools; it computes no outcomes. Only 5 pools were eligible:
  - v1 needs pools at least 25 h old.
  - 171 of 200 PumpSwap pools and 197 of 200 Meteora DAMM v2 pools in CoinGecko's listing were younger than that.
- **01:24:** v2 was written and frozen **before any replay outcome was computed** under either version. v2 changes only the following:
  - bid placement times (10 min, 2 h and 6 h after pool creation)
  - a right-censored observation window: at least 2 h, at most 24 h
  - the per-DEX cap, raised from 100 to 150
- Both versions are reported. v1 is reported on its own 5-pool sample.

**Honest note:** until the Memos are sent, the only timestamps are this file and the git history. A Memo can only prove that a protocol existed *by the Memo's time*. Send both Memos as soon as a devnet wallet exists.

## v3 (2026-12-12)
- v1/v2 are called **the first frozen rule** from now on. Its results (42% of rugs refunded first, 88% false refunds) stay reported unchanged.
- v3 was written and hash-frozen at 00:50 UTC, **before any v3 data was collected**. It is forward-only: pools created from 2026-12-12 01:00 UTC.
- v3 adds one condition to the guard: a reserve drop trips it only together with a price drop of at least 10%. The floor rule is unchanged. The thresholds come from reasoning written in the protocol.
- **Caveat:** whoever wrote v3 had seen v1/v2 results. That is exactly why v3 is scored only on new pools.
- Any exploratory run of the v3 rule on v2 data is post-hoc and labelled so; it is not evidence.
