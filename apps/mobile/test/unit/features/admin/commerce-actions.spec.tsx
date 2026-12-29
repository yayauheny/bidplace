/** @vitest-environment jsdom */
import React, { act, createElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ApiClientError } from '@bidplace/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  commerceKeys,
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
const admin = { id: 'admin-test', role: 'admin', status: 'active' };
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
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await replaceAuthenticatedSession(client, admin);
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
  click('Снять лот');
  setInput(host, 'Основание решения', 'Решение');
  click('Подтвердить');
  await waitFor(() =>
    expect(calls.remove).toHaveBeenCalledWith(listingId, { reason: 'Решение' }),
  );
});

it('includes the previous failure when correcting a failed order and hides a report after an authoritative denial', async () => {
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
  calls.reports.mockRejectedValue(
    new ApiClientError('Forbidden', { kind: 'forbidden', status: 403 }),
  );
  await act(async () => {
    await client.invalidateQueries({
      queryKey: ['admin', 'commerce', 'reports:OPEN'],
    });
  });
  await waitFor(() => expect(host.textContent).not.toContain(report.text));
  expect(host.textContent).toContain('Жалобы недоступны');
});

it('opens a flagged order without a report or knowing its ID', async () => {
  calls.reports.mockResolvedValue({ reports: [], nextCursor: null });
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
it.each([401, 403])(
  'does not resurrect previously denied rows on a later outage (%i)',
  async (status) => {
    calls.reports
      .mockReset()
      .mockResolvedValueOnce({ reports: [report], nextCursor: 'old' })
      .mockRejectedValueOnce(
        new ApiClientError('Denied', {
          kind: status === 401 ? 'unauthorized' : 'forbidden',
          status,
        }),
      )
      .mockRejectedValueOnce(
        new ApiClientError('Unavailable', { kind: 'server', status: 503 }),
      )
      .mockResolvedValueOnce({ reports: [], nextCursor: null });
    await render(<AdminCommerceScreen />);
    await waitFor(() => expect(host.textContent).toContain(report.text));
    click('Ещё жалобы');
    await waitFor(() =>
      expect(host.textContent).toContain('Жалобы недоступны'),
    );
    expect(host.textContent).not.toContain(report.text);
    click('Повторить загрузку');
    await waitFor(() => expect(calls.reports).toHaveBeenCalledTimes(3));
    expect(host.textContent).not.toContain(report.text);
    expect(calls.reports.mock.calls[2]![0].cursor).toBeUndefined();
    click('Повторить загрузку');
    await waitFor(() =>
      expect(host.textContent).toContain('Нет открытых жалоб'),
    );
  },
);
