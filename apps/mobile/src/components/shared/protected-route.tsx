import {
  Redirect,
  useGlobalSearchParams,
  usePathname,
  useSegments,
  type Href,
} from 'expo-router';
import { useState, type ReactNode } from 'react';

import { logInfrastructureError } from '../../errors';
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

  // The protected layout itself owns the nested Stack. Expo can report '/'
  // until that Stack mounts, even on a direct /admin browser visit.
  const browserLocation =
    typeof window !== 'undefined' &&
    typeof window.history?.replaceState === 'function' &&
    typeof window.location?.pathname === 'string'
      ? window.location
      : null;
  const redirectTo = browserLocation
    ? getSafeRedirect(
        browserLocation.pathname +
          browserLocation.search +
          browserLocation.hash,
      )
    : getRouteSearchRedirect(pathname, segments, params);
  const access = resolveProtectedRouteAccess({
    isAuthenticated: auth.isAuthenticated,
    emailVerifiedAt: auth.user?.emailVerifiedAt,
    requireVerifiedEmail,
  });

  const adminDenied = requireAdmin && !auth.canModerate;
  // A stale outgoing layout must not redirect a different browser page.
  // Native continues to use Expo's focus-aware Redirect.
  if (
    (access !== 'allow' || adminDenied) &&
    browserLocation &&
    !ownsPath(ownerSegment, browserLocation.pathname)
  )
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

  return children;
}
