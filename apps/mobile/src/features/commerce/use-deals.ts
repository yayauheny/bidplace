import { usePrivatePages } from '../../lib/use-private-pages';
import { commerceKeys } from '../../lib/query-cache';
import { useApiClient } from '../../providers/api-provider';
import { useAuth } from '../../providers/auth-provider';

function useOrderPages(
  role: 'buyer' | 'seller',
  state: 'open' | 'closed',
  enabled: boolean,
) {
  const api = useApiClient();
  const auth = useAuth();
  return usePrivatePages({
    queryKey: commerceKeys.orders(role, state),
    read: (cursor, signal) =>
      api.commerce.listOrders(
        { role, state, ...(cursor ? { cursor } : {}) },
        { signal },
      ),
    enabled: enabled && auth.isAuthenticated,
    refetchInterval: 60_000,
    retryTransientOnce: true,
  });
}
export function useDeals(role: 'buyer' | 'seller', enabled: boolean) {
  return {
    open: useOrderPages(role, 'open', enabled),
    closed: useOrderPages(role, 'closed', enabled),
  };
}
