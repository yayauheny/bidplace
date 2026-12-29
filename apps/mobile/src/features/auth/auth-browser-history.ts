import {
  authNavigationDismissal,
  authRouteFromLocation,
} from './auth-dismissal';

import {
  clearBrowserHistoryGuard,
  ensureBrowserHistoryGuard,
  publishBrowserHistoryGuard,
} from '../../lib/browser-history-guard';

export type AuthHistoryLive = {
  id: string;
  dirty: boolean;
  busy: boolean;
  protectEnteredData: boolean;
  released: () => boolean;
  completed: () => boolean;
  confirm: () => void;
  rememberLeave: (path: string, traversal: { delta: number }) => void;
};

export function publishAuthHistory(next: AuthHistoryLive) {
  publishBrowserHistoryGuard('auth', {
    id: next.id,
    intercept(path, delta) {
      if (next.released() || next.completed()) return null;
      const decision = authNavigationDismissal({
        dirty: next.dirty,
        busy: next.busy,
        protectEnteredData: next.protectEnteredData,
        targetRoute: authRouteFromLocation(path),
        released: false,
      });
      if (decision === 'allow') return null;
      next.rememberLeave(path, { delta });
      return decision === 'confirm' ? { onRestoring: next.confirm } : {};
    },
  });
}

export function clearAuthHistory(id: string) {
  clearBrowserHistoryGuard('auth', id);
}

export const ensureAuthBrowserHistory = ensureBrowserHistoryGuard;
