import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, onTestFinished, vi } from 'vitest';

import { homeAuthor, homeWorkItem } from '../../e2e/support/home-fixtures';
import { ApiProvider } from '../../src/providers/api-provider';
import { authKeys } from '../../src/lib/query-cache';
import { account } from './email-verification-fixtures';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// Keep the query owners, API client and response parsing real; only replace platform/page chrome.
vi.mock('react-native', () =>
  vi.importActual<typeof import('react-native')>('react-native-web'),
);
vi.mock('expo-router', () => ({
  Link: ({ children }: { children: ReactNode }) => children,
  useRouter: () => ({}),
  useIsFocused: () => true,
  useNavigation: () => ({ addListener: () => () => undefined }),
}));
vi.mock('react-native-reanimated', () => {
  const transition = {
    duration: () => transition,
    easing: () => transition,
    reduceMotion: () => transition,
    withCallback: () => transition,
  };
  return {
    default: { View: ({ children }: { children: ReactNode }) => children },
    useSharedValue: (value: number) => ({ value }),
    useAnimatedScrollHandler: () => undefined,
    Easing: { bezier: () => undefined },
    ReduceMotion: { System: 'system' },
    FadeIn: transition,
    FadeOut: transition,
    LinearTransition: transition,
    SlideInDown: transition,
    SlideOutDown: transition,
  };
});
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('../../src/components/layout', () => {
  const shell = ({ children }: { children?: ReactNode }) => children;
  return {
    AppShell: shell,
    FormPageShell: shell,
    FormPageColumns: ({
      children,
      sidebar,
    }: {
      children?: ReactNode;
      sidebar?: ReactNode;
    }) => (
      <>
        {sidebar}
        {children}
      </>
    ),
  };
});
vi.mock('../../src/components/layout/PageScrollView', () => ({
  PageScrollView: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../../src/components/ui/AppDialog', () => ({ AppDialog: () => null }));
vi.mock('../../src/components/ui', () => {
  const text = ({ children }: { children?: ReactNode }) => children;
  const button = ({
    label,
    onPress,
  }: {
    label: string;
    onPress?: () => void;
  }) => <button onClick={onPress}>{label}</button>;
  return {
    AppText: text,
    FormSection: text,
    AppDialog: () => null,
    PageState: ({ title }: { title: string }) => <p>{title}</p>,
    PrimaryButton: button,
    SecondaryButton: button,
    TextField: () => null,
    MotionPressable: text,
  };
});
vi.mock('../../src/features/sellers/CreatorHeader', () => ({
  CreatorHeader: ({
    profile,
    toolbar,
  }: {
    profile: { fullName: string };
    toolbar: ReactNode;
  }) => (
    <header>
      {profile.fullName}
      {toolbar}
    </header>
  ),
}));
vi.mock('../../src/features/sellers/CreatorWorkCard', () => ({
  CreatorWorkCard: ({ item }: { item: { work: { title: string } } }) => (
    <article>{item.work.title}</article>
  ),
}));
vi.mock('../../src/providers/auth-provider', () => ({
  useAuth: () => ({ user: session, isAuthenticated: true, isAdmin: false }),
}));

const session = account({ emailVerifiedAt: '2026-04-01T00:00:00.000Z' });
const card = {
  ...homeAuthor({ slug: 'maker-1', fullName: 'Maker 1' }),
  country: 'BY',
};
export const author = {
  ...card,
  biography: null,
  telegramUrl: null,
  instagramUrl: null,
  websiteUrl: null,
  publicEmail: null,
};
export const authorPath = '/api/authors/' + author.slug;
export const firstWork = homeWorkItem({ author: card, title: 'Glass bowl' });
export const category = {
  id: firstWork.work.categoryId,
  name: 'Studio glassware',
  slug: 'studio-glassware',
  active: true,
};
export function authorPage(
  page: number,
  works: (typeof firstWork)[],
  hasMore: boolean,
) {
  return Response.json({
    author,
    works,
    pagination: { page, limit: 20, hasMore },
  });
}
type Reply = (url: URL) => Response | undefined | Promise<Response | undefined>;

export function mountCatalog(node: ReactNode, respond: Reply) {
  const requests: string[] = [];
  const unexpected: string[] = [];
  const fetchFromFixture: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const request = `${method} ${url.pathname}`;
    requests.push(request);
    if (method !== 'GET') {
      unexpected.push(request);
      throw new Error(request);
    }
    const response = await respond(url);
    if (response) return response;
    if (url.pathname === '/api/categories')
      return Response.json({ categories: [category] });
    if (url.pathname === '/api/seller/profile') {
      return Response.json({
        sellerProfile: {
          ...author,
          sharePath: undefined,
          userId: session.id,
          showContactsToBuyer: false,
          status: 'APPROVED',
          contentVersion: 1,
          avatar: null,
          publicationReady: true,
          createdAt: session.createdAt,
          updatedAt: session.updatedAt,
          lastModerationReason: null,
        },
      });
    }
    unexpected.push(request);
    throw new Error('Missing fixture for ' + request);
  };
  vi.stubGlobal('fetch', fetchFromFixture);
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        retryDelay: 0,
        refetchOnWindowFocus: false,
        gcTime: Infinity,
      },
    },
  });
  client.setQueryData(authKeys.session, session);
  const container = document.createElement('main');
  const root = createRoot(container);
  onTestFinished(() => {
    act(() => root.unmount());
    client.clear();
    vi.unstubAllGlobals();
    expect(unexpected, 'unexpected network requests').toEqual([]);
  });
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <ApiProvider>{node}</ApiProvider>
      </QueryClientProvider>,
    ),
  );
  return { container, client, requests };
}

export function clickButton(root: ParentNode, label: string) {
  const button = [...root.querySelectorAll('button')].find(
    (item) => item.textContent === label,
  );
  if (!button) throw new Error(`Missing button: ${label}`);
  act(() => button.click());
}
