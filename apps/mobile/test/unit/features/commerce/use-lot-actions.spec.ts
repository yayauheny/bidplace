/**
 * @vitest-environment jsdom
 */
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ApiClientError } from '@bidplace/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PublicLot } from '@bidplace/contracts';

import {
  advanceAuthEpoch,
  authKeys,
  commerceKeys,
} from '../../../../src/lib/query-cache';
import {
  usePlaceBid,
  usePurchase,
} from '../../../../src/features/commerce/use-lot-actions';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const WORK_A = 'lotPanelAa1';
const WORK_B = 'lotPanelBb2';
const LISTING = '11111111-1111-4111-8111-111111111111';

const harness = vi.hoisted(() => ({
  userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' as string | null,
  publicId: 'lotPanelAa1',
  listingId: '11111111-1111-4111-8111-111111111111' as string | null,
  placeBid: vi.fn(),
  purchase: vi.fn(),
  buy: null as
    | null
    | ((
        amountMinor: number,
        comment: string,
      ) => Promise<{ status: string; value?: { applied: boolean } }>),
  submit: null as null | ((amountMinor: number) => Promise<{ status: string }>),
  bump: () => {},
}));

vi.mock('../../../../src/providers/auth-provider', () => ({
  useAuth: () => ({
    user: harness.userId ? { id: harness.userId } : null,
  }),
}));

vi.mock('../../../../src/providers/api-provider', () => ({
  useApiClient: () => ({
    commerce: { placeBid: harness.placeBid, purchase: harness.purchase },
  }),
}));

function lot(): PublicLot {
  return {
    id: LISTING,
    type: 'AUCTION',
    effectiveStatus: 'LIVE',
    currency: 'BYN',
    priceMinor: 50_000,
    bidStepMinor: 1000,
    minimumBidMinor: 51_000,
    bidCount: 2,
    startsAt: '2026-11-01T09:00:00.000Z',
    endsAt: '2026-11-01T12:00:00.000Z',
    contactWindowHours: 24,
    mark: 'AUCTION',
    serverNow: '2026-11-01T10:00:00.000Z',
    viewer: {
      role: 'buyer',
      canCancel: false,
      isLeading: true,
      blockedReason: 'BID_ALREADY_LEADING' as const,
    },
  };
}

function Probe() {
  const bid = usePlaceBid(harness.publicId, harness.listingId);
  harness.submit = bid.submit;
  harness.buy = usePurchase(harness.publicId, harness.listingId).submit;
  return null;
}

function App() {
  const [tick, setTick] = useState(0);
  harness.bump = () => setTick((value) => value + 1);
  return createElement(Probe, { tick });
}

describe('usePlaceBid', () => {
  let root: Root | null = null;
  let client: QueryClient | null = null;

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    client?.clear();
    client = null;
    harness.userId = USER_A;
    harness.publicId = WORK_A;
    harness.listingId = LISTING;
    harness.placeBid.mockReset();
    harness.purchase.mockReset();
    harness.buy = null;
    harness.submit = null;
  });

  function render() {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    queryClient.setQueryData(authKeys.session, { id: USER_A });
    client = queryClient;
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => {
      root?.render(
        createElement(QueryClientProvider, {
          client: queryClient,
          children: createElement(App),
        }),
      );
    });
  }

  it('sends one request for a double press and a new key after success', async () => {
    let resolveBid: (value: { lot: PublicLot }) => void = () => {};
    harness.placeBid.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveBid = resolve;
        }),
    );
    render();
    const first = harness.submit?.(50_100);
    const second = await harness.submit?.(50_100);
    expect(second).toEqual({ status: 'busy' });
    await act(async () => {
      await Promise.resolve();
    });
    expect(harness.placeBid).toHaveBeenCalledTimes(1);
    expect(harness.placeBid).toHaveBeenCalledWith(LISTING, {
      amountMinor: 50100,
      confirmed: true,
      idempotencyKey: expect.any(String),
    });
    const firstKey = harness.placeBid.mock.calls[0]?.[1]
      .idempotencyKey as string;
    resolveBid({ lot: lot() });
    await act(async () => {
      await first;
    });
    expect(
      client?.getQueryData(commerceKeys.lot(WORK_A, USER_A)),
    ).toMatchObject({
      id: LISTING,
    });
    harness.placeBid.mockResolvedValue({ lot: lot() });
    await act(async () => {
      await harness.submit?.(52_600);
    });
    const secondKey = harness.placeBid.mock.calls[1]?.[1]
      .idempotencyKey as string;
    expect(secondKey).not.toBe(firstKey);
  });

  it('keeps the key when the response is lost and does not store it for another user', async () => {
    let resolveBid: (value: { lot: PublicLot }) => void = () => {};
    harness.placeBid.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveBid = resolve;
        }),
    );
    render();
    const pending = harness.submit?.(50_100);
    await act(async () => {
      await Promise.resolve();
    });
    const key = harness.placeBid.mock.calls[0]?.[1].idempotencyKey as string;
    harness.userId = USER_B;
    harness.publicId = WORK_B;
    act(() => harness.bump());
    resolveBid({ lot: lot() });
    await act(async () => {
      await pending;
    });
    expect(
      client?.getQueryData(commerceKeys.lot(WORK_A, USER_A)),
    ).toBeUndefined();
    expect(
      client?.getQueryData(commerceKeys.lot(WORK_B, USER_B)),
    ).toBeUndefined();
    harness.placeBid.mockRejectedValue(
      new ApiClientError('down', { kind: 'network', status: 0 }),
    );
    await act(async () => {
      await harness.submit?.(50_100);
    });
    expect(harness.placeBid.mock.calls[1]?.[1].idempotencyKey).not.toBe(key);
    expect(
      client?.getQueryState(commerceKeys.lot(WORK_B, USER_B))?.isInvalidated,
    ).toBeFalsy();
  });

  it('invalidates the lot when the server rejects the amount', async () => {
    render();
    client?.setQueryData(commerceKeys.lot(WORK_A, USER_A), lot());
    harness.placeBid.mockRejectedValue(
      new ApiClientError('low', {
        kind: 'conflict',
        status: 409,
        code: 'BID_TOO_LOW',
      }),
    );
    await act(async () => {
      await harness.submit?.(50_100);
    });
    expect(
      client?.getQueryState(commerceKeys.lot(WORK_A, USER_A))?.isInvalidated,
    ).toBe(true);
  });

  it.each(['unmount', 'session replacement', 'work round trip'] as const)(
    'does not apply a late purchase after %s',
    async (transition) => {
      let resolvePurchase: (value: {
        lot: PublicLot;
        order: { publicId: string; dealCode: string };
      }) => void = () => {};
      harness.purchase.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolvePurchase = resolve;
          }),
      );
      render();
      const pending = harness.buy?.(50100, '');
      await act(async () => {
        await Promise.resolve();
      });
      if (transition === 'unmount') {
        act(() => root?.unmount());
        root = null;
      } else if (transition === 'session replacement') {
        act(() => {
          if (client) advanceAuthEpoch(client);
        });
      } else {
        harness.publicId = WORK_B;
        act(() => harness.bump());
        harness.publicId = WORK_A;
        act(() => harness.bump());
      }
      resolvePurchase({
        lot: lot(),
        order: { publicId: 'orderPanel1', dealCode: '123456' },
      });
      await act(async () => {
        await pending;
      });
      expect((await pending)?.value?.applied).toBe(false);
      expect(
        client?.getQueryData(commerceKeys.lot(WORK_A, USER_A)),
      ).toBeUndefined();
    },
  );

  it('replays the exact confirmed price and comment after a lost purchase response', async () => {
    harness.purchase.mockRejectedValue(
      new ApiClientError('network', { kind: 'network', status: 0 }),
    );
    render();
    await act(async () => {
      await harness.buy?.(50000, 'hello');
      await harness.buy?.(50000, 'hello');
      await harness.buy?.(51000, 'hello');
    });
    const [first, retry, changed] = harness.purchase.mock.calls.map(
      (call) => call[1],
    );
    expect(first).toEqual({
      amountMinor: 50000,
      confirmed: true,
      idempotencyKey: expect.any(String),
      comment: 'hello',
    });
    expect(retry).toEqual(first);
    expect(changed.idempotencyKey).not.toBe(first.idempotencyKey);
  });

  it.each(['bid', 'purchase'] as const)(
    'does not start %s queued by a retired session',
    async (action) => {
      harness.placeBid.mockResolvedValue({ lot: lot() });
      harness.purchase.mockResolvedValue({
        lot: lot(),
        order: { publicId: 'orderPanel1', dealCode: '123456' },
      });
      render();
      const pending =
        action === 'bid' ? harness.submit?.(50100) : harness.buy?.(50100, '');
      act(() => {
        if (client) advanceAuthEpoch(client);
      });
      await act(async () => {
        await pending;
      });
      expect(harness.placeBid).not.toHaveBeenCalled();
      expect(harness.purchase).not.toHaveBeenCalled();
    },
  );
});
