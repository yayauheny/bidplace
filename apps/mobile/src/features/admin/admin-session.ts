import type { QueryClient } from '@tanstack/react-query';
import type { User } from '@bidplace/contracts';
import { authKeys } from '../../lib/query-cache';
import { canUsePrivateCommerce } from '../../lib/private-commerce-access';

// Read the installed account, not an auth-context value from a previous render.
export function ownsAdminSession(client: QueryClient, epoch: number) {
  const user = client.getQueryData<User>(authKeys.session);
  return (
    canUsePrivateCommerce(client, epoch) &&
    user?.role === 'admin' &&
    user.status === 'active'
  );
}
