// On-chain number formats (see programs/knife_guard/src/lib.rs).
/** USD per token x 10^12 (long-tail tokens are tiny). */
export const PRICE_SCALE = 1_000_000_000_000;
export const USDC_DECIMALS = 6;

export function priceToScaled(usd: number): bigint {
  if (!Number.isFinite(usd) || usd <= 0) throw new Error("price must be a positive number");
  return BigInt(Math.round(usd * PRICE_SCALE));
}

export function scaledToPrice(scaled: bigint): number {
  return Number(scaled) / PRICE_SCALE;
}

export const usdcToMicro = (usdc: number) => Math.round(usdc * 10 ** USDC_DECIMALS);
export const microToUsdc = (micro: number) => micro / 10 ** USDC_DECIMALS;
