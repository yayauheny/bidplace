import { useQuery } from '@tanstack/react-query';
import { useApiClient } from '../../providers/api-provider';
/** Modes are server capabilities, not build-time UI switches. A failed refresh fails closed. */
export function useTradeAvailability(enabled = true) {
  const api = useApiClient();
  const query = useQuery({
    queryKey: ['trade-availability'],
    queryFn: ({ signal }) => api.commerce.getAvailability({ signal }),
    enabled,
    staleTime: 15_000,
    refetchInterval: 60_000,
    retry: false,
  });
  return {
    modes: query.isError ? undefined : query.data,
    loading: query.isPending,
  };
}
