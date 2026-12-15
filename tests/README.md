# Program tests

`knife_guard.test.ts` holds the 9 cases below. They need the Anchor toolchain:

```bash
anchor build && anchor keys sync && anchor build
anchor test --provider.cluster localnet
```

The same 9 cases already pass against the TypeScript mirror of the program (`shared/src/mockbook.test.ts`, `npm test`). There is also a Rust unit test for the guard rule (`cargo test -p knife_guard`) that uses the same numbers as `shared/src/guard.test.ts`.

1. `place` escrows USDC into the bid vault; it rejects a zero amount, a zero price and bad guard params.
2. `cancel` returns the full vault to the owner, and only while the bid is open. Only the owner can cancel: the PDA seeds include the owner. A non-owner case is tested in the mirror only.
3. `keeper_fill` succeeds only when price <= bid AND the guard is clear; a non-keeper signer fails.
4. `keeper_fill` is refused when the guard is tripped (`GuardTripped`).
5. `guard_refund` succeeds only when the guard is tripped, and pays only the owner's USDC account.
6. `guard_refund` with a healthy reserve fails (`GuardNotTripped`): the keeper cannot refund at will.
7. A snapshot older than 180 s fails for both keeper instructions.
8. A refunded, filled or cancelled bid cannot be acted on again (`NotOpen`).
9. **v3 rule:** with `min_price_drop_bps = 1000`, a 70% reserve drop with a flat price cannot refund (`GuardNotTripped`); the same drop with a 12% price drop refunds.
