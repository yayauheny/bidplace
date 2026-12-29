import {
  Redirect,
  useGlobalSearchParams,
  usePathname,
  useSegments,
  type Href,
} from 'expo-router';
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import { logInfrastructureError } from '../../errors';
import {
  getBrowserLocation,
  subscribeBrowserLocation,
} from '../../lib/browser-history-guard';
import { AppShell } from '../layout';
import { InfrastructurePageStatus } from './InfrastructurePageStatus';
import { useAuth } from '../../providers/auth-provider';
import {
  getRouteSearchRedirect,
  getSafeRedirect,
} from '../../features/auth/auth-redirect';
import { resolveProtectedRouteAccess } from '../../features/auth/author-email-verification';

type ProtectedRouteProps = {
  children: ReactNode;
  ownerSegment: '(seller)' | '(account)' | '(admin)' | 'verify-email';
  requireAdmin?: boolean;
  requireVerifiedEmail?: boolean;
};

function ownsPath(
  owner: ProtectedRouteProps['ownerSegment'],
  pathname: string,
) {
  const path = pathname.replace(/\/+$/, '') || '/';
  switch (owner) {
    case '(seller)':
      return (
        path === '/cabinet' ||
        path === '/profile' ||
        path.startsWith('/products/')
      );
    case '(account)':
      return path === '/account' || path.startsWith('/account/');
    case '(admin)':
      return path === '/admin' || path.startsWith('/admin/');
    case 'verify-email':
      return path === '/verify-email';
  }
}

type BrowserTarget = { href: string; index: number | null };

function currentBrowserTarget(
  owner: ProtectedRouteProps['ownerSegment'],
  location: URL | Location | null,
): BrowserTarget | null {
  if (!location || !ownsPath(owner, location.pathname)) return null;
  const state = window.history.state as { index?: unknown } | null;
  const index = state?.index;
  return {
    href: location.pathname + location.search + location.hash,
    index:
      typeof index === 'number' && Number.isSafeInteger(index) ? index : null,
  };
}

export function ProtectedRoute({
  children,
  ownerSegment,
  requireAdmin = false,
  requireVerifiedEmail = false,
}: ProtectedRouteProps) {
  const auth = useAuth();
  const pathname = usePathname();
  const params = useGlobalSearchParams();
  const segments = useSegments();
  const [refreshing, setRefreshing] = useState(false);
  // A protected nested Stack cannot mount until auth is resolved. Expo may
  // replace the requested deep link with its default child while /auth/me is
  // pending. Keep the requested URL for this layout and history entry only.
  const browserHref = useSyncExternalStore(
    subscribeBrowserLocation,
    getBrowserLocation,
    () => null,
  );
  const browserTarget = currentBrowserTarget(
    ownerSegment,
    browserHref ? new URL(browserHref) : null,
  );
  const requested = useRef(browserTarget);
  if (!browserTarget || !requested.current) {
    requested.current = browserTarget;
  } else {
    // Expo's bootstrap replace preserves the history guard's entry index.
    // A user navigation to another entry must not inherit the old target.
    if (requested.current.index === null) {
      requested.current.index = browserTarget.index;
    } else if (
      browserTarget.index !== null &&
      browserTarget.index !== requested.current.index
    ) {
      requested.current = browserTarget;
    }
  }
  useEffect(() => {
    if (!getBrowserLocation()) return;
    const onTraversal = () => {
      if (requested.current)
        requested.current = currentBrowserTarget(ownerSegment, window.location);
    };
    window.addEventListener('popstate', onTraversal);
    return () => window.removeEventListener('popstate', onTraversal);
  }, [ownerSegment]);
  const pageStatus =
    !auth.ready || refreshing
      ? 'loading'
      : auth.status === 'error'
        ? 'error'
        : null;

  if (pageStatus) {
    return (
      <AppShell>
        <InfrastructurePageStatus
          status={pageStatus}
          onRetry={() => {
            setRefreshing(true);
            void auth.refreshSession().then(
              () => {
                setRefreshing(false);
              },
              (error: unknown) => {
                logInfrastructureError(error, 'protected-route');
                setRefreshing(false);
              },
            );
          }}
        />
      </AppShell>
    );
  }

  const redirectTo = browserTarget
    ? getSafeRedirect(requested.current?.href ?? browserTarget.href)
    : getRouteSearchRedirect(pathname, segments, params);
  const access = resolveProtectedRouteAccess({
    isAuthenticated: auth.isAuthenticated,
    emailVerifiedAt: auth.user?.emailVerifiedAt,
    requireVerifiedEmail,
  });

  const adminDenied = requireAdmin && !auth.canModerate;
  // A stale outgoing layout must not redirect a different browser page.
  // Native continues to use Expo's focus-aware Redirect.
  if ((access !== 'allow' || adminDenied) && browserHref && !browserTarget)
    return null;

  if (access === 'login') {
    return <Redirect href={{ pathname: '/login', params: { redirectTo } }} />;
  }

  if (access === 'verify-email') {
    return (
      <Redirect
        href={
          `/verify-email?redirectTo=${encodeURIComponent(redirectTo)}` as Href
        }
      />
    );
  }

  if (adminDenied) {
    return <Redirect href="/" />;
  }

  // Authorization succeeded; future sign-out/session-expiry must use the
  // current page, never the first requested destination.
  requested.current = null;
  return children;
}
