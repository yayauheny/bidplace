/**
 * @vitest-environment jsdom
 */
import { act, createElement, useRef, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';

import { createApiClient } from '@bidplace/api-client';

import { ApiProvider } from '../../../src/providers/api-provider';
import { authKeys } from '../../../src/lib/query-cache';
import { ExploreFilters } from '../../../src/features/explore/ExploreFilters';
import { parseExploreRoute } from '../../../src/features/explore/explore-route';
import { ProductDraftScreen } from '../../../src/features/sellers/product-draft-screen';
import { PublicSellerScreen } from '../../../src/features/sellers/public-seller-screen';
import { CategoriesPane } from '../../../src/features/explore/CategoriesPane';

// Query ownership is independent of page chrome and dialogs.
vi.mock('../../../src/components/ui/AppDialog', () => ({
  AppDialog: () => null,
}));
vi.mock('../../../src/features/sellers/CreatorWorkCard', () => ({
  CreatorWorkCard: ({
    item,
  }: {
    item: { work: { id: string; title: string } };
  }) =>
    createElement(
      'article',
      { 'data-work-card': item.work.id },
      item.work.title,
    ),
}));
vi.mock('../../../src/features/sellers/CreatorHeader', () => ({
  CreatorHeader: ({
    profile,
    toolbar,
  }: {
    profile: { fullName: string };
    toolbar?: ReactNode;
  }) => createElement('div', null, profile.fullName, toolbar),
}));
vi.mock('../../../src/components/layout/PageScrollView', () => ({
  PageScrollView: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

import { waitFor } from '../../../src/testing/dom';

const categoryId = '3c03a90b-4e8e-4a3c-8f5f-7cf4f7f3d7d1';
const productId = '11111111-1111-4111-8111-111111111111';
const sellerId = '44444444-4444-4444-8444-444444444444';

const categoriesBody = {
  categories: [
    {
      id: categoryId,
      slug: 'glass',
      name: 'Glass',
      active: true,
    },
  ],
};

const harness = vi.hoisted(() => {
  const state: {
    fetchImpl: (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => Promise<Response>;
  } = {
    fetchImpl: () =>
      Promise.reject(new Error('category fetch was not installed')),
  };
  const sessionUser = {
    id: '44444444-4444-4444-8444-444444444444',
    email: 'author@example.com',
    phone: null,
    emailVerifiedAt: '2026-04-01T00:00:00.000Z',
    phoneVerifiedAt: null,
    acceptedRulesVersion: null,
    displayName: 'Maker 1',
    slug: null,
    role: 'user' as const,
    status: 'active' as const,
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
  };
  return { state, sessionUser };
});

vi.mock('../../../src/lib/api', () => ({
  createMobileApiClient: () => {
    const fetchImpl = harness.state.fetchImpl;
    return createApiClient({
      baseUrl: 'https://catalog.example.test',
      fetchImpl,
    });
  },
}));

vi.mock('react-native', () => {
  function host({
    accessibilityRole,
    accessibilityLabel,
    testID,
  }: {
    accessibilityRole?: string;
    accessibilityLabel?: string;
    testID?: string;
  }) {
    return {
      role: accessibilityRole,
      'aria-label': accessibilityLabel,
      'data-testid': testID,
    };
  }
  function renderChildren(
    children?:
      | ReactNode
      | ((state: {
          pressed: boolean;
          hovered: boolean;
          focused: boolean;
        }) => ReactNode),
  ) {
    return typeof children === 'function'
      ? children({ pressed: false, hovered: false, focused: false })
      : children;
  }
  return {
    TextInput: () => null,
    Platform: {
      OS: 'web',
      select: (options: { web?: unknown }) => options.web,
    },
    StyleSheet: {
      create: <T>(styles: T) => styles,
      flatten: (style: unknown) => style,
      hairlineWidth: 1,
      absoluteFill: {},
    },
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => false,
      addEventListener: () => ({ remove() {} }),
    },
    useWindowDimensions: () => ({
      width: 390,
      height: 844,
      scale: 1,
      fontScale: 1,
    }),
    View: ({
      children,
      ...props
    }: {
      children?: ReactNode;
      accessibilityRole?: string;
      accessibilityLabel?: string;
      testID?: string;
    }) => createElement('div', host(props), children),
    ScrollView: ({
      children,
      ...props
    }: {
      children?: ReactNode;
      accessibilityRole?: string;
      accessibilityLabel?: string;
      testID?: string;
    }) => createElement('div', host(props), children),
    Text: ({
      children,
      ...props
    }: {
      children?: ReactNode;
      accessibilityRole?: string;
      accessibilityLabel?: string;
      testID?: string;
    }) => createElement('span', host(props), children),
    Pressable: ({
      children,
      onPress,
      ...props
    }: {
      children?:
        | ReactNode
        | ((state: {
            pressed: boolean;
            hovered: boolean;
            focused: boolean;
          }) => ReactNode);
      onPress?: () => void;
      accessibilityRole?: string;
      accessibilityLabel?: string;
      testID?: string;
    }) =>
      createElement(
        'button',
        { type: 'button', ...host(props), onClick: () => onPress?.() },
        renderChildren(children),
      ),
    Modal: ({
      children,
      visible,
    }: {
      children?: ReactNode;
      visible?: boolean;
    }) => (visible ? createElement('div', null, children) : null),
    ActivityIndicator: () => null,
  };
});

vi.mock('react-native-svg', () => {
  const shape = ({
    children,
    accessibilityRole,
    accessibilityLabel,
  }: {
    children?: ReactNode;
    accessibilityRole?: string;
    accessibilityLabel?: string;
  }) =>
    createElement(
      'svg',
      { role: accessibilityRole, 'aria-label': accessibilityLabel },
      children,
    );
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

vi.mock('react-native-reanimated', () => {
  function chain() {
    const api = {
      duration() {
        return api;
      },
      easing() {
        return api;
      },
      reduceMotion() {
        return api;
      },
      withCallback() {
        return api;
      },
    };
    return api;
  }
  return {
    useSharedValue: (value: number) => useRef({ value }).current,
    useAnimatedScrollHandler: (handler: unknown) => handler,
    default: {
      View: ({ children, testID }: { children?: ReactNode; testID?: string }) =>
        createElement('div', { 'data-testid': testID }, children),
    },
    Easing: { bezier: () => 'bezier' },
    FadeIn: chain(),
    FadeOut: chain(),
    LinearTransition: chain(),
    ReduceMotion: { System: 'system' },
    SlideInDown: chain(),
    SlideOutDown: chain(),
  };
});

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}));

vi.mock('expo-router', () => ({
  usePathname: () => '/',
  useRouter: () => ({
    canGoBack: () => false,
    back: () => undefined,
    replace: () => undefined,
    push: () => undefined,
    setParams: () => undefined,
  }),
  useNavigation: () => ({
    dispatch: () => undefined,
    addListener: () => () => undefined,
  }),
  useIsFocused: () => true,
  Link: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
}));

vi.mock('expo-router/build/react-navigation/core', () => ({
  usePreventRemove: () => undefined,
}));

vi.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: vi.fn(),
}));

vi.mock('expo-image', () => ({
  Image: () => null,
}));

vi.mock('expo-blur', () => ({
  BlurView: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  BlurTargetView: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
}));

vi.mock('expo-linear-gradient', () => ({
  LinearGradient: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
}));

vi.mock('expo-linking', () => ({
  getInitialURL: async () => null,
  addEventListener: () => ({ remove() {} }),
}));

vi.mock('expo-constants', () => ({
  default: { expoConfig: { version: '1.0.0' } },
}));

vi.mock('../../../src/providers/auth-provider', () => ({
  useAuth: () => ({
    user: harness.sessionUser,
    isAuthenticated: true,
    isAdmin: false,
    logout: () => undefined,
  }),
}));

vi.mock('../../../src/components/layout', () => ({
  AppShell: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  FormPageShell: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  FormPageColumns: ({
    children,
    sidebar,
  }: {
    children?: ReactNode;
    sidebar?: ReactNode;
  }) => createElement('div', null, sidebar, children),
  navigateBack: () => undefined,
}));

vi.mock('../../../src/components/ui', () => ({
  AppText: ({ children }: { children?: ReactNode }) =>
    createElement('span', null, children),
  AppDialog: () => null,
  MotionPressable: ({
    children,
    onPress,
    accessibilityRole,
    accessibilityLabel,
    testID,
  }: {
    children?: ReactNode | ((state: { pressed: boolean }) => ReactNode);
    onPress?: () => void;
    accessibilityRole?: string;
    accessibilityLabel?: string;
    testID?: string;
  }) =>
    createElement(
      'button',
      {
        type: 'button',
        role: accessibilityRole,
        'aria-label': accessibilityLabel,
        'data-testid': testID,
        onClick: () => onPress?.(),
      },
      typeof children === 'function' ? children({ pressed: false }) : children,
    ),
  FormSection: ({
    children,
    title,
  }: {
    children?: ReactNode;
    title?: string;
  }) => createElement('section', null, title, children),
  PageState: ({ title }: { title?: string }) =>
    createElement('div', null, title),
  PrimaryButton: ({
    label,
    onPress,
  }: {
    label: string;
    onPress?: () => void;
  }) => createElement('button', { type: 'button', onClick: onPress }, label),
  SecondaryButton: ({
    label,
    onPress,
  }: {
    label: string;
    onPress?: () => void;
  }) => createElement('button', { type: 'button', onClick: onPress }, label),
  TextButton: ({ label }: { label: string }) =>
    createElement('button', { type: 'button' }, label),
  TextField: ({ label }: { label: string }) =>
    createElement('input', { 'aria-label': label }),
  ResilientRemoteImage: () => null,
  ImagePlaceholder: () => null,
}));

vi.mock('../../../src/components/figma', () => ({
  FigmaButton: ({ label }: { label: string }) =>
    createElement('button', { type: 'button' }, label),
  FilterSortBar: ({ onPressFilter }: { onPressFilter: () => void }) =>
    createElement('button', { onClick: onPressFilter }, 'Открыть фильтры'),
  FilterSortSheet: () => null,
  WorkCoverCardGrid: ({
    items,
  }: {
    items: Array<{ work: { publicId: string; title: string } }>;
  }) =>
    createElement(
      'ul',
      null,
      items.map((item) =>
        createElement('li', { key: item.work.publicId }, item.work.title),
      ),
    ),
}));

vi.mock('../../../src/features/discovery/CatalogFilterSheet', () => ({
  CatalogFilterSheet: ({
    open,
    sections,
  }: {
    open: boolean;
    sections: Array<{
      id: string;
      options: Array<{ label: string; value: string }>;
    }>;
  }) =>
    open
      ? createElement(
          'div',
          null,
          sections
            .find((item) => item.id === 'category')
            ?.options.map((option) =>
              createElement('span', { key: option.value }, option.label),
            ),
        )
      : null,
}));

const avatar =
  '/api/images/33333333-0000-4000-8000-000000000001?variant=PREVIEW&generation=1';
const date = '2026-04-01T00:00:00.000Z';
const authorCard = {
  id: sellerId,
  slug: 'maker-1',
  fullName: 'Maker 1',
  country: 'BY',
  city: 'Minsk',
  discipline: 'Ceramics',
  profilePhotoUrl: avatar,
  sharePath: '/authors/maker-1',
};
const authorRecord = {
  ...authorCard,
  biography: null,
  telegramUrl: null,
  instagramUrl: null,
  websiteUrl: null,
  publicEmail: null,
};
function fixture(pathname: string) {
  if (pathname === '/api/categories') return categoriesBody;
  if (pathname === '/api/portfolio/facets')
    return { materials: ['Glass'], cities: ['Minsk'], tags: ['ceramic'] };
  if (pathname === '/api/seller/profile')
    return {
      sellerProfile: {
        ...authorRecord,
        userId: harness.sessionUser.id,
        showContactsToBuyer: false,
        status: 'APPROVED',
        contentVersion: 1,
        avatar: null,
        publicationReady: true,
        createdAt: date,
        updatedAt: date,
        lastModerationReason: null,
        sharePath: undefined,
      },
    };
  if (pathname === '/api/authors/maker-1')
    return {
      author: authorRecord,
      works: [
        {
          author: authorCard,
          work: {
            id: productId,
            publicId: 'w0000000001',
            title: 'Glass bowl',
            categoryId,
            publishedAt: date,
            sharePath: '/works/w0000000001',
            images: [
              {
                id: '33333333-0000-4000-8000-000000000001',
                previewUrl: avatar,
                width: 120,
                height: 120,
              },
            ],
          },
        },
      ],
      pagination: { page: 1, limit: 20, hasMore: false },
    };
  if (pathname === `/api/seller/products/${productId}`)
    return {
      product: {
        id: productId,
        publicId: 'draftwork01',
        sellerProfileId: sellerId,
        categoryId,
        title: 'Saved bowl',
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
        status: 'DRAFT',
        contentVersion: 0,
        publicationReady: false,
        images: [],
        storyImages: [],
        storyBlocks: [],
        lastModerationReason: null,
        createdAt: date,
        updatedAt: date,
      },
    };
  return null;
}
const cleanups: Array<() => void> = [];
function mountConsumers(
  node: ReactNode,
  respond?: (url: URL) => Response | undefined,
) {
  const requests: string[] = [];
  let releaseCategories!: () => void;
  const categoryResponse = new Promise<void>((resolve) => {
    releaseCategories = resolve;
  });
  harness.state.fetchImpl = async (input) => {
    const url = new URL(String(input));
    const path = url.pathname;
    requests.push(path);
    const custom = respond?.(url);
    if (custom) return custom;
    if (path === '/api/categories') await categoryResponse;
    const body = fixture(path);
    return new Response(
      JSON.stringify(
        body ?? { code: 'not_found', message: 'Missing catalog fixture' },
      ),
      {
        status: body ? 200 : 404,
        headers: { 'content-type': 'application/json' },
      },
    );
  };
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { refetchOnWindowFocus: false, retry: false, gcTime: Infinity },
    },
  });
  queryClient.setQueryData(authKeys.session, harness.sessionUser);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(ApiProvider, null, node),
      ),
    ),
  );
  cleanups.push(() => {
    act(() => root.unmount());
    queryClient.clear();
    container.remove();
  });
  return { requests, releaseCategories, root: container };
}
afterEach(() => {
  cleanups.splice(0).forEach((fn) => fn());
});

it('serves Explore, Work editor and Author category controls from one concurrent directory request', async () => {
  const consumers = [
    [
      'filters',
      createElement(ExploreFilters, {
        state: parseExploreRoute({}),
        onChange: () => undefined,
        onSheetOpenChange: () => undefined,
      }),
    ],
    ['editor', createElement(ProductDraftScreen, { productId })],
    [
      'author',
      createElement(PublicSellerScreen, {
        slug: 'maker-1',
        category: categoryId,
      }),
    ],
    ['directory', createElement(CategoriesPane, { query: '' })],
  ] as const;
  const view = mountConsumers(
    createElement(
      'div',
      null,
      consumers.map(([name, node]) =>
        createElement('section', { key: name, 'data-consumer': name }, node),
      ),
    ),
  );
  await waitFor(() =>
    expect(view.requests).toEqual(
      expect.arrayContaining([
        '/api/categories',
        '/api/portfolio/facets',
        '/api/seller/profile',
        `/api/seller/products/${productId}`,
        '/api/authors/maker-1',
      ]),
    ),
  );
  expect(
    view.requests.filter((path) => path === '/api/categories'),
  ).toHaveLength(1);
  const panel = (name: string) =>
    view.root.querySelector<HTMLElement>(`[data-consumer="${name}"]`)!;
  act(() => panel('filters').querySelector('button')!.click());
  await act(async () => view.releaseCategories());
  await waitFor(() => {
    for (const [name] of consumers)
      expect(panel(name).textContent, name).toContain('Glass');
  });
  expect(
    view.requests.filter((path) => path === '/api/categories'),
  ).toHaveLength(1);
});

it('public author keeps loaded works on a next-page error, retries that page only, and deduplicates overlapping cards', async () => {
  const pages: number[] = [];
  const first = fixture('/api/authors/maker-1');
  if (!first || !('works' in first) || !first.works)
    throw new Error('Public author fixture absent');
  const firstWork = first.works[0]!;
  const nextId = '22222222-2222-4222-8222-222222222222';
  const response = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  const view = mountConsumers(
    createElement(PublicSellerScreen, { slug: 'maker-1' }),
    (url) => {
      if (url.pathname !== '/api/authors/maker-1') return undefined;
      const page = Number(url.searchParams.get('page'));
      pages.push(page);
      if (page === 1)
        return response({
          ...first,
          pagination: { page: 1, limit: 20, hasMore: true },
        });
      if (pages.length === 2)
        return response(
          { code: 'bad_request', message: 'Temporary page failure' },
          400,
        );
      return response({
        ...first,
        works: [
          firstWork,
          {
            ...firstWork,
            work: {
              ...firstWork.work,
              id: nextId,
              publicId: 'w0000000002',
              sharePath: '/works/w0000000002',
              title: 'Second bowl',
            },
          },
        ],
        pagination: { page: 2, limit: 20, hasMore: false },
      });
    },
  );
  await act(async () => view.releaseCategories());
  const click = (label: string) => {
    const button = [...view.root.querySelectorAll('button')].find(
      (item) => item.textContent === label,
    );
    expect(button).toBeTruthy();
    act(() => button?.click());
  };
  await waitFor(() => expect(view.root.textContent).toContain('Glass bowl'));
  click('Смотреть все');
  await waitFor(() => expect(view.root.textContent).toContain('Повторить'));
  expect(view.root.textContent).toContain('Glass bowl');
  click('Повторить');
  await waitFor(() => expect(view.root.textContent).toContain('Second bowl'));
  expect(pages).toEqual([1, 2, 2]);
  expect(
    [...view.root.querySelectorAll('[data-work-card]')].map((item) =>
      item.getAttribute('data-work-card'),
    ),
  ).toEqual([productId, nextId]);
});

it.each([403, 404])(
  'does not render a cached author and works after authoritative %s',
  async (status) => {
    const first = fixture('/api/authors/maker-1');
    if (!first || !('works' in first))
      throw new Error('Public author fixture absent');
    const view = mountConsumers(
      createElement(PublicSellerScreen, { slug: 'maker-1' }),
      (url) => {
        if (url.pathname !== '/api/authors/maker-1') return undefined;
        const page = Number(url.searchParams.get('page'));
        return page === 1
          ? new Response(
              JSON.stringify({
                ...first,
                pagination: { page: 1, limit: 20, hasMore: true },
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            )
          : new Response(
              JSON.stringify({
                code: status === 403 ? 'forbidden' : 'not_found',
                message: 'Unavailable',
              }),
              { status, headers: { 'content-type': 'application/json' } },
            );
      },
    );
    await act(async () => view.releaseCategories());
    await waitFor(() => expect(view.root.textContent).toContain('Glass bowl'));
    const load = [...view.root.querySelectorAll('button')].find(
      (item) => item.textContent === 'Смотреть все',
    );
    expect(load).toBeTruthy();
    act(() => load?.click());
    await waitFor(() =>
      expect(view.root.textContent).toContain('Автор не найден'),
    );
    expect(view.root.textContent).not.toContain('Maker 1');
    expect(view.root.textContent).not.toContain('Glass bowl');
  },
);
