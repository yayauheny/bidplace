import { useInfiniteQuery } from '@tanstack/react-query';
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
  return useInfiniteQuery({
    queryKey: commerceKeys.orders(role, state),
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) =>
      api.commerce.listOrders(
        { role, state, ...(pageParam ? { cursor: pageParam } : {}) },
        { signal },
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: enabled && auth.isAuthenticated,
    refetchInterval: 60_000,
  });
}
export function useDeals(role: 'buyer' | 'seller', enabled: boolean) {
  return {
    open: useOrderPages(role, 'open', enabled),
    closed: useOrderPages(role, 'closed', enabled),
  };
}
