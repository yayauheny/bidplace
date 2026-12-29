/**
 * @vitest-environment jsdom
 */
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiClientError } from '@bidplace/api-client';

import {
  advanceAuthEpoch,
  authKeys,
  commerceKeys,
} from '../../../../src/lib/query-cache';
import { useOrderCommands } from '../../../../src/features/commerce/use-order-actions';
import { useDeals } from '../../../../src/features/commerce/use-deals';
import { useOrder } from '../../../../src/features/commerce/use-order';
import { createAppQueryClient } from '../../../../src/lib/query-client';
import {
  privateCommerceAccessBlocked,
  recheckPrivateCommerceAccess,
} from '../../../../src/lib/private-commerce-access';
import { waitFor } from '../../../support/dom';
import type { User } from '@bidplace/contracts';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ORDER_A = 'orderPanel1';
const ORDER_B = 'orderPanel2';
const WORK_A = 'workpublic01';
const WORK_B = 'workpublic02';

const harness = vi.hoisted(() => ({
  userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' as string | null,
  publicId: 'orderPanel1',
  workPublicId: 'workpublic01',
  completeOrder: vi.fn(),
  listOrders: vi.fn(),
  getOrder: vi.fn(),
  complete: null as
    | null
    | ((
        input: undefined,
      ) => Promise<{ status: string; value?: { publicId: string } | null }>),
  bump: () => {},
}));

vi.mock('../../../../src/providers/auth-provider', () => ({
  useAuth: () => ({
    user: harness.userId ? { id: harness.userId } : null,
    isAuthenticated: !!harness.userId,
  }),
}));

vi.mock('../../../../src/providers/api-provider', () => ({
  useApiClient: () => ({
    commerce: {
      completeOrder: harness.completeOrder,
      listOrders: harness.listOrders,
      getOrder: harness.getOrder,
      declineOrder: vi.fn(),
      failOrder: vi.fn(),
      updateOrderNote: vi.fn(),
      createOrderReport: vi.fn(),
    },
  }),
}));

function order(publicId: string) {
  return { publicId, status: 'COMPLETED', dealCode: '123456' };
}

function Probe() {
  const commands = useOrderCommands(harness.publicId, harness.workPublicId);
  harness.complete = commands.complete.submit;
  return null;
}

function App() {
  const [tick, setTick] = useState(0);
  harness.bump = () => setTick((value) => value + 1);
  return createElement(Probe, { tick });
}

describe('useOrderCommands', () => {
  let root: Root | null = null;
  let client: QueryClient | null = null;

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    client?.clear();
    client = null;
    harness.userId = USER_A;
    harness.publicId = ORDER_A;
    harness.workPublicId = WORK_A;
    harness.completeOrder.mockReset();
    harness.listOrders.mockReset();
    harness.getOrder.mockReset();
    harness.complete = null;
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

  it('clears the sibling order lists and detail, fences old commands, and fetches fresh after verified recheck', async () => {
    const verified = {
      id: USER_A,
      role: 'user',
      emailVerifiedAt: '2026-12-29T00:00:00Z',
    } as User;
    const cache = createAppQueryClient();
    cache.setQueryData(authKeys.session, verified);
    client = cache;
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    const open = { ...order(ORDER_A), workTitle: 'Previously loaded' };
    const closed = { ...order(ORDER_B), workTitle: 'Previously closed' };
    harness.listOrders.mockImplementation(({ state }) =>
      Promise.resolve({
        orders: [state === 'open' ? open : closed],
        nextCursor: null,
      }),
    );
    harness.getOrder.mockResolvedValue(open);
    const OrderProbe = () => {
      const lists = useDeals('buyer', true);
      const detail = useOrder(ORDER_A);
      const actions = useOrderCommands(ORDER_A, WORK_A);
      harness.complete = actions.complete.submit;
      return createElement(
        'div',
        null,
        JSON.stringify({
          open: lists.open.pages,
          closed: lists.closed.pages,
          detail: privateCommerceAccessBlocked(cache) ? null : detail.data,
        }),
      );
    };
    await act(async () =>
      root?.render(
        createElement(QueryClientProvider, {
          client: cache,
          children: createElement(OrderProbe),
        }),
      ),
    );
    await waitFor(() => {
      expect(host.textContent).toContain(open.workTitle);
      expect(host.textContent).toContain(closed.workTitle);
    });
    const staleSubmit = harness.complete!;
    let releaseOpen: (page: unknown) => void = () => {};
    harness.listOrders.mockImplementation(({ state }) =>
      state === 'closed'
        ? Promise.reject(
            new ApiClientError('Forbidden', { status: 403, kind: 'forbidden' }),
          )
        : new Promise((resolve) => {
            releaseOpen = resolve;
          }),
    );
    let pendingOpen: Promise<void>;
    act(() => {
      pendingOpen = cache.invalidateQueries({
        queryKey: commerceKeys.orders('buyer', 'open'),
      });
    });
    await waitFor(() =>
      expect(harness.listOrders.mock.lastCall?.[0].state).toBe('open'),
    );
    await act(async () =>
      cache.invalidateQueries({
        queryKey: commerceKeys.orders('buyer', 'closed'),
      }),
    );
    await waitFor(() => expect(host.textContent).not.toContain(open.workTitle));
    expect(host.textContent).not.toContain(closed.workTitle);
    expect(cache.getQueryData(commerceKeys.order(ORDER_A))).toBeUndefined();
    await act(async () => {
      releaseOpen({ orders: [open], nextCursor: null });
      await pendingOpen!;
    });
    expect(host.textContent).not.toContain(open.workTitle);
    await act(async () => {
      await staleSubmit(undefined);
    });
    expect(harness.completeOrder).not.toHaveBeenCalled();
    const stillUnverified = { ...verified, emailVerifiedAt: null };
    await act(async () => {
      await recheckPrivateCommerceAccess(cache, async () => stillUnverified);
    });
    expect(privateCommerceAccessBlocked(cache)).toBe(true);
    harness.listOrders.mockResolvedValue({ orders: [], nextCursor: null });
    harness.getOrder.mockResolvedValue({ ...open, workTitle: 'Fresh order' });
    await act(async () => {
      await recheckPrivateCommerceAccess(cache, async () => verified);
    });
    await waitFor(() => expect(host.textContent).toContain('Fresh order'));
    expect(host.textContent).not.toContain(open.workTitle);
    expect(host.textContent).not.toContain(closed.workTitle);
    expect(harness.listOrders.mock.lastCall?.[0].cursor).toBeUndefined();
    host.remove();
  });

  it('completes once while the first request is still open', async () => {
    let resolveComplete: (value: ReturnType<typeof order>) => void = () => {};
    harness.completeOrder.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveComplete = resolve;
        }),
    );
    render();
    const first = harness.complete?.(undefined);
    const second = await harness.complete?.(undefined);
    expect(second).toEqual({ status: 'busy' });
    await act(async () => {
      await Promise.resolve();
    });
    expect(harness.completeOrder).toHaveBeenCalledTimes(1);
    expect(harness.completeOrder).toHaveBeenCalledWith(ORDER_A);
    resolveComplete(order(ORDER_A));
    await act(async () => {
      await first;
    });
    expect(client?.getQueryData(commerceKeys.order(ORDER_A))).toMatchObject({
      publicId: ORDER_A,
      status: 'COMPLETED',
    });
  });

  it('drops a late completion after the account changes', async () => {
    let resolveComplete: (value: ReturnType<typeof order>) => void = () => {};
    harness.completeOrder.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveComplete = resolve;
        }),
    );
    render();
    const pending = harness.complete?.(undefined);
    await act(async () => {
      await Promise.resolve();
    });
    harness.userId = USER_B;
    harness.publicId = ORDER_B;
    harness.workPublicId = WORK_B;
    client?.setQueryData(authKeys.session, { id: USER_B });
    act(() => harness.bump());
    resolveComplete(order(ORDER_A));
    await act(async () => {
      await pending;
    });
    expect(await pending).toEqual({ status: 'accepted', value: null });
    expect(client?.getQueryData(commerceKeys.order(ORDER_A))).toBeUndefined();
    expect(client?.getQueryData(commerceKeys.order(ORDER_B))).toBeUndefined();
  });

  it('refreshes the order when the transition is no longer allowed', async () => {
    harness.completeOrder.mockRejectedValue(
      new ApiClientError('changed', {
        kind: 'conflict',
        status: 409,
        code: 'ORDER_TRANSITION_NOT_ALLOWED',
      }),
    );
    render();
    client?.setQueryData(commerceKeys.order(ORDER_A), order(ORDER_A));
    await act(async () => {
      await harness.complete?.(undefined);
    });
    expect(
      client?.getQueryState(commerceKeys.order(ORDER_A))?.isInvalidated,
    ).toBe(true);
  });

  it('does not refresh another account when a late conflict arrives', async () => {
    let rejectAccept: (error: unknown) => void = () => {};
    harness.completeOrder.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectAccept = reject;
        }),
    );
    render();
    const pending = harness.complete?.(undefined);
    await act(async () => {
      await Promise.resolve();
    });
    harness.userId = USER_B;
    harness.publicId = ORDER_B;
    client?.setQueryData(authKeys.session, { id: USER_B });
    client?.setQueryData(commerceKeys.order(ORDER_B), order(ORDER_B));
    act(() => harness.bump());
    rejectAccept(
      new ApiClientError('changed', {
        kind: 'conflict',
        status: 409,
        code: 'ORDER_TRANSITION_NOT_ALLOWED',
      }),
    );
    await act(async () => {
      await pending;
    });
    expect(
      client?.getQueryState(commerceKeys.order(ORDER_B))?.isInvalidated,
    ).not.toBe(true);
  });

  it.each(['unmount', 'session replacement', 'order round trip'] as const)(
    'drops late private results after %s',
    async (transition) => {
      let resolveComplete: (value: ReturnType<typeof order>) => void = () => {};
      harness.completeOrder.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveComplete = resolve;
          }),
      );
      render();
      const pending = harness.complete?.(undefined);
      await act(async () => {
        await Promise.resolve();
      });
      if (transition === 'unmount') {
        act(() => root?.unmount());
        root = null;
        if (client) advanceAuthEpoch(client);
        client?.setQueryData(authKeys.session, { id: USER_B });
      } else if (transition === 'session replacement') {
        if (client) advanceAuthEpoch(client);
      } else {
        harness.publicId = ORDER_B;
        act(() => harness.bump());
        harness.publicId = ORDER_A;
        act(() => harness.bump());
      }
      resolveComplete(order(ORDER_A));
      await act(async () => {
        await pending;
      });
      expect(await pending).toEqual({ status: 'accepted', value: null });
      expect(client?.getQueryData(commerceKeys.order(ORDER_A))).toBeUndefined();
    },
  );

  it('does not invalidate private data on a late conflict from a retired session', async () => {
    let rejectAccept: (error: unknown) => void = () => {};
    harness.completeOrder.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectAccept = reject;
        }),
    );
    render();
    const pending = harness.complete?.(undefined);
    await act(async () => {
      await Promise.resolve();
    });
    if (client) advanceAuthEpoch(client);
    client?.setQueryData(commerceKeys.order(ORDER_A), order(ORDER_A));
    rejectAccept(
      new ApiClientError('changed', {
        kind: 'conflict',
        status: 409,
        code: 'ORDER_TRANSITION_NOT_ALLOWED',
      }),
    );
    await act(async () => {
      await pending;
    });
    expect(
      client?.getQueryState(commerceKeys.order(ORDER_A))?.isInvalidated,
    ).not.toBe(true);
  });

  it('does not start an order write queued by a retired session', async () => {
    harness.completeOrder.mockResolvedValue(order(ORDER_A));
    render();
    const pending = harness.complete?.(undefined);
    if (client) advanceAuthEpoch(client);
    await act(async () => {
      await pending;
    });
    expect(harness.completeOrder).not.toHaveBeenCalled();
  });
});
