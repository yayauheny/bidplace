/** @vitest-environment jsdom */
import { act, createElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiClientError } from '@bidplace/api-client';
import {
  authKeys,
  currentAuthEpoch,
  replaceAuthenticatedSession,
} from '../../../../src/lib/query-cache';
import {
  canUsePrivateCommerce,
  retireCommerceOnDeniedRead,
} from '../../../../src/lib/private-commerce-access';
import { flush, setInput, waitFor } from '../../../support/dom';
import { AdminModerationScreen } from '../../../../src/features/admin/admin-moderation-screen';
import { AdminModerationDetail } from '../../../../src/features/admin/admin-moderation-detail';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const api = vi.hoisted(() => ({
  lookup: vi.fn(),
  updateUser: vi.fn(),
  detail: vi.fn(),
  history: vi.fn(),
  updateProduct: vi.fn(),
  refresh: vi.fn(),
  buttons: new Map<string, () => void>(),
}));
vi.mock('react-native', () => ({
  View: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  FlatList: ({
    ListHeaderComponent,
    ListEmptyComponent,
  }: {
    ListHeaderComponent: ReactNode;
    ListEmptyComponent: ReactNode;
  }) => createElement('div', null, ListHeaderComponent, ListEmptyComponent),
}));
vi.mock('expo-router', () => ({
  useRouter: () => ({ back: vi.fn(), setParams: vi.fn() }),
  useLocalSearchParams: () => ({ section: 'users' }),
  Link: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../../../../src/components/layout', () => ({
  AppShell: ({ children }: { children: ReactNode }) => children,
  FormPageShell: ({ children }: { children: ReactNode }) => children,
  FormPageColumns: ({
    children,
    sidebar,
  }: {
    children: ReactNode;
    sidebar: ReactNode;
  }) => createElement('div', null, sidebar, children),
}));
vi.mock('../../../../src/components/layout/use-dock-inset', () => ({
  useDockInset: () => ({ reserve: 0 }),
}));
vi.mock('../../../../src/components/figma/FigmaTabs', () => ({
  FigmaTabs: ({
    tabs,
    onChange,
  }: {
    tabs: { value: string; label: string }[];
    onChange: (value: string) => void;
  }) =>
    createElement(
      'div',
      null,
      tabs.map((tab) =>
        createElement(
          'button',
          { key: tab.value, onClick: () => onChange(tab.value) },
          tab.label,
        ),
      ),
    ),
}));
vi.mock('../../../../src/components/figma/BackButton', () => ({
  BackButton: () => null,
}));
vi.mock('../../../../src/components/shared/InfrastructurePageStatus', () => ({
  InfrastructurePageStatus: ({ status }: { status: string }) =>
    createElement('p', null, status),
}));
vi.mock('../../../../src/components/shared/PrivateStoryImage', () => ({
  PrivateStoryImage: () => null,
}));
vi.mock('../../../../src/features/auth/AccountLogoutButton', () => ({
  AccountLogoutButton: () => null,
}));
vi.mock('../../../../src/providers/auth-provider', () => ({
  useAuth: () => ({ refreshSession: api.refresh }),
}));
vi.mock('../../../../src/providers/theme-provider', () => ({
  useAppTheme: () => ({}),
}));
vi.mock('../../../../src/components/ui', () => {
  const Button = ({
    label,
    onPress,
    loading,
    disabled,
  }: {
    label: string;
    onPress: () => void;
    loading?: boolean;
    disabled?: boolean;
  }) => {
    api.buttons.set(label, onPress);
    return createElement(
      'button',
      { onClick: onPress, disabled: disabled || loading },
      label,
    );
  };
  return {
    AppText: ({ children }: { children: ReactNode }) =>
      createElement('span', null, children),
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
        ? createElement(
            'section',
            { role: 'dialog', 'aria-label': title },
            description,
            children,
          )
        : null,
    PageHeader: ({ title }: { title: string }) =>
      createElement('h1', null, title),
    FormSection: ({
      title,
      children,
    }: {
      title: string;
      children: ReactNode;
    }) => createElement('section', null, title, children),
    PrimaryButton: Button,
    SecondaryButton: Button,
    MotionPressable: ({ children }: { children: ReactNode }) => children,
    TextField: ({
      label,
      value,
      onChangeText,
      editable = true,
    }: {
      label: string;
      value: string;
      onChangeText: (value: string) => void;
      editable?: boolean;
    }) =>
      createElement('input', {
        'aria-label': label,
        value,
        disabled: !editable,
        onChange: (event: { target: { value: string } }) =>
          onChangeText(event.target.value),
      }),
  };
});
vi.mock('../../../../src/providers/api-provider', () => ({
  useApiClient: () => ({
    admin: {
      lookupUsers: api.lookup,
      updateUserStatus: api.updateUser,
      getProductDetail: api.detail,
      getProductHistory: api.history,
      updateProductStatus: api.updateProduct,
    },
  }),
}));

const adminA = {
  id: 'admin-a',
  role: 'admin',
  status: 'active',
  emailVerifiedAt: '2026-12-29T00:00:00Z',
};
const adminB = { id: 'admin-b', role: 'admin', status: 'active' };
const target = (name: string) => ({
  id: `user-${name}`,
  email: `${name}@example.invalid`,
  displayName: name,
  role: 'user',
  status: 'active',
  tradeBlockedAt: null,
  tradeBlockReason: null,
});
const detail = (title: string, contentVersion: number) => ({
  entity: {
    id: 'work-1',
    publicId: 'work0000001',
    sellerProfileId: 'author-id',
    title,
    status: 'PENDING_REVIEW',
    contentVersion,
    categoryId: 'category-id',
    story: null,
    technique: null,
    materials: null,
    dimensions: null,
    year: null,
    condition: null,
    uniqueness: null,
    provenance: null,
    deliveryInfo: null,
    images: [],
    storyImages: [],
    storyBlocks: [],
    publicationReady: false,
    lastModerationReason: null,
    publishedAt: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  hasBlockingSale: false,
  author: { id: 'author-id', fullName: 'Ada Glass', slug: 'ada-glass' },
  category: { id: 'category-id', name: 'Керамика' },
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}
const cleanups: Array<() => void> = [];
function mount(node: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  client.setQueryData(authKeys.session, adminA);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(createElement(QueryClientProvider, { client }, node)));
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
    client.clear();
  });
  return { client, container };
}
function click(scope: ParentNode, label: string) {
  const button = [...scope.querySelectorAll('button')].find(
    (item) => item.textContent === label,
  );
  expect(button, label).toBeTruthy();
  act(() => button!.click());
}
function dialog(container: HTMLElement) {
  return container.querySelector<HTMLElement>('[role="dialog"]')!;
}
beforeEach(() => {
  vi.resetAllMocks();
  api.buttons.clear();
});
afterEach(() => cleanups.splice(0).forEach((fn) => fn()));

it('drops fetched user PII and a stale confirm when the same-role administrator is replaced', async () => {
  const view = mount(createElement(AdminModerationScreen));
  api.lookup.mockResolvedValueOnce({ users: [target('Old private name')] });
  setInput(view.container, 'Email пользователя', 'old@example.invalid');
  click(view.container, 'Найти');
  await waitFor(() =>
    expect(view.container.textContent).toContain('Old private name'),
  );
  setInput(view.container, 'Причина действия', 'Old private reason');
  click(view.container, 'Заблокировать');
  expect(dialog(view.container).textContent).toContain('Old private reason');
  const confirm = api.buttons.get('Подтвердить')!;
  await act(async () => await replaceAuthenticatedSession(view.client, adminB));
  expect(dialog(view.container)).toBeNull();
  expect(view.container.textContent).not.toContain('Old private name');
  expect(
    view.container.querySelector<HTMLInputElement>(
      '[aria-label="Email пользователя"]',
    )?.value,
  ).toBe('');
  act(() => confirm());
  await flush();
  expect(api.updateUser).not.toHaveBeenCalled();
});
it('does not display a delayed user lookup to a replacement administrator', async () => {
  const view = mount(createElement(AdminModerationScreen));
  const old = deferred<{ users: ReturnType<typeof target>[] }>();
  api.lookup.mockReturnValueOnce(old.promise);
  setInput(view.container, 'Email пользователя', 'old@example.invalid');
  click(view.container, 'Найти');
  await waitFor(() => expect(api.lookup).toHaveBeenCalledTimes(1));
  await act(async () => await replaceAuthenticatedSession(view.client, adminB));
  api.lookup.mockResolvedValueOnce({ users: [target('New user')] });
  setInput(view.container, 'Email пользователя', 'new@example.invalid');
  click(view.container, 'Найти');
  await waitFor(() => expect(view.container.textContent).toContain('New user'));
  await act(async () => old.resolve({ users: [target('Old private name')] }));
  await flush();
  expect(view.container.textContent).not.toContain('Old private name');
  expect(dialog(view.container)).toBeNull();
});
it('binds a moderation decision to the version and session that opened it', async () => {
  api.detail
    .mockResolvedValueOnce(detail('Old candidate', 1))
    .mockResolvedValue(detail('Reviewed candidate', 2));
  const view = mount(
    createElement(AdminModerationDetail, { id: 'work-1', kind: 'products' }),
  );
  await waitFor(() =>
    expect(view.container.textContent).toContain('Old candidate'),
  );
  click(view.container, 'Одобрить');
  const confirm = api.buttons.get('Одобрить')!;
  expect(dialog(view.container)).toBeTruthy();
  await act(async () => await replaceAuthenticatedSession(view.client, adminB));
  await waitFor(() =>
    expect(view.container.textContent).toContain('Reviewed candidate'),
  );
  expect(dialog(view.container)).toBeNull();
  expect(view.container.textContent).not.toContain('Old candidate');
  act(() => confirm());
  await flush();
  expect(api.updateProduct).not.toHaveBeenCalled();
  api.updateProduct.mockResolvedValue(detail('Reviewed candidate', 3));
  click(view.container, 'Одобрить');
  click(dialog(view.container), 'Одобрить');
  await waitFor(() => expect(api.updateProduct).toHaveBeenCalledTimes(1));
  expect(api.updateProduct).toHaveBeenCalledWith('work-1', {
    status: 'APPROVED',
    expectedVersion: 2,
    reason: undefined,
  });
});
it('after a commerce 403 reopens role-only moderation for a freshly confirmed admin without verified email', async () => {
  api.detail
    .mockResolvedValueOnce(detail('Old candidate', 1))
    .mockResolvedValue(detail('Fresh candidate', 2));
  const view = mount(
    createElement(AdminModerationDetail, { id: 'work-1', kind: 'products' }),
  );
  await waitFor(() =>
    expect(view.container.textContent).toContain('Old candidate'),
  );
  click(view.container, 'Одобрить');
  const staleConfirm = api.buttons.get('Одобрить')!;
  act(() => {
    retireCommerceOnDeniedRead(
      view.client,
      currentAuthEpoch(view.client),
      new ApiClientError('Forbidden', { status: 403, kind: 'forbidden' }),
    );
  });
  expect(view.container.textContent).not.toContain('Old candidate');
  expect(dialog(view.container)).toBeNull();
  act(() => staleConfirm());
  await flush();
  expect(api.updateProduct).not.toHaveBeenCalled();
  expect(api.detail).toHaveBeenCalledTimes(1);

  const unverifiedAdmin = { ...adminA, emailVerifiedAt: null };
  api.refresh.mockImplementation(async () => {
    view.client.setQueryData(authKeys.session, unverifiedAdmin);
    return unverifiedAdmin;
  });
  click(view.container, 'Проверить доступ');
  await waitFor(() =>
    expect(view.container.textContent).toContain('Fresh candidate'),
  );
  expect(view.container.textContent).not.toContain('Old candidate');
  expect(canUsePrivateCommerce(view.client)).toBe(false);
  api.updateProduct.mockResolvedValue(detail('Fresh candidate', 3));
  click(view.container, 'Одобрить');
  click(dialog(view.container), 'Одобрить');
  await waitFor(() => expect(api.updateProduct).toHaveBeenCalledTimes(1));
  expect(api.updateProduct).toHaveBeenCalledWith('work-1', {
    status: 'APPROVED',
    expectedVersion: 2,
    reason: undefined,
  });
});

it('does not restore an old detail query that resolves after replacement', async () => {
  const old = deferred<ReturnType<typeof detail>>();
  api.detail
    .mockReturnValueOnce(old.promise)
    .mockResolvedValue(detail('New candidate', 2));
  const view = mount(
    createElement(AdminModerationDetail, { id: 'work-1', kind: 'products' }),
  );
  await waitFor(() => expect(api.detail).toHaveBeenCalledTimes(1));
  await act(async () => await replaceAuthenticatedSession(view.client, adminB));
  await waitFor(() =>
    expect(view.container.textContent).toContain('New candidate'),
  );
  await act(async () => old.resolve(detail('Old candidate', 1)));
  await flush();
  expect(view.container.textContent).not.toContain('Old candidate');
  expect(view.container.textContent).toContain('New candidate');
});

it('rechecks the captured session before a queued destructive request dispatches', async () => {
  api.detail.mockResolvedValue(detail('Candidate', 1));
  const view = mount(
    createElement(AdminModerationDetail, { id: 'work-1', kind: 'products' }),
  );
  await waitFor(() =>
    expect(view.container.textContent).toContain('Candidate'),
  );
  click(view.container, 'Одобрить');
  const confirm = api.buttons.get('Одобрить')!;
  let replacement!: Promise<void>;
  act(() => {
    confirm();
    replacement = replaceAuthenticatedSession(view.client, adminB);
  });
  await act(async () => await replacement);
  await flush();
  expect(api.updateProduct).not.toHaveBeenCalled();
  expect(dialog(view.container)).toBeNull();
});

it('shows the actual category, author and actor of a moderation decision on a work deep link', async () => {
  api.detail.mockResolvedValue(detail('Candidate', 1));
  api.history.mockResolvedValue({
    events: [
      {
        id: 'event-one',
        createdAt: '2026-01-01T00:00:00Z',
        actorUserId: 'moderator-id',
        actor: { slug: 'reviewer-one' },
        oldStatus: 'DRAFT',
        newStatus: 'PENDING_REVIEW',
        reason: 'Ready',
        action: 'submit',
      },
      {
        id: 'event-two',
        createdAt: '2026-01-02T00:00:00Z',
        actorUserId: null,
        actor: null,
        oldStatus: 'PENDING_REVIEW',
        newStatus: 'DRAFT',
        reason: 'System event',
        action: 'return',
      },
    ],
    nextCursor: null,
  });
  const view = mount(
    createElement(AdminModerationDetail, { id: 'work-1', kind: 'products' }),
  );
  await waitFor(() =>
    expect(view.container.textContent).toContain('Candidate'),
  );
  expect(view.container.textContent).toContain('Керамика');
  expect(view.container.textContent).toContain('Ada Glass');
  expect(view.container.textContent).toContain('@ada-glass');
  expect(view.container.textContent).not.toContain('category-id');
  expect(view.container.textContent).not.toContain('author-id');
  click(view.container, 'История');
  await waitFor(() =>
    expect(view.container.textContent).toContain('@reviewer-one'),
  );
  expect(view.container.textContent).toContain('Система');
  expect(view.container.textContent).toContain('Ready');
});
