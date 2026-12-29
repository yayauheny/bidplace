import { createListingRequestSchema, getBidRule } from '@bidplace/contracts';
import { describe, expect, it } from 'vitest';
import {
  minimumBidMinor,
  assertBidAmount,
  extendedDeadline,
} from '../../../src/commerce/auction-pricing';
import {
  effectiveListingState,
  listingSchedule,
} from '../../../src/commerce/listing-state';

const byn = {
  currency: 'BYN' as const,
  version: 'BYN_V1',
  startPriceMinor: 500,
  currentPriceMinor: 500,
  bidCount: 0,
};
describe('auction amounts and deadlines from frozen listing terms', () => {
  it('refuses even a first bid on a lot with an unknown stored rule', () => {
    expect(() => minimumBidMinor({ ...byn, version: 'unknown' })).toThrow();
    expect(() => minimumBidMinor({ ...byn, version: 'RUB_V1' })).toThrow();
    expect(minimumBidMinor(byn)).toBe(500);
  });
  it('accepts a multiple of the minimum unit, not just of the current tier', () => {
    const stepped = { ...byn, currentPriceMinor: 2550, bidCount: 1 };
    expect(minimumBidMinor(stepped)).toBe(2650);
    expect(() => assertBidAmount(stepped, 2650)).not.toThrow();
    for (const n of [2600, 2651, 100_000_050])
      expect(() => assertBidAmount(stepped, n)).toThrow();
  });
  it('accepts the exact RUB quote at the 500→525 tier boundary and a 525 RUB opening', () => {
    const rub = {
      currency: 'RUB' as const,
      version: 'RUB_V1',
      startPriceMinor: 52_500,
      currentPriceMinor: 52_500,
      bidCount: 0,
    };
    expect(minimumBidMinor(rub)).toBe(52_500);
    expect(() => assertBidAmount(rub, 52_500)).not.toThrow();
    const after500 = {
      ...rub,
      startPriceMinor: 50_000,
      currentPriceMinor: 50_000,
      bidCount: 1,
    };
    expect(minimumBidMinor(after500)).toBe(52_500);
    expect(() => assertBidAmount(after500, 52_500)).not.toThrow();
    expect(() => assertBidAmount(after500, 52_000)).toThrow();
    expect(() => assertBidAmount(after500, 52_501)).toThrow();
  });
  it('soft-closes from DB time, not the old end, and never exceeds ten extra minutes', () => {
    const end = new Date(5000000),
      rule = getBidRule('BYN', 'BYN_V1');
    const extend = (existing: number, now: number) =>
      +extendedDeadline(
        new Date(+end + existing),
        end,
        new Date(+end + now),
        rule,
      ) - +end;
    expect(extend(0, -60_001)).toBe(0);
    expect(extend(0, -10_000)).toBe(50_000);
    expect(extend(590000, 589000)).toBe(600000);
    expect(extend(0, 0)).toBe(0);
  });
  it('uses the post-lock clock for schedules, rejects past or >30-day start, keeps 1–14 day durations', () => {
    const now = new Date('2030-01-01T00:00:00Z'),
      day = 86400000;
    for (const d of [1, 14]) {
      const row = listingSchedule(
        createListingRequestSchema.parse({
          type: 'AUCTION',
          startMode: 'now',
          durationDays: d,
          startPriceMinor: 1000,
          currency: 'BYN',
        }),
        now,
      );
      expect(+row.startsAt).toBe(+now);
      expect(+row.endsAt!).toBe(+now + d * day);
    }
    const planned = (delta: number) =>
      createListingRequestSchema.parse({
        type: 'AUCTION',
        startMode: 'scheduled',
        startsAt: new Date(+now + delta).toISOString(),
        endsAt: new Date(+now + delta + day).toISOString(),
        startPriceMinor: 1000,
        currency: 'BYN',
      });
    for (const delta of [-1, 0, 31 * day])
      expect(() => listingSchedule(planned(delta), now)).toThrow();
    const row = listingSchedule(planned(day), now);
    expect(effectiveListingState(row, now)).toBe('SCHEDULED');
    expect(effectiveListingState(row, row.startsAt)).toBe('LIVE');
    expect(effectiveListingState(row, row.endsAt!)).toBe('AWAITING_CLOSE');
  });
});
