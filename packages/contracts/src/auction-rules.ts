export const COMMERCE_CURRENCIES = ['BYN', 'RUB'] as const;
export type Currency = (typeof COMMERCE_CURRENCIES)[number];

const bidRules = {
  BYN_V1: {
    currency: 'BYN',
    amountUnitMinor: 50,
    softCloseSeconds: 60,
    maxExtensionSeconds: 600,
    steps: [
      { belowMinor: 2_500, stepMinor: 50 },
      { belowMinor: 10_000, stepMinor: 100 },
      { belowMinor: 50_000, stepMinor: 500 },
      { belowMinor: 100_000, stepMinor: 1_000 },
      { belowMinor: null, stepMinor: 2_500 },
    ],
  },
  RUB_V1: {
    currency: 'RUB',
    amountUnitMinor: 500,
    softCloseSeconds: 60,
    maxExtensionSeconds: 600,
    steps: [
      { belowMinor: 50_000, stepMinor: 1_000 },
      { belowMinor: 250_000, stepMinor: 2_500 },
      { belowMinor: 1_000_000, stepMinor: 10_000 },
      { belowMinor: 2_500_000, stepMinor: 25_000 },
      { belowMinor: null, stepMinor: 50_000 },
    ],
  },
} as const;

// A new version gets a new immutable row. Never overwrite rules of a live auction.
const currentVersions = { BYN: 'BYN_V1', RUB: 'RUB_V1' } as const;

export function currentBidRuleVersion(currency: Currency) {
  return currentVersions[currency];
}

export function getBidRule(currency: Currency, storedVersion: string | null) {
  if (storedVersion === 'BYN_V1' || storedVersion === 'RUB_V1') {
    const rule = bidRules[storedVersion];
    if (rule.currency === currency) return rule;
  }
  throw new Error('Unsupported auction rule version for currency');
}

export function bidStepMinor(
  currency: Currency,
  currentMinor: number,
  version: string | null = currentBidRuleVersion(currency),
): number {
  const { steps } = getBidRule(currency, version);
  for (const step of steps)
    if (step.belowMinor === null || currentMinor < step.belowMinor)
      return step.stepMinor;
  throw new Error('Auction rule is missing its final price band');
}
