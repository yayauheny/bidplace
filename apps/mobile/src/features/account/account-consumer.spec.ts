/**
 * @vitest-environment jsdom
 *
 * AC-07: account consumer-регрессии — identity/ошибки/действия кабинета
 * против реального AccountScreen. Session-switch/guard-семантика кэша
 * покрыта author-cabinet-work-cache и не дублируется здесь.
 */
import { act, createElement, type ComponentType, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiClientError } from '@bidplace/api-client';
import { lightColorMap } from '@bidplace/design-tokens';

import {
  ownerWorkKeys,
  replaceAuthenticatedSession,
  sellerKeys,
} from '../../lib/query-cache';
import { flush } from '../../testing/dom';
import { publicAuthorKeys, useAuthorWorks } from '../sellers/use-author-works';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const productId = '11111111-1111-4111-8111-111111111111';
const notFound = () =>
  new ApiClientError('Seller profile not found', {
    kind: 'not_found',
    status: 404,
  });

const harness = vi.hoisted(() => ({
  getMyProfile: vi.fn(),
  listCabinetWorks: vi.fn(),
  getAuthor: vi.fn(),
  getImage: vi.fn(),
  hideWork: vi.fn(),
  unhideWork: vi.fn(),
  auth: {
    isAuthenticated: true,
    isAdmin: false,
    logout: vi.fn(),
    user: {
      id: 'user-a',
      email: 'account@example.com',
      emailVerifiedAt: '2026-09-27T00:00:00.000Z',
      role: 'user',
      displayName: 'Account User',
      slug: 'account-user',
    },
  },
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
  View: ({
    children,
    style,
  }: {
    children?: ReactNode;
    style?:
      | ({ backgroundColor?: string } & Record<string, unknown>)
      | Array<Record<string, unknown> | null | false>;
  }) =>
    createElement(
      'div',
      {
        style: Array.isArray(style)
          ? Object.assign({}, ...style.filter(Boolean))
          : style,
        'data-bg': Array.isArray(style) ? undefined : style?.backgroundColor,
      },
      children,
    ),
  ActivityIndicator: () => null,
  Pressable: ({
    children,
    onPress,
    accessibilityLabel,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    accessibilityLabel?: string;
  }) =>
    createElement(
      'button',
      { type: 'button', onClick: onPress, 'aria-label': accessibilityLabel },
      children,
    ),
  StyleSheet: {
    create: (styles: unknown) => styles,
    flatten: (style: unknown) => style,
    compose: (a: unknown) => a,
    absoluteFill: {},
  },
}));

vi.mock('expo-router', () => ({
  useRouter: () => ({
    replace: vi.fn(),
    setParams: vi.fn(),
    push: vi.fn(),
    back: vi.fn(),
  }),
  Link: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
}));

vi.mock('expo-image', () => ({
  Image: () => null,
}));

vi.mock('react-native-svg', () => {
  const shape = ({ children }: { children?: ReactNode }) =>
    createElement('svg', null, children);
  return {
    default: shape,
    Svg: shape,
    SvgXml: shape,
    Circle: shape,
    Ellipse: shape,
    G: shape,
    Line: shape,
    Path: shape,
    Rect: shape,
  };
});

vi.mock('@hugeicons/react-native', () => ({
  HugeiconsIcon: () => null,
}));

vi.mock('../../providers/auth-provider', () => ({
  useAuth: () => harness.auth,
}));

vi.mock('../../providers/theme-provider', () => ({
  useAppTheme: () => lightColorMap,
}));

vi.mock('../../providers/api-provider', () => ({
  useApiClient: () => ({
    sellers: { getMyProfile: harness.getMyProfile },
    images: { getImage: harness.getImage },
    portfolio: {
      listCabinetWorks: harness.listCabinetWorks,
      getAuthor: harness.getAuthor,
      hideWork: harness.hideWork,
      unhideWork: harness.unhideWork,
    },
  }),
}));

vi.mock('../../components/layout/PageScrollView', () => ({
  PageScrollView: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
}));

vi.mock('../../components/layout', () => ({
  AppShell: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  FormPageShell: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
}));

vi.mock('../../components/shared/InfrastructurePageStatus', () => ({
  InfrastructurePageStatus: ({ status }: { status: string }) =>
    createElement(
      'div',
      null,
      status === 'loading' ? 'Загрузка…' : 'Ошибка загрузки',
    ),
}));

vi.mock('../../components/ui', () => {
  function PressButton({
    label,
    onPress,
    disabled,
    loading,
  }: {
    label: string;
    onPress?: () => void;
    disabled?: boolean;
    loading?: boolean;
  }) {
    return createElement(
      'button',
      {
        type: 'button',
        disabled: Boolean(disabled || loading),
        onClick: () => {
          if (!disabled && !loading) onPress?.();
        },
      },
      label,
    );
  }
  return {
    AppDialog: ({
      open,
      title,
      description,
      children,
    }: {
      open: boolean;
      title: string;
      description?: string;
      children?: ReactNode;
    }) =>
      open
        ? createElement('div', { role: 'dialog' }, title, description, children)
        : null,
    AppText: ({ children }: { children?: ReactNode }) =>
      createElement('span', null, children),
    PageState: ({ title, message }: { title: string; message: string }) =>
      createElement('div', null, title, message),
    ImagePlaceholder: ({ label }: { label: string }) =>
      createElement('div', null, label),
    PageHeader: ({ title }: { title: string }) =>
      createElement('h1', null, title),
    PrimaryButton: PressButton,
    SecondaryButton: PressButton,
  };
});

vi.mock('../../components/ui/AppText', () => ({
  AppText: ({ children }: { children?: ReactNode }) =>
    createElement('span', null, children),
}));

vi.mock('../../components/ui/ResilientRemoteImage', () => ({
  ResilientRemoteImage: ({
    accessibilityLabel,
  }: {
    accessibilityLabel?: string;
  }) => createElement('div', { 'data-remote-image': accessibilityLabel ?? '' }),
}));

vi.mock('../../components/figma/BackButton', () => ({
  BackButton: ({
    onPress,
    label = 'Назад',
  }: {
    onPress: () => void;
    label?: string;
  }) => createElement('button', { type: 'button', onClick: onPress }, label),
}));

vi.mock('../../components/figma/FigmaButton', () => ({
  FigmaButton: ({ label, href }: { label: string; href?: string }) =>
    createElement(
      href ? 'a' : 'button',
      href ? { href } : { type: 'button' },
      label,
    ),
}));

vi.mock('../../components/figma/FigmaIconButton', () => ({
  FigmaIconButton: ({
    label,
    onPress,
  }: {
    label: string;
    onPress?: () => void;
  }) =>
    createElement(
      'button',
      { type: 'button', 'aria-label': label, onClick: onPress },
      label,
    ),
}));

vi.mock('../../components/figma/WorkCoverCard', () => ({
  WorkCoverCard: ({
    title,
    authorLabel,
  }: {
    title: string;
    authorLabel?: string;
  }) => createElement('div', { 'data-cover': title }, title, authorLabel),
  WorkCoverCaption: ({ author, title }: { author: string; title: string }) =>
    createElement('div', null, `${author} — ${title}`),
}));

vi.mock('../auth/AccountLogoutButton', () => ({
  AccountLogoutButton: () =>
    createElement('button', { type: 'button' }, 'Выйти'),
}));

vi.mock('../commerce/CreateLotSheet', () => ({
  CreateLotSheet: () => null,
  CancelLotDialog: () => null,
}));

vi.mock('../sellers/AuthorShare', () => ({
  AuthorShare: ({ sharePath }: { sharePath: string }) =>
    createElement(
      'button',
      {
        type: 'button',
        'aria-label': 'Поделиться профилем',
        'data-share-path': sharePath,
      },
      'Поделиться профилем',
    ),
}));

import { AccountScreen } from './account-screen';
import { AuthorCabinetScreen } from '../sellers/author-cabinet-screen';

const sellerProfile = (status: string, fullName = 'Stale Owner Name B') => ({
  sellerProfile: {
    id: '44444444-4444-4444-8444-444444444444',
    userId: '11111111-1111-4111-8111-111111111112',
    slug: 'owner-a',
    fullName,
    status,
    contentVersion: 4,
    publicationReady: status === 'APPROVED',
    country: 'BY',
    city: null,
    discipline: 'Ceramics',
    biography: 'Maker',
    telegramUrl: null,
    instagramUrl: null,
    websiteUrl: null,
    publicEmail: null,
    showContactsToBuyer: true,
    avatar: null,
    profilePhotoUrl: null,
    lastModerationReason: null,
    createdAt: '2026-09-27T00:00:00.000Z',
    updatedAt: '2026-09-27T00:00:00.000Z',
  },
});

const publicAuthor = (overrides: Record<string, unknown> = {}) => ({
  id: '44444444-4444-4444-8444-444444444444',
  slug: 'owner-a',
  fullName: 'Public Name A',
  country: 'BY',
  city: null,
  discipline: 'Ceramics',
  biography: 'Current public biography',
  profilePhotoUrl:
    '/api/images/66666666-6666-4666-8666-666666666666?variant=PREVIEW&generation=1',
  telegramUrl: null,
  instagramUrl: null,
  websiteUrl: null,
  publicEmail: null,
  sharePath: '/authors/owner-a',
  ...overrides,
});

const authorPage = (author: ReturnType<typeof publicAuthor>) => ({
  author,
  works: [],
  pagination: { page: 1, limit: 20, hasMore: false },
});

const cabinetWork = (
  status: string,
  overrides: Record<string, unknown> = {},
) => ({
  id: productId,
  publicId: 'work00000a1',
  title: 'Work title',
  status,
  contentVersion: 7,
  publicationReady: status === 'APPROVED',
  updatedAt: '2026-09-27T00:00:00.000Z',
  moderationMessage: null,
  coverImage: {
    id: '55555555-5555-4555-8555-555555555555',
    kind: 'WORK_PHOTO',
    state: 'READY',
    position: 0,
    previewUrl: '/api/images/55555555-5555-4555-8555-555555555555',
    fullUrl: null,
    width: 640,
    height: 480,
  },
  ...overrides,
});

const visibilityResponse = (
  status: 'ARCHIVED' | 'DRAFT',
  id = productId,
  expectedVersion = 7,
) => ({
  product: {
    id,
    publicId: id === productId ? 'work00000a1' : 'work00000b2',
    sellerProfileId: '44444444-4444-4444-8444-444444444444',
    categoryId: null,
    title: 'Work title',
    story: null,
    technique: null,
    materials: null,
    dimensions: null,
    year: null,
    condition: null,
    uniqueness: null,
    provenance: null,
    deliveryInfo: null,
    publishedAt: null,
    status,
    contentVersion: expectedVersion + 1,
    publicationReady: false,
    images: [],
    storyImages: [],
    storyBlocks: [],
    lastModerationReason: null,
    createdAt: '2026-09-27T00:00:00.000Z',
    updatedAt: '2026-09-27T00:00:00.000Z',
  },
});

function PublicAuthorProbe() {
  const query = useAuthorWorks('owner-a', 'newest');
  const author = query.data?.pages[0]?.author;
  return createElement('div', { 'data-probe-author': author?.fullName ?? '' });
}

// Owner-query probe: читает тот же кэш продавца, что capability экрана.
function CapabilityProbe() {
  const query = useQuery({
    queryKey: sellerKeys.profile,
    queryFn: () => harness.getMyProfile(),
  });
  return createElement('div', {
    'data-probe-capability': query.data?.sellerProfile?.status ?? '',
  });
}

function mount(extra: ReactNode = null, Screen: ComponentType = AccountScreen) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  queryClient.setQueryData(['user', 'me'], { id: 'user-a' });
  const container = document.createElement('div');
  document.body.append(container);
  const root: Root = createRoot(container);
  act(() => {
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(Screen),
        extra,
      ),
    );
  });
  return {
    container,
    queryClient,
    unmount() {
      act(() => root.unmount());
      container.remove();
    },
  };
}

async function until(
  container: HTMLElement,
  predicate: () => boolean,
  label: string,
) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (predicate()) return;
    await flush();
  }
  throw new Error(
    `Timed out waiting for ${label}. Body: ${container.textContent}`,
  );
}

function buttons(container: HTMLElement) {
  return [...container.querySelectorAll('button')];
}

function clickButton(
  container: HTMLElement,
  match: string,
  scope?: HTMLElement,
) {
  const target = scope ?? container;
  const button = buttons(target as HTMLElement).find(
    (item) =>
      item.textContent === match || item.getAttribute('aria-label') === match,
  );
  expect(button, `button "${match}"`).toBeTruthy();
  act(() => button?.click());
}

beforeEach(() => {
  harness.getMyProfile.mockReset();
  harness.listCabinetWorks.mockReset();
  harness.getAuthor.mockReset();
  harness.hideWork.mockReset();
  harness.unhideWork.mockReset();
  harness.getImage.mockReset();
  harness.getImage.mockResolvedValue(
    new Blob(['photo'], { type: 'image/png' }),
  );
  Object.assign(URL, {
    createObjectURL: vi.fn(() => 'blob:private-photo'),
    revokeObjectURL: vi.fn(),
  });
  harness.auth.user = {
    id: 'user-a',
    email: 'account@example.com',
    emailVerifiedAt: '2026-09-27T00:00:00.000Z',
    role: 'user',
    displayName: 'Account User',
    slug: 'account-user',
  };
  harness.listCabinetWorks.mockResolvedValue({
    works: [cabinetWork('APPROVED')],
    pagination: { page: 1, limit: 20, hasMore: false },
  });
  harness.getAuthor.mockResolvedValue(authorPage(publicAuthor()));
  harness.hideWork.mockImplementation((id: string, version: number) =>
    Promise.resolve(visibilityResponse('ARCHIVED', id, version)),
  );
  harness.unhideWork.mockImplementation((id: string, version: number) =>
    Promise.resolve(visibilityResponse('DRAFT', id, version)),
  );
});

afterEach(() => {
  document.body.replaceChildren();
});

describe('account screen consumers', () => {
  it('plain account: identity from the account, author CTA, no works section', async () => {
    harness.getMyProfile.mockRejectedValue(notFound());
    const view = mount();
    await until(
      view.container,
      () => view.container.textContent?.includes('Стать автором') === true,
      'account identity',
    );
    expect(view.container.textContent).toContain('Account User');
    expect(view.container.textContent).toContain('@account-user');
    expect(view.container.textContent).not.toContain('Работы');
    expect(harness.getAuthor).not.toHaveBeenCalled();
    // An ordinary user cannot share an unpublished author URL; the action explains the prerequisite.
    const share = buttons(view.container).find(
      (item) => item.getAttribute('aria-label') === 'Поделиться профилем',
    );
    expect(share).toBeTruthy();
    expect(share?.getAttribute('data-share-path')).toBeNull();
    act(() => share?.click());
    expect(
      view.container.querySelector('[role="dialog"]')?.textContent,
    ).toContain('Ссылка станет доступна');
    expect(
      buttons(view.container).some(
        (item) => item.getAttribute('aria-label') === 'Настройки',
      ),
    ).toBe(true);
    view.unmount();
  });

  it('approved: current public identity wins over a stale owner cache', async () => {
    harness.getMyProfile.mockResolvedValue(sellerProfile('APPROVED'));
    const view = mount();
    await until(
      view.container,
      () => view.container.textContent?.includes('Public Name A') === true,
      'published identity',
    );
    expect(view.container.textContent).toContain('@owner-a');
    expect(view.container.textContent).not.toContain('Stale Owner Name B');
    expect(view.container.textContent).toContain('Создать работу');
    // Photo and current identity come from the public author read, not a stale owner cache.
    expect(
      view.container
        .querySelector('[data-remote-image]')
        ?.getAttribute('data-remote-image'),
    ).toBe('Фото профиля: Public Name A');
    expect(harness.getAuthor).toHaveBeenCalledWith(
      'owner-a',
      expect.objectContaining({ sort: 'newest' }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    view.unmount();
  });

  it('shows approval pending publication without a false 404 or a public share link', async () => {
    const pending = sellerProfile('APPROVED', 'Pending Owner');
    pending.sellerProfile.publicationReady = false;
    harness.getMyProfile.mockResolvedValue(pending);
    const view = mount();
    await until(
      view.container,
      () =>
        view.container.textContent?.includes(
          'Профиль готовится к публикации',
        ) === true,
      'publication preparation',
    );
    expect(view.container.textContent).toContain('Pending Owner');
    expect(view.container.textContent).toContain('Work title');
    expect(harness.getAuthor).not.toHaveBeenCalled();
    expect(view.container.textContent).not.toContain(
      'Не удалось загрузить профиль',
    );
    expect(
      buttons(view.container)
        .find(
          (button) =>
            button.getAttribute('aria-label') === 'Поделиться профилем',
        )
        ?.getAttribute('data-share-path'),
    ).toBeNull();
    act(() => {
      view.queryClient.setQueryData(
        sellerKeys.profile,
        sellerProfile('APPROVED', 'Pending Owner'),
      );
    });
    await until(
      view.container,
      () => view.container.textContent?.includes('Public Name A') === true,
      'ready public identity',
    );
    expect(harness.getAuthor).toHaveBeenCalledTimes(1);
    expect(
      buttons(view.container)
        .find(
          (button) =>
            button.getAttribute('aria-label') === 'Поделиться профилем',
        )
        ?.getAttribute('data-share-path'),
    ).toBe('/authors/owner-a');
    view.unmount();
  });

  it('shares one public-author request with the author screen observer', async () => {
    harness.getMyProfile.mockResolvedValue(sellerProfile('APPROVED'));
    const view = mount(createElement(PublicAuthorProbe));
    await until(
      view.container,
      () =>
        view.container
          .querySelector('[data-probe-author]')
          ?.getAttribute('data-probe-author') === 'Public Name A',
      'shared author query',
    );
    expect(harness.getAuthor.mock.calls.length).toBe(1);
    expect(
      view.queryClient.getQueryData(
        publicAuthorKeys.detail('owner-a', 'newest'),
      ),
    ).toBeTruthy();
    view.unmount();
  });

  it('identity error: local retry, cabinet keeps working', async () => {
    harness.getMyProfile.mockResolvedValue(sellerProfile('APPROVED'));
    harness.getAuthor.mockRejectedValue(notFound());
    const view = mount();
    await until(
      view.container,
      () =>
        view.container.textContent?.includes('Не удалось загрузить профиль') ===
        true,
      'identity error',
    );
    // Кабинет ниже identity живёт.
    expect(view.container.textContent).toContain('Work title');
    const calls = harness.getAuthor.mock.calls.length;
    clickButton(view.container, 'Повторить');
    await until(
      view.container,
      () => harness.getAuthor.mock.calls.length > calls,
      'identity refetch',
    );
    view.unmount();
  });

  it('suspended: cached public identity is not shown, works are read-only', async () => {
    harness.getMyProfile.mockResolvedValue(sellerProfile('SUSPENDED'));
    const view = mount();
    await until(
      view.container,
      () => view.container.textContent?.includes('Профиль ограничен') === true,
      'suspended state',
    );
    expect(harness.getAuthor).not.toHaveBeenCalled();
    expect(view.container.textContent).not.toContain('Public Name A');
    expect(view.container.textContent).toContain('Account User');
    expect(view.container.textContent).toContain('Work title');
    expect(
      buttons(view.container).some((item) => item.textContent === 'Скрыть'),
    ).toBe(false);
    expect(
      buttons(view.container).some(
        (item) => item.textContent === 'Вернуть в черновик',
      ),
    ).toBe(false);
    view.unmount();
  });

  it.each([
    [
      'PRODUCT_IN_SALE',
      'Работа сейчас в продаже. Снимите лот, чтобы изменить или скрыть её',
    ],
    [
      'PRODUCT_STATE_CONFLICT',
      'Работа изменилась. Обновите страницу и попробуйте снова',
    ],
    ['conflict', 'Данные изменились. Смотрите актуальное состояние.'],
  ] as const)(
    'shows the hide failure for %s inside the existing dialog',
    async (code, message) => {
      harness.getMyProfile.mockResolvedValue(sellerProfile('APPROVED'));
      harness.hideWork.mockRejectedValue(
        new ApiClientError('Internal detail', {
          kind: 'conflict',
          status: 409,
          code,
        }),
      );
      const view = mount();
      await until(
        view.container,
        () => view.container.textContent?.includes('Work title') === true,
        'cabinet works',
      );
      clickButton(view.container, 'Скрыть');
      await until(
        view.container,
        () => view.container.querySelector('[role="dialog"]') !== null,
        'hide dialog',
      );
      const dialog = view.container.querySelector(
        '[role="dialog"]',
      ) as HTMLElement;
      clickButton(view.container, 'Скрыть', dialog);
      await until(
        view.container,
        () => dialog.textContent?.includes(message) === true,
        'work hide error',
      );
      expect(dialog.textContent).not.toContain('Internal detail');
      expect(view.container.textContent).toContain('Work title');
      view.unmount();
    },
  );

  it.each([
    [
      'PRODUCT_IN_SALE',
      'Работа сейчас в продаже. Снимите лот, чтобы изменить или скрыть её',
    ],
    [
      'PRODUCT_STATE_CONFLICT',
      'Работа изменилась. Обновите страницу и попробуйте снова',
    ],
    ['conflict', 'Данные изменились. Смотрите актуальное состояние.'],
  ] as const)(
    'keeps the cabinet hide reason for %s reachable inside the dialog',
    async (code, message) => {
      harness.getMyProfile.mockResolvedValue(sellerProfile('APPROVED'));
      harness.hideWork.mockRejectedValue(
        new ApiClientError('Internal detail', {
          kind: 'conflict',
          status: 409,
          code,
        }),
      );
      harness.listCabinetWorks.mockResolvedValue({
        works: [cabinetWork('APPROVED', { coverImage: null })],
        pagination: { page: 1, limit: 20, hasMore: false },
      });
      const view = mount(null, AuthorCabinetScreen);
      await until(
        view.container,
        () => view.container.textContent?.includes('Work title') === true,
        'cabinet works',
      );
      clickButton(view.container, 'Скрыть');
      await until(
        view.container,
        () => view.container.querySelector('[role="dialog"]') !== null,
        'cabinet hide dialog',
      );
      const dialog = view.container.querySelector(
        '[role="dialog"]',
      ) as HTMLElement;
      clickButton(dialog, 'Скрыть');
      await until(
        view.container,
        () => dialog.textContent?.includes(message) === true,
        'cabinet hide reason inside dialog',
      );
      expect(view.container.querySelector('[role="dialog"]')).toBe(dialog);
      expect(harness.hideWork).toHaveBeenLastCalledWith(productId, 7);
      clickButton(dialog, 'Скрыть');
      await until(
        view.container,
        () => harness.hideWork.mock.calls.length === 2,
        'cabinet hide retry',
      );
      await until(
        view.container,
        () => dialog.textContent?.includes(message) === true,
        'cabinet retry reason',
      );
      clickButton(dialog, 'Отмена');
      await until(
        view.container,
        () => view.container.querySelector('[role="dialog"]') === null,
        'cabinet hide cancel',
      );
      expect(view.container.textContent).not.toContain(message);
      view.unmount();
    },
  );

  it('failed hide keeps the dialog open with an in-dialog retry', async () => {
    harness.getMyProfile.mockResolvedValue(sellerProfile('APPROVED'));
    harness.hideWork.mockRejectedValue(new Error('network'));
    const view = mount();
    await until(
      view.container,
      () => view.container.textContent?.includes('Work title') === true,
      'cabinet works',
    );
    clickButton(view.container, 'Скрыть');
    await until(
      view.container,
      () => view.container.textContent?.includes('Скрыть работу?') === true,
      'hide dialog',
    );
    clickButton(
      view.container,
      'Скрыть',
      view.container.querySelector('[role="dialog"]') as HTMLElement,
    );
    await until(
      view.container,
      () =>
        view.container.textContent?.includes('Не удалось скрыть работу') ===
        true,
      'hide error',
    );
    expect(harness.hideWork).toHaveBeenCalledTimes(1);
    const dialog = view.container.querySelector(
      '[role="dialog"]',
    ) as HTMLElement;
    clickButton(dialog, 'Повторить');
    await until(
      view.container,
      () => harness.hideWork.mock.calls.length === 2,
      'hide retry',
    );
    expect(view.container.textContent).toContain('Не удалось скрыть работу');
    view.unmount();
  });

  it('failed restore surfaces an inline error with a retry of the same attempt', async () => {
    harness.getMyProfile.mockResolvedValue(sellerProfile('APPROVED'));
    harness.listCabinetWorks.mockResolvedValue({
      works: [cabinetWork('ARCHIVED')],
      pagination: { page: 1, limit: 20, hasMore: false },
    });
    harness.unhideWork.mockRejectedValue(new Error('network'));
    const view = mount();
    await until(
      view.container,
      () => view.container.textContent?.includes('Work title') === true,
      'cabinet works',
    );
    clickButton(view.container, 'Вернуть в черновик');
    await until(
      view.container,
      () =>
        view.container.textContent?.includes(
          'Не удалось изменить видимость работы',
        ) === true,
      'restore error',
    );
    expect(harness.unhideWork).toHaveBeenCalledTimes(1);
    expect(harness.unhideWork.mock.calls[0]).toEqual([productId, 7]);
    expect(view.container.querySelector('[role="dialog"]')).toBeNull();
    clickButton(view.container, 'Повторить');
    await until(
      view.container,
      () => harness.unhideWork.mock.calls.length === 2,
      'restore retry',
    );
    expect(view.container.textContent).toContain('Work title');
    view.unmount();
  });

  it.each([
    ['account', AccountScreen],
    ['cabinet', AuthorCabinetScreen],
  ] as const)(
    '%s next-page failure keeps the works and offers an inline retry',
    async (_screen, Screen) => {
      harness.getMyProfile.mockResolvedValue(sellerProfile('APPROVED'));
      let pageTwoCalls = 0;
      harness.listCabinetWorks.mockImplementation(
        async ({ page }: { page: number }) => {
          if (page === 1) {
            return {
              works: [cabinetWork('APPROVED')],
              pagination: { page: 1, limit: 20, hasMore: true },
            };
          }
          pageTwoCalls += 1;
          if (pageTwoCalls === 1) throw new Error('network');
          return {
            works: [
              cabinetWork('APPROVED', {
                title: 'Stale overlap title',
                contentVersion: 6,
              }),
              cabinetWork('APPROVED', {
                id: '22222222-2222-4222-8222-222222222222',
                publicId: 'work00000b2',
                title: 'Second work',
              }),
            ],
            pagination: { page: 2, limit: 20, hasMore: false },
          };
        },
      );
      const view = mount(null, Screen);
      await until(
        view.container,
        () => view.container.textContent?.includes('Показать ещё') === true,
        'next page button',
      );
      clickButton(view.container, 'Показать ещё');
      await until(
        view.container,
        () =>
          view.container.textContent?.includes(
            'Не удалось загрузить следующие работы',
          ) === true,
        'next page error',
      );
      // Данные первой страницы сохранились.
      expect(view.container.textContent).toContain('Work title');
      clickButton(view.container, 'Повторить');
      await until(
        view.container,
        () => view.container.textContent?.includes('Second work') === true,
        'next page retry',
      );
      expect(harness.listCabinetWorks.mock.calls.length).toBe(3);
      expect(view.container.textContent).toContain('Work title');
      expect(view.container.textContent).not.toContain('Stale overlap title');
      expect(
        buttons(view.container).filter(
          (button) => button.textContent === 'Скрыть',
        ),
      ).toHaveLength(2);
      view.unmount();
    },
  );

  it('keeps one capability request shared with other owner observers', async () => {
    harness.getMyProfile.mockRejectedValue(notFound());
    const view = mount(createElement(CapabilityProbe));
    await until(
      view.container,
      () =>
        harness.getMyProfile.mock.calls.length === 1 &&
        view.container
          .querySelector('[data-probe-capability]')
          ?.getAttribute('data-probe-capability') === '',
      'capability observer',
    );
    expect(harness.getMyProfile.mock.calls.length).toBe(1);
    view.unmount();
  });

  it('without displayName renders a single primary @slug, no duplicate', async () => {
    harness.getMyProfile.mockRejectedValue(notFound());
    harness.auth.user = {
      ...harness.auth.user,
      displayName: undefined,
    } as unknown as typeof harness.auth.user;
    const view = mount();
    await until(
      view.container,
      () => view.container.textContent?.includes('@account-user') === true,
      'slug identity',
    );
    const primary = [...view.container.querySelectorAll('span')].filter(
      (el) => el.textContent === '@account-user',
    );
    expect(primary).toHaveLength(1);
    expect(
      [...view.container.querySelectorAll('span')].some(
        (el) => el.textContent === 'account-user',
      ),
    ).toBe(false);
    view.unmount();
  });
});

const workB = {
  id: '22222222-2222-4222-8222-222222222222',
  publicId: 'work00000b2',
  title: 'Work B',
  contentVersion: 12,
};

function cardOf(container: HTMLElement, title: string): HTMLElement {
  const cover =
    container.querySelector(`[data-cover="${title}"]`) ??
    [...container.querySelectorAll('div')].find(
      (item) =>
        item.childElementCount === 0 &&
        item.textContent?.endsWith(` — ${title}`),
    );
  expect(cover, `cover for ${title}`).toBeTruthy();
  let el: HTMLElement | null = cover as HTMLElement;
  while (
    el &&
    !buttons(el).some(
      (item) =>
        item.textContent === 'Скрыть' ||
        item.textContent === 'Вернуть в черновик',
    )
  ) {
    el = el.parentElement;
  }
  expect(el, `card for ${title}`).toBeTruthy();
  return el as HTMLElement;
}

function dialogButton(container: HTMLElement, label: string): HTMLElement {
  const dialog = container.querySelector('[role="dialog"]') as HTMLElement;
  expect(dialog, 'open dialog').toBeTruthy();
  const button = buttons(dialog).find((item) => item.textContent === label);
  expect(button, `dialog button "${label}"`).toBeTruthy();
  return button as HTMLElement;
}

describe('visibility intent ownership (CR-01)', () => {
  function mountTwoWorks(
    aOverrides: Record<string, unknown> = {},
    bOverrides: Record<string, unknown> = {},
  ) {
    harness.getMyProfile.mockResolvedValue(sellerProfile('APPROVED'));
    harness.listCabinetWorks.mockResolvedValue({
      works: [
        cabinetWork('APPROVED', aOverrides),
        cabinetWork('APPROVED', { ...workB, ...bOverrides }),
      ],
      pagination: { page: 1, limit: 20, hasMore: false },
    });
    return mount();
  }

  async function untilWorks(view: { container: HTMLElement }) {
    await until(
      view.container,
      () =>
        view.container.textContent?.includes('Work title') === true &&
        view.container.textContent?.includes('Work B') === true,
      'both works',
    );
  }

  it('failed hide A → cancel → confirm B addresses only B', async () => {
    harness.hideWork
      .mockRejectedValueOnce(new Error('network'))
      .mockImplementation((id: string, version: number) =>
        Promise.resolve(visibilityResponse('ARCHIVED', id, version)),
      );
    const view = mountTwoWorks();
    await untilWorks(view);

    act(() =>
      buttons(cardOf(view.container, 'Work title'))
        .find((item) => item.textContent === 'Скрыть')
        ?.click(),
    );
    await until(
      view.container,
      () => view.container.textContent?.includes('Скрыть работу?') === true,
      'confirm A',
    );
    act(() => dialogButton(view.container, 'Скрыть').click());
    await until(
      view.container,
      () =>
        view.container.textContent?.includes('Не удалось скрыть работу') ===
        true,
      'hide A error',
    );
    expect(harness.hideWork).toHaveBeenCalledTimes(1);
    expect(harness.hideWork.mock.calls[0]).toEqual([productId, 7]);

    act(() => dialogButton(view.container, 'Отмена').click());
    await until(
      view.container,
      () => view.container.textContent?.includes('Скрыть работу?') === false,
      'dialog closed',
    );

    act(() =>
      buttons(cardOf(view.container, 'Work B'))
        .find((item) => item.textContent === 'Скрыть')
        ?.click(),
    );
    await until(
      view.container,
      () => view.container.textContent?.includes('Скрыть работу?') === true,
      'confirm B',
    );
    // Ошибка A не переезжает в confirm B: ни текста, ни чужого retry.
    const dialog = view.container.querySelector(
      '[role="dialog"]',
    ) as HTMLElement;
    expect(dialog.textContent).not.toContain('Не удалось скрыть работу');
    expect(
      buttons(dialog).some((item) => item.textContent === 'Повторить'),
    ).toBe(false);

    act(() => dialogButton(view.container, 'Скрыть').click());
    await until(
      view.container,
      () => harness.hideWork.mock.calls.length === 2,
      'hide B',
    );
    expect(harness.hideWork.mock.calls[1]).toEqual([workB.id, 12]);
    view.unmount();
  });

  it('failed restore A → hide confirm B never retries unhide A', async () => {
    harness.listCabinetWorks.mockResolvedValue({
      works: [cabinetWork('ARCHIVED'), cabinetWork('APPROVED', workB)],
      pagination: { page: 1, limit: 20, hasMore: false },
    });
    harness.getMyProfile.mockResolvedValue(sellerProfile('APPROVED'));
    harness.unhideWork.mockRejectedValue(new Error('network'));
    const view = mount();

    await until(
      view.container,
      () => view.container.textContent?.includes('Вернуть в черновик') === true,
      'restore action',
    );
    act(() =>
      buttons(cardOf(view.container, 'Work title'))
        .find((item) => item.textContent === 'Вернуть в черновик')
        ?.click(),
    );
    await until(
      view.container,
      () =>
        view.container.textContent?.includes(
          'Не удалось изменить видимость работы',
        ) === true,
      'restore A error',
    );
    expect(harness.unhideWork).toHaveBeenCalledTimes(1);
    expect(harness.unhideWork.mock.calls[0]).toEqual([productId, 7]);

    act(() =>
      buttons(cardOf(view.container, 'Work B'))
        .find((item) => item.textContent === 'Скрыть')
        ?.click(),
    );
    await until(
      view.container,
      () => view.container.textContent?.includes('Скрыть работу?') === true,
      'confirm B',
    );
    // Inline-ошибка restore A снята новым intent; retry чужой операции невозможен.
    expect(
      view.container.textContent?.includes(
        'Не удалось изменить видимость работы',
      ),
    ).toBe(false);
    expect(harness.unhideWork).toHaveBeenCalledTimes(1);
    expect(harness.unhideWork.mock.calls[0]).toEqual([productId, 7]);
    const dialog = view.container.querySelector(
      '[role="dialog"]',
    ) as HTMLElement;
    expect(
      buttons(dialog).some((item) => item.textContent === 'Повторить'),
    ).toBe(false);

    act(() => dialogButton(view.container, 'Скрыть').click());
    await until(
      view.container,
      () => harness.hideWork.mock.calls.length === 1,
      'hide B',
    );
    expect(harness.hideWork.mock.calls[0]).toEqual([workB.id, 12]);
    expect(harness.unhideWork).toHaveBeenCalledTimes(1);
    expect(harness.unhideWork.mock.calls[0]).toEqual([productId, 7]);
    view.unmount();
  });

  it('pending A blocks switching target; late success does not close another confirm', async () => {
    let resolveHide: () => void = () => undefined;
    harness.hideWork.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveHide = resolve;
        }),
    );
    const view = mountTwoWorks();
    await untilWorks(view);

    act(() =>
      buttons(cardOf(view.container, 'Work title'))
        .find((item) => item.textContent === 'Скрыть')
        ?.click(),
    );
    await until(
      view.container,
      () => view.container.textContent?.includes('Скрыть работу?') === true,
      'confirm A',
    );
    act(() => dialogButton(view.container, 'Скрыть').click());
    await until(
      view.container,
      () => harness.hideWork.mock.calls.length === 1,
      'hide A pending',
    );

    // Пока A pending, кнопка B disabled — смена цели невозможна.
    const hideB = buttons(cardOf(view.container, 'Work B')).find(
      (item) => item.textContent === 'Скрыть',
    );
    expect(hideB?.disabled).toBe(true);
    act(() => hideB?.click());
    await flush();
    expect(harness.hideWork.mock.calls.length).toBe(1);
    expect(view.container.textContent?.includes('Скрыть работу?')).toBe(true);

    await act(async () => {
      resolveHide();
      await Promise.resolve();
    });
    await until(
      view.container,
      () => view.container.textContent?.includes('Скрыть работу?') === false,
      'dialog closed by A success',
    );

    // Теперь B доступен: отдельный confirm, отдельная операция.
    act(() =>
      buttons(cardOf(view.container, 'Work B'))
        .find((item) => item.textContent === 'Скрыть')
        ?.click(),
    );
    await until(
      view.container,
      () => view.container.textContent?.includes('Скрыть работу?') === true,
      'confirm B',
    );
    act(() => dialogButton(view.container, 'Скрыть').click());
    await until(
      view.container,
      () => harness.hideWork.mock.calls.length === 2,
      'hide B',
    );
    expect(harness.hideWork.mock.calls[1]).toEqual([workB.id, 12]);
    view.unmount();
  });

  it('late visibility response from the previous session cannot invalidate the new owner cabinet', async () => {
    let resolveHide: () => void = () => undefined;
    harness.hideWork.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveHide = () =>
            resolve(visibilityResponse('ARCHIVED', productId, 7));
        }),
    );
    const view = mountTwoWorks();
    await untilWorks(view);
    act(() =>
      buttons(cardOf(view.container, 'Work title'))
        .find((button) => button.textContent === 'Скрыть')
        ?.click(),
    );
    await until(
      view.container,
      () => view.container.querySelector('[role="dialog"]') !== null,
      'old hide confirmation',
    );
    act(() => dialogButton(view.container, 'Скрыть').click());
    await until(
      view.container,
      () => harness.hideWork.mock.calls.length === 1,
      'old pending request',
    );
    expect(harness.hideWork.mock.calls[0]).toEqual([productId, 7]);
    const newProfile = sellerProfile('APPROVED', 'New Owner');
    newProfile.sellerProfile.slug = 'owner-b';
    harness.getMyProfile.mockResolvedValue(newProfile);
    harness.getAuthor.mockResolvedValue(
      authorPage(
        publicAuthor({
          slug: 'owner-b',
          fullName: 'New Owner',
          sharePath: '/authors/owner-b',
        }),
      ),
    );
    harness.listCabinetWorks.mockResolvedValue({
      works: [cabinetWork('APPROVED', { ...workB, title: 'New owner work' })],
      pagination: { page: 1, limit: 20, hasMore: false },
    });
    harness.auth.user = {
      ...harness.auth.user,
      id: 'user-b',
      slug: 'owner-b',
      displayName: 'New Owner',
    };
    await act(async () => {
      await replaceAuthenticatedSession(view.queryClient, { id: 'user-b' });
    });
    // Install the new account's current data exactly as the fresh authorized request would.
    act(() => {
      view.queryClient.setQueryData(sellerKeys.profile, newProfile);
      view.queryClient.setQueryData(ownerWorkKeys.cabinet, {
        pages: [
          {
            works: [
              cabinetWork('APPROVED', { ...workB, title: 'New owner work' }),
            ],
            pagination: { page: 1, limit: 20, hasMore: false },
          },
        ],
        pageParams: [1],
      });
    });
    await until(
      view.container,
      () => view.container.textContent?.includes('New owner work') === true,
      'new owner cabinet',
    );
    const reads = harness.listCabinetWorks.mock.calls.length;
    await act(async () => {
      resolveHide();
      await Promise.resolve();
    });
    await flush();
    expect(harness.listCabinetWorks.mock.calls.length).toBe(reads);
    expect(view.container.textContent).toContain('New owner work');
    expect(view.container.textContent).not.toContain('Work title');
    view.unmount();
  });

  it('retry repeats the same un-cancelled operation and the error stays visible', async () => {
    harness.hideWork
      .mockRejectedValueOnce(new Error('network'))
      .mockImplementation((id: string, version: number) =>
        Promise.resolve(visibilityResponse('ARCHIVED', id, version)),
      );
    const view = mountTwoWorks();
    await untilWorks(view);

    act(() =>
      buttons(cardOf(view.container, 'Work title'))
        .find((item) => item.textContent === 'Скрыть')
        ?.click(),
    );
    await until(
      view.container,
      () => view.container.textContent?.includes('Скрыть работу?') === true,
      'confirm A',
    );
    act(() => dialogButton(view.container, 'Скрыть').click());
    await until(
      view.container,
      () =>
        view.container.textContent?.includes('Не удалось скрыть работу') ===
        true,
      'hide A error',
    );
    expect(harness.hideWork).toHaveBeenCalledTimes(1);

    act(() => dialogButton(view.container, 'Повторить').click());
    await until(
      view.container,
      () => harness.hideWork.mock.calls.length === 2,
      'retry A',
    );
    expect(harness.hideWork.mock.calls[1]).toEqual([productId, 7]);
    // Успех закрывает confirm того же intent.
    await until(
      view.container,
      () => view.container.textContent?.includes('Скрыть работу?') === false,
      'dialog closed by retry success',
    );
    view.unmount();
  });
});
