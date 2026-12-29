import { useQuery, useQueryClient } from '@tanstack/react-query';

import { commerceKeys } from '../../lib/query-cache';
import {
  canUsePrivateCommerce,
  retireCommerceOnDeniedRead,
} from '../../lib/private-commerce-access';
import { usePrivateCacheEpoch } from '../../lib/use-private-cache-epoch';
import { useApiClient } from '../../providers/api-provider';
import { useAuth } from '../../providers/auth-provider';

const FOCUS_MS = 60_000;

export function useOrder(publicId: string) {
  const api = useApiClient();
  const auth = useAuth();
  const client = useQueryClient();
  const epoch = usePrivateCacheEpoch(client);
  const owns = () =>
    auth.isAuthenticated && canUsePrivateCommerce(client, epoch);
  return useQuery({
    queryKey: commerceKeys.order(publicId),
    queryFn: async ({ signal }) => {
      if (!owns()) throw Error('Session changed');
      try {
        const order = await api.commerce.getOrder(publicId, { signal });
        if (signal.aborted || !owns()) throw Error('Session changed');
        return order;
      } catch (error) {
        if (!signal.aborted) retireCommerceOnDeniedRead(client, epoch, error);
        throw error;
      }
    },
    enabled: owns() && publicId.length > 0,
    refetchInterval: FOCUS_MS,
  });
}
