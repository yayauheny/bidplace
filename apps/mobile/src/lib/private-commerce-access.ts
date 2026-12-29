import { ApiClientError } from '@bidplace/api-client';
import type { User } from '@bidplace/contracts';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import {
  advanceAuthEpoch,
  canWritePrivateCache,
  currentAuthEpoch,
} from './query-cache';

// Auth-scoped and retired with the installed account. A commerce list 403 may
// be the shared verified-email guard, not just a missing admin role.
const accessKey = ['user', 'commerce-access'] as const;

export function privateCommerceAccessBlocked(client: QueryClient) {
  return client.getQueryData<boolean>(accessKey) === true;
}

export function canUsePrivateCommerce(client: QueryClient, epoch?: number) {
  return (
    canWritePrivateCache(client, epoch) && !privateCommerceAccessBlocked(client)
  );
}

function isCommercePrivateKey(queryKey: QueryKey) {
  return (
    queryKey[0] === 'admin' ||
    (queryKey[0] === 'user' &&
      (queryKey[1] === 'orders' || queryKey[1] === 'order'))
  );
}

export function retireCommerceOnDeniedRead(
  client: QueryClient,
  epoch: number,
  error: unknown,
) {
  if (
    !(error instanceof ApiClientError) ||
    error.status !== 403 ||
    !canUsePrivateCommerce(client, epoch)
  )
    return false;

  client.setQueryDefaults(accessKey, { gcTime: Infinity });
  client.setQueryData(accessKey, true);
  const predicate = (query: { queryKey: QueryKey }) =>
    isCommercePrivateKey(query.queryKey);
  void client.cancelQueries({ predicate });
  client.removeQueries({ predicate });
  advanceAuthEpoch(client);
  return true;
}

export async function recheckPrivateCommerceAccess(
  client: QueryClient,
  refreshSession: () => Promise<User | null>,
) {
  if (!privateCommerceAccessBlocked(client)) return true;
  const epoch = currentAuthEpoch(client);
  const user = await refreshSession();
  if (!user?.emailVerifiedAt || !canWritePrivateCache(client, epoch))
    return false;
  // A fresh actor can enter again, but all lists/details must be read anew.
  client.setQueryData(accessKey, false);
  advanceAuthEpoch(client);
  return true;
}
