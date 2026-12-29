/**
 * @vitest-environment jsdom
 */
import { act, createElement, type ComponentProps, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiClientError } from '@bidplace/api-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { flush } from '../../support/dom';

import { authKeys } from '../../../src/lib/query-cache';
import { createAppQueryClient } from '../../../src/lib/query-client';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const harness = vi.hoisted(() => ({
  me: vi.fn(),
  logout: vi.fn(),
  pathname: '/cabinet',
  segments: ['(seller)', 'cabinet'],
}));

vi.mock('../../../src/providers/api-provider', () => ({
  useApiClient: () => ({
    auth: {
      me: harness.me,
      logout: harness.logout,
    },
  }),
}));

vi.mock('expo-router', () => ({
  Redirect: ({
    href,
  }: {
    href: string | { pathname?: string; params?: { redirectTo?: string } };
  }) =>
    createElement('div', {
      'data-redirect': typeof href === 'string' ? href : (href.pathname ?? ''),
      'data-redirect-to':
        typeof href === 'string' ? undefined : href.params?.redirectTo,
    }),
  usePathname: () => harness.pathname,
  useGlobalSearchParams: () => ({}),
  useSegments: () => harness.segments,
}));

vi.mock('../../../src/components/layout', () => ({
  AppShell: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
}));

vi.mock('../../../src/components/shared/InfrastructurePageStatus', () => ({
  InfrastructurePageStatus: ({ status }: { status: string }) =>
    createElement('div', null, status),
}));

import { ProtectedRoute } from '../../../src/components/shared/protected-route';
import { AuthProvider, useAuth } from '../../../src/providers/auth-provider';

const user = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'author@example.com',
  phone: null,
  emailVerifiedAt: '2026-09-27T00:00:00.000Z',
  phoneVerifiedAt: null,
  acceptedRulesVersion: null,
  displayName: 'Author',
  slug: null,
  role: 'user' as const,
  status: 'active' as const,
  createdAt: '2026-09-27T00:00:00.000Z',
  updatedAt: '2026-09-27T00:00:00.000Z',
};

let logout: ReturnType<typeof useAuth>['logout'] | null = null;

type Owner = ComponentProps<typeof ProtectedRoute>['ownerSegment'];

function Capture({ ownerSegment }: { ownerSegment: Owner }) {
  const auth = useAuth();
  logout = auth.logout;
  return createElement(ProtectedRoute, {
    ownerSegment,
    requireVerifiedEmail: ownerSegment === '(seller)',
    children: createElement('div', null, 'private-cabinet'),
  });
}

function mount(
  queryClient: QueryClient,
  ownerSegment: Owner = '(seller)',
  initialHref = harness.pathname,
) {
  window.history.replaceState({ index: 3 }, '', initialHref);
  const container = document.createElement('div');
  document.body.append(container);
  const root: Root = createRoot(container);
  function render() {
    act(() => {
      root.render(
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(
            AuthProvider,
            null,
            createElement(Capture, { ownerSegment }),
          ),
        ),
      );
    });
  }
  render();
  return {
    container,
    render,
    unmount() {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

afterEach(() => {
  logout = null;
  document.body.replaceChildren();
  harness.me.mockReset();
  harness.logout.mockReset();
  harness.pathname = '/cabinet';
  harness.segments = ['(seller)', 'cabinet'];
  window.history.replaceState(null, '', '/');
});

describe('AuthProvider initial protected destination', () => {
  it('resumes the verification redirect when web history commits the protected destination after render', () => {
    const queryClient = createAppQueryClient();
    const unverified = { ...user, emailVerifiedAt: null };
    // This regression starts after sign-in. Only the history write may wake the gate.
    queryClient.setQueryData(authKeys.session, unverified);
    harness.pathname = '/profile';
    harness.segments = ['(seller)', 'profile'];
    const view = mount(queryClient, '(seller)', '/login');
    try {
      expect(harness.me).not.toHaveBeenCalled();
      expect(view.container.querySelector('[data-redirect]')).toBeNull();
      expect(view.container.textContent).not.toContain('private-cabinet');
      // Expo commits its soft navigation to history after mounting the layout.
      act(() => window.history.replaceState(null, '', '/profile?step=photo'));
      const redirect = view.container.querySelector('[data-redirect]');
      expect(redirect?.getAttribute('data-redirect')).toBe(
        '/verify-email?redirectTo=%2Fprofile%3Fstep%3Dphoto',
      );
      expect(view.container.textContent).not.toContain('private-cabinet');
    } finally {
      view.unmount();
      queryClient.clear();
    }
  });

  it.each([
    {
      owner: '(seller)',
      wanted: '/profile?step=photo',
      normalized: '/cabinet',
    },
    {
      owner: '(seller)',
      initial: '/login',
      wanted: '/profile?from=login',
      normalized: '/cabinet',
    },
    { owner: '(seller)', wanted: '/products/new', normalized: '/cabinet' },
    {
      owner: '(account)',
      wanted: '/account/settings',
      normalized: '/account/contacts',
    },
    {
      owner: '(seller)',
      wanted: '/profile?step=photo',
      normalized: '/cabinet',
      traversed: '/products/new',
    },
  ] satisfies Array<{
    owner: Owner;
    initial?: string;
    wanted: string;
    normalized: string;
    traversed?: string;
  }>)(
    'preserves the protected destination through Expo bootstrap rewrites: $wanted',
    async ({ owner, initial, wanted, normalized, traversed }) => {
      const queryClient = createAppQueryClient();
      harness.pathname = wanted.split('?')[0]!;
      harness.segments = [owner];
      let deny!: (error: unknown) => void;
      harness.me.mockImplementation(
        () =>
          new Promise((_resolve, reject) => {
            deny = reject;
          }),
      );
      const view = mount(queryClient, owner, initial ?? wanted);
      try {
        if (initial) {
          act(() => window.history.replaceState(null, '', wanted));
        }
        expect(view.container.textContent).not.toContain('private-cabinet');
        // While auth is still pending, Expo replaced the requested path with
        // the first nested child, without creating a new browser entry.
        window.history.replaceState({ index: 3 }, '', normalized);
        harness.pathname = '/';
        view.render();
        if (traversed) {
          window.history.replaceState({ index: 2 }, '', traversed);
          window.dispatchEvent(
            new PopStateEvent('popstate', { state: { index: 2 } }),
          );
          view.render();
          window.history.replaceState({ index: 2 }, '', normalized);
          view.render();
        }

        await act(async () => {
          deny(
            new ApiClientError('Unauthorized', {
              kind: 'unauthorized',
              status: 401,
            }),
          );
        });
        for (let attempt = 0; attempt < 8; attempt += 1) {
          if (view.container.querySelector('[data-redirect]')) break;
          await flush();
        }
        const redirect = view.container.querySelector('[data-redirect]');
        expect(redirect?.getAttribute('data-redirect')).toBe('/login');
        expect(redirect?.getAttribute('data-redirect-to')).toBe(
          traversed ?? wanted,
        );
        expect(view.container.textContent).not.toContain('private-cabinet');
      } finally {
        view.unmount();
        queryClient.clear();
      }
    },
  );
});

describe('AuthProvider.logout', () => {
  it.each([
    {
      ownerSegment: '(seller)',
      pathname: '/cabinet',
      segments: ['(seller)', 'cabinet'],
    },
    {
      ownerSegment: '(account)',
      pathname: '/account/deals',
      segments: ['(account)', 'account', 'deals'],
    },
    {
      ownerSegment: '(admin)',
      pathname: '/admin/commerce',
      segments: ['(admin)', 'admin', 'commerce'],
    },
    {
      ownerSegment: 'verify-email',
      pathname: '/verify-email',
      segments: ['verify-email'],
    },
  ] satisfies Array<{
    ownerSegment: Owner;
    pathname: string;
    segments: string[];
  }>)(
    'does not redirect the incoming homepage from the stale $ownerSegment gate, but still requires login on a later visit',
    async ({ ownerSegment, pathname, segments }) => {
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      harness.pathname = pathname;
      harness.segments = segments;
      harness.me.mockResolvedValue({ user });
      harness.logout.mockResolvedValue(undefined);
      const view = mount(queryClient, ownerSegment);
      try {
        for (let attempt = 0; attempt < 8; attempt += 1) {
          if (view.container.textContent?.includes('private-cabinet')) break;
          await flush();
        }
        expect(view.container.textContent).toContain('private-cabinet');

        // The server must answer first, then the explicit logout callback runs
        // while the initiating screen still owns its session. Expo can expose
        // the new pathname with the old layout segments during the transition.
        let finish!: () => void;
        harness.logout.mockImplementation(
          () =>
            new Promise<void>((resolve) => {
              finish = resolve;
            }),
        );
        let sessionAtExit: unknown;
        const exit = vi.fn(() => {
          sessionAtExit = queryClient.getQueryData(authKeys.session);
          harness.pathname = '/';
          window.history.replaceState(null, '', '/');
        });
        const pending = logout?.(exit);
        expect(harness.logout).toHaveBeenCalledOnce();
        expect(exit).not.toHaveBeenCalled();
        await act(async () => {
          finish();
          await pending;
        });
        expect(exit).toHaveBeenCalledOnce();
        expect(sessionAtExit).toMatchObject({ id: user.id });
        view.render();
        await flush();
        expect(queryClient.getQueryData(authKeys.session)).toBeNull();
        expect(view.container.textContent).not.toContain('private-cabinet');
        expect(view.container.querySelector('[data-redirect]')).toBeNull();

        harness.pathname = pathname;
        window.history.replaceState(null, '', '/login');
        view.render();
        expect(view.container.querySelector('[data-redirect]')).toBeNull();
        // Chromium probe: before the nested Stack mounts, Expo reports '/'
        // even on a direct /admin browser URL. A denied layout must not depend
        // on its protected children to initialize the return destination.
        harness.pathname = '/';
        harness.segments = [ownerSegment];
        window.history.replaceState(
          null,
          '',
          pathname + '?source=back#content',
        );
        view.render();
        expect(
          view.container
            .querySelector('[data-redirect]')
            ?.getAttribute('data-redirect'),
        ).toBe('/login');
        expect(
          view.container
            .querySelector('[data-redirect]')
            ?.getAttribute('data-redirect-to'),
        ).toBe(
          ownerSegment === 'verify-email'
            ? '/'
            : pathname + '?source=back#content',
        );
        expect(view.container.textContent).not.toContain('private-cabinet');
      } finally {
        view.unmount();
        queryClient.clear();
      }
    },
  );

  it('clears the local session and private cache when server logout rejects, then the protected route requires login', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    harness.me.mockResolvedValue({ user });
    harness.logout.mockRejectedValue(new Error('offline'));
    const view = mount(queryClient);

    for (let attempt = 0; attempt < 8; attempt += 1) {
      if (view.container.textContent?.includes('private-cabinet')) break;
      await flush();
    }
    expect(view.container.textContent).toContain('private-cabinet');
    queryClient.setQueryData(['seller', 'profile'], { private: true });
    queryClient.setQueryData(['products', 'list'], { page: 1 });

    await act(async () => {
      await expect(logout?.()).rejects.toThrow('offline');
    });
    await flush();

    expect(queryClient.getQueryData(authKeys.session)).toBeNull();
    expect(queryClient.getQueryData(['seller', 'profile'])).toBeUndefined();
    expect(queryClient.getQueryData(['products', 'list'])).toEqual({ page: 1 });
    expect(view.container.textContent).not.toContain('private-cabinet');
    expect(
      view.container
        .querySelector('[data-redirect]')
        ?.getAttribute('data-redirect'),
    ).toBe('/login');
    expect(harness.logout).toHaveBeenCalledTimes(1);

    view.unmount();
    queryClient.clear();
  });
});
