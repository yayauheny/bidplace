import { describe, expect, it } from 'vitest';
import { assertOrderTransition } from '../../../src/commerce/order-state';

const deadline = new Date('2026-10-15T12:00:00Z');
const active = { status: 'ACTIVE' as const, contactDeadlineAt: deadline };

describe('direct sale: reservation is not a completion', () => {
  it('only a seller can close normally; the buyer can refuse but cannot mark a sale', () => {
    expect(() =>
      assertOrderTransition(active, 'buyer', { to: 'COMPLETED' }, deadline),
    ).toThrow();
    expect(() =>
      assertOrderTransition(
        active,
        'buyer',
        { to: 'FAILED', failReason: 'BUYER_REFUSED' },
        deadline,
      ),
    ).not.toThrow();
    expect(() =>
      assertOrderTransition(active, 'seller', { to: 'COMPLETED' }, deadline),
    ).not.toThrow();
  });
  it('permits no-contact at the precise deadline, never one millisecond earlier', () => {
    const next = {
      to: 'FAILED' as const,
      failReason: 'BUYER_NO_CONTACT' as const,
    };
    expect(() =>
      assertOrderTransition(active, 'seller', next, new Date(+deadline - 1)),
    ).toThrow();
    expect(() =>
      assertOrderTransition(active, 'seller', next, deadline),
    ).not.toThrow();
  });
  it('refuses to record a buyer refusal on the buyer’s behalf', () => {
    expect(() =>
      assertOrderTransition(
        active,
        'seller',
        { to: 'FAILED', failReason: 'BUYER_REFUSED' },
        deadline,
      ),
    ).toThrow();
  });
});
