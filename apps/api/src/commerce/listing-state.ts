import {
  ApiErrorCode,
  COMMERCE_LIMITS,
  type CreateListingRequest,
  type ListingStatus,
} from '@bidplace/contracts';
import { AppException } from '../core/errors';

export const OPEN_LISTING_STATUSES = ['SCHEDULED', 'LIVE'] as const;
// A delayed tick has not created a buyer obligation on a zero-bid lot. Once
// any bid exists (even if later voided), withdrawal instead requires moderation.
export function authorMayWithdraw(
  status: ListingStatus,
  hasBidHistory: boolean,
) {
  return (status === 'SCHEDULED' || status === 'LIVE') && !hasBidHistory;
}
export type EffectiveListingState = ListingStatus | 'AWAITING_CLOSE';
type ClockFields = {
  status: ListingStatus;
  startsAt: Date;
  endsAt: Date | null;
};
export function effectiveListingState(
  listing: ClockFields,
  now: Date,
): EffectiveListingState {
  if (listing.status === 'CANCELLED' || listing.status === 'ENDED')
    return listing.status;
  if (listing.startsAt > now) return 'SCHEDULED';
  if (listing.endsAt && listing.endsAt <= now) return 'AWAITING_CLOSE';
  return 'LIVE';
}

const DAY_MS = 86_400_000;
export function listingSchedule(input: CreateListingRequest, now: Date) {
  if (input.type === 'FIXED')
    return { status: 'LIVE', startsAt: now, endsAt: null } as const;
  if (input.startMode === 'now')
    return {
      status: 'LIVE',
      startsAt: now,
      endsAt: new Date(+now + input.durationDays * DAY_MS),
    } as const;
  const start = new Date(input.startsAt);
  const end = new Date(input.endsAt);
  const duration = +end - +start;
  if (
    +start <= +now ||
    +start > +now + COMMERCE_LIMITS.scheduleMaxDays * DAY_MS ||
    !(
      duration >= COMMERCE_LIMITS.auctionMinDays * DAY_MS &&
      duration <= COMMERCE_LIMITS.auctionMaxDays * DAY_MS
    )
  )
    throw new AppException({
      status: 400,
      code: ApiErrorCode.VALIDATION_ERROR,
      message: 'Invalid auction schedule',
    });
  return { status: 'SCHEDULED', startsAt: start, endsAt: end } as const;
}
