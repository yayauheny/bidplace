import type { QueryClient } from '@tanstack/react-query';
import type { User } from '@bidplace/contracts';
import { authKeys, canWritePrivateCache } from '../../lib/query-cache';
import {
  privateAdminAccessBlocked,
  privateCommerceAccessBlocked,
} from '../../lib/private-commerce-access';

// Read the installed account, not an auth-context value from a previous render.
export function ownsAdminSession(client: QueryClient, epoch: number) {
  const user = client.getQueryData<User>(authKeys.session);
  return (
    canWritePrivateCache(client, epoch) &&
    !privateAdminAccessBlocked(client) &&
    user?.role === 'admin' &&
    user.status === 'active'
  );
}

export function ownsCommerceAdminSession(client: QueryClient, epoch: number) {
  return (
    ownsAdminSession(client, epoch) && !privateCommerceAccessBlocked(client)
  );
}
