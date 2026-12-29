import {
  bidStepMinor,
  COMMERCE_LIMITS,
  getBidRule,
  type Currency,
} from '@bidplace/contracts';
import { ApiErrorCode } from '@bidplace/contracts';
import { AppException } from '../core/errors';

export type AuctionPrice = {
  currency: Currency;
  version: string;
  startPriceMinor: number;
  currentPriceMinor: number | null;
  bidCount: number;
};

export function minimumBidMinor(input: AuctionPrice): number {
  getBidRule(input.currency, input.version);
  if (!input.bidCount) return input.startPriceMinor;
  if (input.currentPriceMinor === null)
    throw new Error('Missing current auction price');
  return (
    input.currentPriceMinor +
    bidStepMinor(input.currency, input.currentPriceMinor, input.version)
  );
}

export function assertBidAmount(input: AuctionPrice, amountMinor: number) {
  const minimum = minimumBidMinor(input);
  const unit = getBidRule(input.currency, input.version).amountUnitMinor;
  if (
    !Number.isSafeInteger(amountMinor) ||
    amountMinor <= 0 ||
    amountMinor > COMMERCE_LIMITS.maxAmountMinor ||
    amountMinor % unit !== 0
  )
    throw new AppException({
      status: 400,
      code: ApiErrorCode.BID_AMOUNT_INVALID,
      message: 'Bid amount is invalid',
    });
  if (amountMinor < minimum)
    throw new AppException({
      status: 409,
      code: ApiErrorCode.BID_TOO_LOW,
      message: 'Bid is below the minimum',
    });
}

export function extendedDeadline(
  endsAt: Date,
  originalEndsAt: Date,
  now: Date,
  rule: ReturnType<typeof getBidRule>,
) {
  const remaining = endsAt.getTime() - now.getTime();
  const window = rule.softCloseSeconds * 1_000;
  if (remaining <= 0 || remaining > window) return endsAt;
  return new Date(
    Math.max(
      endsAt.getTime(),
      Math.min(
        now.getTime() + window,
        originalEndsAt.getTime() + rule.maxExtensionSeconds * 1_000,
      ),
    ),
  );
}
