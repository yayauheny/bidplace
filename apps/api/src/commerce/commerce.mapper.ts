import {
  COMMERCE_LIMITS,
  bidStepMinor,
  publicLotSchema,
  type PublicLot,
} from '@bidplace/contracts';
import { minimumBidMinor } from './auction-pricing';
import type { TradeListing } from './commerce-guards';
import { effectiveListingState } from './listing-state';

type LotRow = Pick<
  TradeListing,
  | 'id'
  | 'type'
  | 'status'
  | 'currency'
  | 'priceMinor'
  | 'currentPriceMinor'
  | 'bidCount'
  | 'stepRuleVersion'
  | 'startsAt'
  | 'endsAt'
  | 'contactWindowHours'
  | 'orders'
>;
export function auctionPrice(lot: LotRow) {
  if (lot.type !== 'AUCTION' || !lot.stepRuleVersion)
    throw new Error('Missing auction rule');
  return {
    currency: lot.currency,
    version: lot.stepRuleVersion,
    startPriceMinor: lot.priceMinor,
    currentPriceMinor: lot.currentPriceMinor,
    bidCount: lot.bidCount,
  };
}

export function toPublicLot(
  lot: LotRow,
  now: Date,
  viewer: PublicLot['viewer'],
): PublicLot {
  const effective = effectiveListingState(lot, now);
  const order = lot.orders[0]?.status;
  const mark =
    order === 'COMPLETED'
      ? 'SOLD'
      : order === 'ACTIVE'
        ? 'RESERVED'
        : effective === 'SCHEDULED'
          ? 'SCHEDULED'
          : effective === 'LIVE'
            ? lot.type === 'AUCTION'
              ? 'AUCTION'
              : 'BUY'
            : null;
  const minimum =
    lot.type === 'AUCTION' ? minimumBidMinor(auctionPrice(lot)) : null;
  return publicLotSchema.parse({
    id: lot.id,
    type: lot.type,
    effectiveStatus: effective,
    currency: lot.currency,
    priceMinor: lot.type === 'AUCTION' ? lot.currentPriceMinor : lot.priceMinor,
    minimumBidMinor:
      minimum !== null && minimum <= COMMERCE_LIMITS.maxAmountMinor
        ? minimum
        : null,
    bidStepMinor:
      lot.type === 'AUCTION'
        ? bidStepMinor(
            lot.currency,
            lot.currentPriceMinor ?? lot.priceMinor,
            lot.stepRuleVersion,
          )
        : null,
    bidCount: lot.bidCount,
    startsAt: lot.startsAt.toISOString(),
    endsAt: lot.endsAt?.toISOString() ?? null,
    contactWindowHours: lot.contactWindowHours,
    mark,
    serverNow: now.toISOString(),
    viewer,
  });
}
