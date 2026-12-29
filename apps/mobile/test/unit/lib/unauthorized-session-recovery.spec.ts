import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { ApiClientError } from '@bidplace/api-client';
import { ApiErrorCode } from '@bidplace/contracts';
import { describe, expect, it } from 'vitest';

import { authKeys, captureDraftWriteLease } from '../../../src/lib/query-cache';
import { createUnauthorizedSessionRecovery } from '../../../src/lib/unauthorized-session-recovery';

function apiError(kind: 'unauthorized' | 'forbidden' | 'network') {
  return new ApiClientError(kind, {
    kind,
    status: kind === 'unauthorized' ? 401 : kind === 'forbidden' ? 403 : 0,
    code: kind === 'unauthorized' ? ApiErrorCode.UNAUTHORIZED : null,
  });
}

function createClientWithProtectedData() {
  const queryClient = new QueryClient();
  queryClient.setQueryData(authKeys.session, { id: 'user-1' });
  queryClient.setQueryData(['seller', 'products'], [{ id: 'product-1' }]);
  queryClient.setQueryData(['admin', 'users'], [{ id: 'user-1' }]);
  queryClient.setQueryData(['products', 'list'], { page: 1 });
  return queryClient;
}

describe('unauthorized session recovery', () => {
  it('converges concurrent unauthorized query and mutation failures to one anonymous state', async () => {
    const queryClient = createClientWithProtectedData();
    const recover = createUnauthorizedSessionRecovery(queryClient);
    const unauthorized = apiError('unauthorized');

    const queryRecovery = recover(unauthorized);
    const mutationRecovery = recover(unauthorized);

    expect(queryRecovery).toBe(mutationRecovery);
    await queryRecovery;

    expect(queryClient.getQueryData(authKeys.session)).toBeNull();
    expect(queryClient.getQueryData(['seller', 'products'])).toBeUndefined();
    expect(queryClient.getQueryData(['admin', 'users'])).toBeUndefined();
    expect(queryClient.getQueryData(['products', 'list'])).toEqual({ page: 1 });
  });

  it('does not retire a newer same-user session for an obsolete request', async () => {
    const queryClient = createClientWithProtectedData();
    queryClient.setQueryData(authKeys.session, { id: 'user-1', sessionBinding: 'new-binding' });
    const recover = createUnauthorizedSessionRecovery(queryClient);
    const obsolete = new ApiClientError('Session changed', {
      kind: 'unauthorized', status: 401, code: ApiErrorCode.SESSION_CHANGED,
      requestSessionBinding: 'old-binding',
    });
    expect(recover(obsolete)).toBeNull();
    expect(queryClient.getQueryData(authKeys.session)).toEqual({ id: 'user-1', sessionBinding: 'new-binding' });
    expect(queryClient.getQueryData(['seller', 'products'])).toEqual([{ id: 'product-1' }]);
  });
  it('issues a fresh local draft lease only for the session rediscovered after a current mismatch', async () => {
    const queryClient = createClientWithProtectedData();
    queryClient.setQueryData(authKeys.session, { id: 'user-1', sessionBinding: 'old-binding' });
    const previousLease = captureDraftWriteLease(queryClient);
    const observer = new QueryObserver(queryClient, {
      queryKey: authKeys.session, staleTime: Infinity,
      queryFn: async () => ({ id: 'user-2', sessionBinding: 'new-binding' }),
    });
    const stop = observer.subscribe(() => undefined);
    const recover = createUnauthorizedSessionRecovery(queryClient);
    await recover(new ApiClientError('Session changed', {
      kind: 'unauthorized', status: 401, code: ApiErrorCode.SESSION_CHANGED,
      requestSessionBinding: 'old-binding',
    }));
    expect(queryClient.getQueryData(authKeys.session)).toEqual({ id: 'user-2', sessionBinding: 'new-binding' });
    expect(captureDraftWriteLease(queryClient)).not.toBeNull();
    expect(captureDraftWriteLease(queryClient)).not.toBe(previousLease);
    stop();
    queryClient.clear();
  });
  it.each(['forbidden', 'network'] as const)(
    'does not clear an authenticated session for %s',
    async (kind) => {
      const queryClient = createClientWithProtectedData();
      const recover = createUnauthorizedSessionRecovery(queryClient);

      expect(recover(apiError(kind))).toBeNull();
      expect(queryClient.getQueryData(authKeys.session)).toEqual({
        id: 'user-1',
      });
      expect(queryClient.getQueryData(['seller', 'products'])).toEqual([
        { id: 'product-1' },
      ]);
    },
  );
});
