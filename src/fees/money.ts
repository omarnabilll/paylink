export function toMinorUnits(amount: string): bigint {
  if (typeof amount !== 'string' || !/^\d+(\.\d{1,2})?$/.test(amount)) {
    throw new Error('Invalid EGP amount');
  }
  const [whole, fraction = ''] = amount.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

export function fromMinorUnits(amount: bigint): string {
  if (amount < 0n) throw new Error('Amount cannot be negative');
  return `${amount / 100n}.${(amount % 100n).toString().padStart(2, '0')}`;
}

export function percentageBasisPoints(ratePercent: string): bigint {
  if (!/^\d+(\.\d{1,2})?$/.test(ratePercent)) {
    throw new Error('Percentage must have at most two decimal places');
  }
  const rate = toMinorUnits(ratePercent);
  if (rate > 10_000n) throw new Error('Percentage cannot exceed 100%');
  return rate;
}

/** Multiply EGP cents by a percent rate, rounding half-up to the nearest cent. */
export function applyPercentage(amount: bigint, ratePercent: string): bigint {
  const rate = percentageBasisPoints(ratePercent);
  return (amount * rate + 5_000n) / 10_000n;
}
