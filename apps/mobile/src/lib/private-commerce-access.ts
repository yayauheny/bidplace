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
type AccessState = 'role-unknown' | 'email-unverified' | 'open';

export function privateCommerceAccessBlocked(client: QueryClient) {
  const access = client.getQueryData<AccessState>(accessKey);
  return access === 'role-unknown' || access === 'email-unverified';
}

export function privateAdminAccessBlocked(client: QueryClient) {
  return client.getQueryData<AccessState>(accessKey) === 'role-unknown';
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
  client.setQueryData<AccessState>(accessKey, 'role-unknown');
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
  if (!user || !canWritePrivateCache(client, epoch)) return false;
  // A fresh role is sufficient for ordinary moderation; commerce still
  // requires verified email. Retired data must be read anew in either case.
  const next = user.emailVerifiedAt ? 'open' : 'email-unverified';
  if (client.getQueryData<AccessState>(accessKey) !== next) {
    client.setQueryData<AccessState>(accessKey, next);
    advanceAuthEpoch(client);
  }
  return next === 'open';
}
