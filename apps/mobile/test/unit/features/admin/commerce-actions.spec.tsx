/** @vitest-environment jsdom */
import React, { act, createElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ApiClientError } from '@bidplace/api-client';
import type { User } from '@bidplace/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createAppQueryClient } from '../../../../src/lib/query-client';
import {
  canUsePrivateCommerce,
  recheckPrivateCommerceAccess,
  retireCommerceOnDeniedRead,
} from '../../../../src/lib/private-commerce-access';
import {
  adminKeys,
  authKeys,
  commerceKeys,
  currentAuthEpoch,
  replaceAuthenticatedSession,
} from '../../../../src/lib/query-cache';
import { setInput, waitFor } from '../../../support/dom';
import { AdminCommerceScreen } from '../../../../src/features/admin/admin-commerce-screen';
import { AdminRemoveListing } from '../../../../src/features/admin/AdminRemoveListing';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const calls = vi.hoisted(() => ({
  reports: vi.fn(),
  reviews: vi.fn(),
  order: vi.fn(),
  resolve: vi.fn(),
  outcome: vi.fn(),
  remove: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock('react-native', () => ({
  View: ({ children }: { children: ReactNode }) => children,
  ScrollView: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('expo-router', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('../../../../src/components/layout', () => ({
  AppShell: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../../../../src/components/layout/use-dock-inset', () => ({
  useDockInset: () => ({ reserve: 0 }),
}));
vi.mock('../../../../src/features/auth/AccountLogoutButton', () => ({
  AccountLogoutButton: () => null,
}));
vi.mock('../../../../src/providers/auth-provider', () => ({
  useAuth: () => ({ refreshSession: calls.refresh }),
}));
vi.mock('../../../../src/providers/api-provider', () => ({
  useApiClient: () => ({
    commerce: {
      listReports: calls.reports,
      listReviewOrders: calls.reviews,
      getOrder: calls.order,
      resolveReport: calls.resolve,
      setOrderOutcome: calls.outcome,
      removeListing: calls.remove,
    },
  }),
}));
vi.mock('../../../../src/components/ui', () => {
  const Button = ({
    label,
    onPress,
    disabled,
  }: {
    label: string;
    onPress: () => void;
    disabled?: boolean;
  }) => createElement('button', { onClick: onPress, disabled }, label);
  return {
    AppText: ({ children }: { children: ReactNode }) => children,
    PageHeader: () => null,
    SecondaryButton: Button,
    TextButton: Button,
    PrimaryButton: Button,
    AppDialog: ({
      open,
      title,
      description,
      children,
    }: {
      open: boolean;
      title: string;
      description: string;
      children: ReactNode;
    }) =>
      open
        ? createElement('div', { role: 'dialog' }, title, description, children)
        : null,
    TextField: ({
      label,
      value,
      onChangeText,
    }: {
      label: string;
      value: string;
      onChangeText: (v: string) => void;
    }) =>
      createElement('input', {
        'aria-label': label,
        value,
        onChange: (e: { target: { value: string } }) =>
          onChangeText(e.target.value),
      }),
  };
});
const orderId = 'abc12345678';
const report = {
  id: 'abf590c5-9207-4e51-9afe-c21d19726927',
  orderPublicId: orderId,
  reason: 'OTHER',
  status: 'OPEN',
  text: 'Не получил работу',
  reporterRole: 'buyer',
};
const listingId = 'ff529ffd-b0a2-4cfd-a0aa-07435824635c';
const workId = 'work1234567';
const admin = {
  id: 'admin-test',
  role: 'admin',
  status: 'active',
  emailVerifiedAt: '2026-12-29T00:00:00Z',
};
let client: QueryClient,
  host: HTMLDivElement,
  root: ReturnType<typeof createRoot>;
function button(label: string) {
  const result = [...host.querySelectorAll('button')].find(
    (el) => el.textContent === label,
  );
  if (!result) throw new Error('No button ' + label);
  return result;
}
function click(label: string) {
  act(() => button(label).click());
}
beforeEach(async () => {
  vi.resetAllMocks();
  client = createAppQueryClient();
  await replaceAuthenticatedSession(client, admin);
  calls.refresh.mockResolvedValue(admin);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  calls.reviews.mockResolvedValue({ orders: [], nextCursor: null });
  calls.reports.mockResolvedValue({ reports: [report], nextCursor: null });
  calls.order.mockResolvedValue({
    publicId: orderId,
    role: 'admin',
    status: 'ACTIVE',
    workTitle: 'Часы',
    amountMinor: 100,
    currency: 'BYN',
    dealCode: '123456',
  });
});
afterEach(() => {
  act(() => root.unmount());
  client.clear();
  host.remove();
});
async function render(element: ReactNode) {
  await act(async () =>
    root.render(
      createElement(QueryClientProvider, { client, children: element }),
    ),
  );
}

it('resolves only the selected report with a reason; the order does not change', async () => {
  await render(<AdminCommerceScreen />);
  await waitFor(() => expect(host.textContent).toContain(report.text));
  expect(host.textContent).toContain('Покупатель');
  click('Подтвердить жалобу');
  expect(button('Подтвердить').disabled).toBe(true);
  setInput(host, 'Основание решения', ' Проверено ');
  expect(host.querySelector('[role=dialog]')?.textContent).toContain(orderId);
  act(() => {
    button('Подтвердить').click();
    button('Подтвердить').click();
  });
  await waitFor(() => expect(calls.resolve).toHaveBeenCalledTimes(1));
  expect(calls.resolve).toHaveBeenCalledWith(report.id, {
    status: 'UPHELD',
    adminNote: 'Проверено',
  });
  expect(calls.outcome).not.toHaveBeenCalled();
});
it('pins the displayed order status and prevents applying a decision after session retirement', async () => {
  await render(<AdminCommerceScreen />);
  await waitFor(() => expect(host.textContent).toContain(report.text));
  click('Открыть сделку');
  await waitFor(() => expect(host.textContent).toContain('Часы'));
  click('Отметить состоявшейся');
  setInput(host, 'Основание решения', 'Получено');
  click('Подтвердить');
  await waitFor(() =>
    expect(calls.outcome).toHaveBeenCalledWith(orderId, {
      to: 'COMPLETED',
      expectedStatus: 'ACTIVE',
      reason: 'Получено',
    }),
  );
  click('Отклонить жалобу');
  setInput(host, 'Основание решения', 'Не доказано');
  const retired = button('Подтвердить');
  await act(async () => replaceAuthenticatedSession(client, null));
  act(() => retired.click());
  expect(calls.resolve).not.toHaveBeenCalled();
  expect(host.textContent).not.toContain(report.text);
});
it('cannot remove a later relist from a confirmation opened on the old lot', async () => {
  const key = commerceKeys.lot(workId, admin.id);
  client.setQueryData(key, {
    id: listingId,
    viewer: { role: 'admin' },
    effectiveStatus: 'LIVE',
  });
  await render(<AdminRemoveListing publicId={workId} listingId={listingId} />);
  click('Снять лот');
  setInput(host, 'Основание решения', 'Запрещённый предмет');
  client.setQueryData(key, {
    id: 'different',
    viewer: { role: 'admin' },
    effectiveStatus: 'LIVE',
  });
  click('Подтвердить');
  expect(calls.remove).not.toHaveBeenCalled();
  client.setQueryData(key, {
    id: listingId,
    viewer: { role: 'admin' },
    effectiveStatus: 'LIVE',
  });
  act(() => {
    retireCommerceOnDeniedRead(
      client,
      currentAuthEpoch(client),
      new ApiClientError('Forbidden', { status: 403, kind: 'forbidden' }),
    );
  });
  expect(host.textContent).not.toContain('Снять лот');
  const unverifiedAdmin = { ...admin, emailVerifiedAt: null } as User;
  await act(async () => {
    await recheckPrivateCommerceAccess(client, async () => {
      client.setQueryData(authKeys.session, unverifiedAdmin);
      return unverifiedAdmin;
    });
  });
  expect(canUsePrivateCommerce(client)).toBe(false);
  click('Снять лот');
  setInput(host, 'Основание решения', 'Решение');
  click('Подтвердить');
  await waitFor(() =>
    expect(calls.remove).toHaveBeenCalledWith(listingId, { reason: 'Решение' }),
  );
});

it('includes the previous failure when correcting a failed order', async () => {
  calls.order.mockResolvedValue({
    publicId: orderId,
    role: 'admin',
    status: 'FAILED',
    failReason: 'BUYER_NO_CONTACT',
    faultSide: 'BUYER',
    workTitle: 'Часы',
    amountMinor: 100,
    currency: 'BYN',
  });
  await render(<AdminCommerceScreen />);
  await waitFor(() => expect(host.textContent).toContain(report.text));
  click('Открыть сделку');
  await waitFor(() => expect(host.textContent).toContain('Часы'));
  click('Отметить состоявшейся');
  setInput(host, 'Основание решения', 'Доставка подтверждена');
  click('Подтвердить');
  await waitFor(() =>
    expect(calls.outcome).toHaveBeenCalledWith(orderId, {
      to: 'COMPLETED',
      expectedStatus: 'FAILED',
      expectedFailure: { reason: 'BUYER_NO_CONTACT', faultSide: 'BUYER' },
      reason: 'Доставка подтверждена',
    }),
  );
});

it('opens a flagged order without a report or knowing its ID', async () => {
  calls.reports.mockResolvedValue({ reports: [report], nextCursor: null });
  calls.reviews
    .mockResolvedValueOnce({
      orders: [{ publicId: orderId, workTitle: 'Часы' }],
      nextCursor: orderId,
    })
    .mockRejectedValueOnce(
      new ApiClientError('Offline', { kind: 'network', status: 0 }),
    )
    .mockResolvedValueOnce({ orders: [], nextCursor: null });
  await render(<AdminCommerceScreen />);
  await waitFor(() => expect(host.textContent).toContain('Часы'));
  click('Ещё сделки на проверке');
  await waitFor(() =>
    expect(host.textContent).toContain('Повторить загрузку сделок'),
  );
  expect(host.textContent).toContain('Часы');
  expect(host.textContent).toContain(report.text);
  expect(host.textContent).toContain('Подтвердить жалобу');
  click('Повторить загрузку сделок');
  await waitFor(() =>
    expect(host.textContent).not.toContain('Повторить загрузку сделок'),
  );
  expect(calls.reviews.mock.calls.map(([params]) => params.cursor)).toEqual([
    undefined,
    orderId,
    orderId,
  ]);
  click('Часы · ' + orderId);
  await waitFor(() =>
    expect(calls.order).toHaveBeenCalledWith(orderId, expect.anything()),
  );
  expect(host.textContent).toContain('Сделки на ручной проверке');
});

it('retains a failed next page read-only and retries that cursor, not the first page', async () => {
  const next = { ...report, id: 'report-2', text: 'Вторая жалоба' };
  calls.reports
    .mockReset()
    .mockResolvedValueOnce({ reports: [report], nextCursor: 'page-2' })
    .mockRejectedValueOnce(
      new ApiClientError('Unavailable', { kind: 'server', status: 503 }),
    )
    .mockResolvedValueOnce({ reports: [next], nextCursor: null });
  await render(<AdminCommerceScreen />);
  await waitFor(() => expect(host.textContent).toContain(report.text));
  click('Ещё жалобы');
  await waitFor(() => expect(host.textContent).toContain('Повторить загрузку'));
  expect(host.textContent).toContain(report.text);
  expect(host.textContent).not.toContain('Подтвердить жалобу');
  click('Повторить загрузку');
  await waitFor(() => expect(host.textContent).toContain(next.text));
  expect(host.textContent).toContain(report.text);
  expect(calls.reports.mock.calls.map(([params]) => params.cursor)).toEqual([
    undefined,
    'page-2',
    'page-2',
  ]);
});
it('retires all cached rows and actions on an unauthorized response', async () => {
  calls.reports
    .mockResolvedValueOnce({ reports: [report], nextCursor: 'old' })
    .mockRejectedValueOnce(
      new ApiClientError('Denied', { kind: 'unauthorized', status: 401 }),
    );
  await render(<AdminCommerceScreen />);
  await waitFor(() => expect(host.textContent).toContain(report.text));
  click('Ещё жалобы');
  await waitFor(() => expect(client.getQueryData(authKeys.session)).toBeNull());
  expect(host.textContent).not.toContain(report.text);
  expect(
    client.getQueryData(adminKeys.commerce('reports:OPEN')),
  ).toBeUndefined();
});

it('withdraws both admin queues and a selected decision on shared 403; retries only with fresh verified authority', async () => {
  const review = { publicId: orderId, workTitle: 'Часы на проверке' };
  const changed = { ...report, text: 'Новая жалоба' };
  calls.reviews.mockResolvedValue({
    orders: [review],
    nextCursor: 'old-review',
  });
  calls.reports.mockResolvedValue({ reports: [report], nextCursor: null });
  await render(<AdminCommerceScreen />);
  await waitFor(() => expect(host.textContent).toContain(review.workTitle));
  click('Открыть сделку');
  await waitFor(() =>
    expect(host.textContent).toContain('Отметить состоявшейся'),
  );
  click('Отметить состоявшейся');
  setInput(host, 'Основание решения', 'Получено');
  const staleConfirm = button('Подтвердить');
  calls.reviews.mockRejectedValueOnce(
    new ApiClientError('Forbidden', { kind: 'forbidden', status: 403 }),
  );
  await act(async () => {
    await client.invalidateQueries({
      queryKey: adminKeys.commerce('review-orders'),
    });
  });
  await waitFor(() => expect(host.textContent).not.toContain(review.workTitle));
  expect(host.textContent).not.toContain(report.text);
  expect(host.textContent).not.toContain('Отметить состоявшейся');
  expect(host.querySelector('[role=dialog]')).toBeNull();
  act(() => staleConfirm.click());
  expect(calls.outcome).not.toHaveBeenCalled();
  expect(client.getQueryData(authKeys.session)).toMatchObject({ id: admin.id });
  calls.refresh.mockRejectedValueOnce(
    new ApiClientError('Offline', { kind: 'network', status: 0 }),
  );
  click('Проверить доступ');
  await waitFor(() => expect(calls.refresh).toHaveBeenCalledTimes(1));
  expect(host.textContent).not.toContain(report.text);
  expect(host.textContent).not.toContain(review.workTitle);
  const unverifiedAdmin = { ...admin, emailVerifiedAt: null };
  calls.refresh.mockImplementationOnce(async () => {
    client.setQueryData(authKeys.session, unverifiedAdmin);
    return unverifiedAdmin;
  });
  click('Проверить доступ');
  await waitFor(() => expect(calls.refresh).toHaveBeenCalledTimes(2));
  expect(canUsePrivateCommerce(client)).toBe(false);
  expect(host.textContent).not.toContain(report.text);
  expect(host.textContent).not.toContain(review.workTitle);
  expect(host.textContent).not.toContain('Отметить состоявшейся');
  expect(calls.reviews.mock.calls).toHaveLength(2);
  calls.refresh.mockImplementationOnce(async () => {
    client.setQueryData(authKeys.session, admin);
    return admin;
  });
  calls.reviews.mockResolvedValue({ orders: [], nextCursor: null });
  calls.reports.mockResolvedValue({ reports: [changed], nextCursor: null });
  click('Проверить доступ');
  await waitFor(() => expect(host.textContent).toContain(changed.text));
  expect(host.textContent).not.toContain(report.text);
  expect(host.textContent).not.toContain(review.workTitle);
  expect(host.textContent).not.toContain('Отметить состоявшейся');
  expect(calls.reviews.mock.lastCall?.[0].cursor).toBeUndefined();
});

it('reopens verified participant access after the admin role was revoked', async () => {
  await render(<AdminCommerceScreen />);
  await waitFor(() => expect(host.textContent).toContain(report.text));
  calls.reports.mockRejectedValueOnce(
    new ApiClientError('Forbidden', { kind: 'forbidden', status: 403 }),
  );
  await act(async () => {
    await client.invalidateQueries({
      queryKey: adminKeys.commerce('reports:OPEN'),
    });
  });
  await waitFor(() => expect(host.textContent).toContain('Проверить доступ'));
  const demoted = { ...admin, role: 'user' };
  calls.refresh.mockImplementation(async () => {
    client.setQueryData(authKeys.session, demoted);
    return demoted;
  });
  click('Проверить доступ');
  await waitFor(() =>
    expect(host.textContent).toContain('Требуется доступ администратора.'),
  );
  expect(canUsePrivateCommerce(client)).toBe(true);
  expect(host.textContent).not.toContain(report.text);
  expect(calls.reports).toHaveBeenCalledTimes(2);
});

it('does not expose previously selected order actions while the detail is being revalidated', async () => {
  client.setQueryData(adminKeys.commerce('order:' + orderId), {
    publicId: orderId,
    role: 'admin',
    status: 'ACTIVE',
    workTitle: 'Старые часы',
    amountMinor: 100,
    currency: 'BYN',
  });
  let release: (value: unknown) => void = () => {};
  calls.order.mockImplementation(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  await render(<AdminCommerceScreen />);
  await waitFor(() => expect(host.textContent).toContain(report.text));
  click('Открыть сделку');
  expect(host.textContent).not.toContain('Старые часы');
  expect(host.textContent).not.toContain('Отметить состоявшейся');
  act(() =>
    release({
      publicId: orderId,
      role: 'admin',
      status: 'COMPLETED',
      workTitle: 'Новые часы',
      amountMinor: 100,
      currency: 'BYN',
    }),
  );
  await waitFor(() => expect(host.textContent).toContain('Новые часы'));
  expect(host.textContent).not.toContain('Отметить состоявшейся');
});
