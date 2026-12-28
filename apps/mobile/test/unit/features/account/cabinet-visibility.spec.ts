/** @vitest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  useAuthorCabinetVisibility,
  type CabinetVisibilityIntent,
} from '../../../../src/features/account/use-author-cabinet';
import {
  authKeys,
  ownerWorkKeys,
  replaceAuthenticatedSession,
} from '../../../../src/lib/query-cache';
import { flush, waitFor } from '../../../../src/testing/dom';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const api = vi.hoisted(() => ({
  hide: vi.fn(),
  restore: vi.fn(),
  getProduct: vi.fn(),
}));
vi.mock('../../../../src/providers/api-provider', () => ({
  useApiClient: () => ({
    portfolio: { hideWork: api.hide, unhideWork: api.restore },
    sellers: { getProduct: api.getProduct },
  }),
}));
const A: CabinetVisibilityIntent = {
  workId: 'work-a',
  action: 'hide',
  expectedVersion: 7,
};
const B: CabinetVisibilityIntent = {
  workId: 'work-b',
  action: 'hide',
  expectedVersion: 12,
};
const C: CabinetVisibilityIntent = {
  workId: 'work-c',
  action: 'hide',
  expectedVersion: 2,
};
let cleanup: (() => void) | undefined;
function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  client.setQueryData(authKeys.session, { id: 'owner-a' });
  let hook!: ReturnType<typeof useAuthorCabinetVisibility>;
  const root = createRoot(document.createElement('div'));
  function Probe() {
    hook = useAuthorCabinetVisibility();
    return null;
  }
  act(() =>
    root.render(
      createElement(QueryClientProvider, { client }, createElement(Probe)),
    ),
  );
  cleanup = () => {
    act(() => root.unmount());
    client.clear();
  };
  return {
    client,
    get hook() {
      return hook;
    },
    begin(intent: CabinetVisibilityIntent) {
      act(() => {
        expect(hook.begin(intent)).toBe(true);
      });
    },
    confirm() {
      act(() => hook.confirm());
    },
  };
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
}
beforeEach(() => {
  api.hide.mockReset();
  api.restore.mockReset();
  api.getProduct.mockReset();
  api.hide.mockResolvedValue(undefined);
  api.restore.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  vi.restoreAllMocks();
});

it('cancelling failed hide A clears its error; confirming B addresses only B and its version', async () => {
  const view = mount();
  api.hide.mockRejectedValueOnce(new Error('offline'));
  view.begin(A);
  view.confirm();
  await waitFor(() => expect(view.hook.mutation.isError).toBe(true));
  expect(api.hide).toHaveBeenLastCalledWith(A.workId, A.expectedVersion);
  act(() => view.hook.cancel());
  expect(view.hook.intent).toBeNull();
  view.begin(B);
  expect(view.hook.mutation.isError).toBe(false);
  view.confirm();
  await waitFor(() => expect(view.hook.intent).toBeNull());
  expect(api.hide.mock.calls).toEqual([
    [A.workId, 7],
    [B.workId, 12],
  ]);
});
it('failed restore cannot be retried after selecting a different work to hide', async () => {
  const view = mount();
  api.restore.mockRejectedValueOnce(new Error('offline'));
  act(() => view.hook.restore(A.workId, A.expectedVersion));
  await waitFor(() => expect(view.hook.mutation.isError).toBe(true));
  expect(view.hook.intent?.action).toBe('restore');
  view.begin(B);
  expect(view.hook.mutation.isError).toBe(false);
  view.confirm();
  await waitFor(() => expect(view.hook.intent).toBeNull());
  expect(api.restore.mock.calls).toEqual([[A.workId, 7]]);
  expect(api.hide.mock.calls).toEqual([[B.workId, 12]]);
});
it('a pending operation owns its target, rejecting a second confirm, cancel and selection change', async () => {
  const view = mount();
  const request = deferred();
  api.hide.mockReturnValueOnce(request.promise);
  view.begin(A);
  act(() => {
    view.hook.confirm();
    view.hook.confirm();
    expect(view.hook.begin(B)).toBe(false);
    view.hook.cancel();
  });
  await waitFor(() => expect(api.hide).toHaveBeenCalledTimes(1));
  expect(view.hook.intent).toEqual(A);
  await act(async () => request.resolve());
  await waitFor(() => expect(view.hook.intent).toBeNull());
  view.begin(B);
  view.confirm();
  await waitFor(() => expect(api.hide).toHaveBeenCalledTimes(2));
  expect(api.hide).toHaveBeenLastCalledWith(B.workId, 12);
});
it('retries the same failed un-cancelled intent at the captured version and closes only on success', async () => {
  const view = mount();
  api.hide.mockRejectedValueOnce(new Error('offline'));
  view.begin(A);
  view.confirm();
  await waitFor(() => expect(view.hook.mutation.isError).toBe(true));
  expect(view.hook.intent).toEqual(A);
  act(() => view.hook.retry());
  await waitFor(() => expect(view.hook.intent).toBeNull());
  expect(api.hide.mock.calls).toEqual([
    [A.workId, 7],
    [A.workId, 7],
  ]);
});
it('a late response from the previous session neither invalidates the new cabinet nor clears its intent', async () => {
  const view = mount();
  const old = deferred();
  api.hide.mockReturnValueOnce(old.promise);
  view.begin(A);
  view.confirm();
  await waitFor(() => expect(api.hide).toHaveBeenCalledTimes(1));
  await act(
    async () =>
      await replaceAuthenticatedSession(view.client, { id: 'owner-b' }),
  );
  expect(view.hook.intent).toBeNull();
  const cabinet = { works: [{ id: B.workId }] };
  view.client.setQueryData(ownerWorkKeys.cabinet, cabinet);
  const invalidate = vi.spyOn(view.client, 'invalidateQueries');
  view.begin(B);
  const next = deferred();
  api.hide.mockReturnValueOnce(next.promise);
  view.confirm();
  await waitFor(() => expect(api.hide).toHaveBeenCalledTimes(2));
  await act(async () => old.resolve());
  await flush();
  expect(view.hook.intent).toEqual(B);
  expect(invalidate).not.toHaveBeenCalled();
  expect(view.client.getQueryData(ownerWorkKeys.cabinet)).toEqual(cabinet);
  act(() => expect(view.hook.begin(C)).toBe(false));
  await act(async () => next.resolve());
  await waitFor(() => expect(view.hook.intent).toBeNull());
});

it('public card lookups and hide confirmation are single flight; a later selection is bound to the returned title and version', async () => {
  const view = mount();
  const first = deferred();
  api.getProduct.mockImplementationOnce(async () => {
    await first.promise;
    return { product: { id: A.workId, title: 'Work A', contentVersion: 7 } };
  });
  api.getProduct.mockResolvedValueOnce({
    product: { id: B.workId, title: 'Work B', contentVersion: 12 },
  });
  act(() => {
    void view.hook.prepareHide(A.workId);
    void view.hook.prepareHide(B.workId);
  });
  expect(api.getProduct.mock.calls).toEqual([[A.workId]]);
  expect(view.hook.isPreparing).toBe(true);
  await act(async () => first.resolve());
  expect(view.hook.intent).toEqual({ ...A, title: 'Work A' });
  const hide = deferred();
  api.hide.mockReturnValueOnce(hide.promise);
  act(() => {
    view.hook.confirm();
    view.hook.cancel();
    void view.hook.prepareHide(B.workId);
  });
  expect(api.getProduct.mock.calls).toEqual([[A.workId]]);
  await waitFor(() => expect(api.hide).toHaveBeenLastCalledWith(A.workId, 7));
  await act(async () => hide.resolve());
  await waitFor(() => expect(view.hook.intent).toBeNull());
  await act(async () => view.hook.prepareHide(B.workId));
  expect(view.hook.intent).toEqual({ ...B, title: 'Work B' });
  view.confirm();
  await waitFor(() => expect(api.hide).toHaveBeenLastCalledWith(B.workId, 12));
});
