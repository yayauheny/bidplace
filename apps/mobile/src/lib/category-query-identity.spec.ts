/**
 * @vitest-environment jsdom
 */
import { act, createElement, useRef, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApiClient } from '@bidplace/api-client';

import { ApiProvider } from '../providers/api-provider';
import { authKeys, categoryKeys } from './query-cache';
import { ExploreFilters } from '../features/explore/ExploreFilters';
import { parseExploreRoute } from '../features/explore/explore-route';
import { ProductDraftScreen } from '../features/sellers/product-draft-screen';
import { PublicSellerScreen } from '../features/sellers/public-seller-screen';
import { CategoriesPane } from '../features/explore/CategoriesPane';

// Query ownership is independent of page chrome and dialogs.
vi.mock('../components/ui/AppDialog', () => ({ AppDialog: () => null }));
vi.mock('../features/sellers/CreatorHeader', () => ({
  CreatorHeader: ({ profile }: { profile: { fullName: string } }) =>
    createElement('div', null, profile.fullName),
}));
vi.mock('../components/layout/PageScrollView', () => ({
  PageScrollView: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

import { waitFor } from '../testing/dom';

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

vi.mock('../lib/api', () => ({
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

vi.mock('../providers/auth-provider', () => ({
  useAuth: () => ({
    user: harness.sessionUser,
    isAuthenticated: true,
    isAdmin: false,
    logout: () => undefined,
  }),
}));

vi.mock('../components/layout', () => ({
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

vi.mock('../components/ui', () => ({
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
  PrimaryButton: ({ label }: { label: string }) =>
    createElement('button', { type: 'button' }, label),
  SecondaryButton: ({ label }: { label: string }) =>
    createElement('button', { type: 'button' }, label),
  TextButton: ({ label }: { label: string }) =>
    createElement('button', { type: 'button' }, label),
  TextField: ({ label }: { label: string }) =>
    createElement('input', { 'aria-label': label }),
  ResilientRemoteImage: () => null,
  ImagePlaceholder: () => null,
}));

vi.mock('../components/figma', () => ({
  FigmaButton: ({ label }: { label: string }) =>
    createElement('button', { type: 'button' }, label),
  FilterSortBar: () =>
    createElement('div', { 'data-marker': 'filter-sort' }, 'Сортировка'),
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

vi.mock('../features/discovery/CatalogFilterSheet', () => ({
  CatalogFilterSheet: () => null,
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
function mountConsumer(node: ReactNode) {
  harness.state.fetchImpl = async (input) => {
    const body = fixture(new URL(String(input)).pathname);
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
  return { queryClient, root: container };
}
afterEach(() => {
  cleanups.splice(0).forEach((fn) => fn());
});
describe('category query identity', () => {
  it.each([
    {
      consumer: 'ExploreFilters',
      node: createElement(ExploreFilters, {
        state: parseExploreRoute({}),
        onChange: () => undefined,
        onSheetOpenChange: () => undefined,
      }),
      readyText: 'Сортировка',
    },
    {
      consumer: 'ProductDraftScreen',
      node: createElement(ProductDraftScreen, { productId }),
      readyText: 'Основная информация',
    },
    {
      consumer: 'PublicSellerScreen',
      node: createElement(PublicSellerScreen, { slug: 'maker-1' }),
      readyText: 'Maker 1',
    },
    {
      consumer: 'CategoriesPane',
      node: createElement(CategoriesPane, { query: '' }),
      readyText: 'Glass',
    },
  ])(
    '$consumer keeps an active observer on categoryKeys.all',
    async ({ node, readyText }) => {
      const view = mountConsumer(node);
      await waitFor(() => expect(view.root.textContent).toContain(readyText));
      await waitFor(() =>
        expect(view.queryClient.getQueryData(categoryKeys.all)).toEqual(
          categoriesBody,
        ),
      );

      const query = view.queryClient.getQueryCache().find({
        queryKey: categoryKeys.all,
        exact: true,
      });
      expect(categoryKeys.all).toEqual(['categories']);
      expect(query?.getObserversCount()).toBeGreaterThan(0);
      expect(query?.state.data).toEqual(categoriesBody);
    },
  );
});
