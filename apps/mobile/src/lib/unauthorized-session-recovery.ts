import { ApiClientError } from '@bidplace/api-client';
import { ApiErrorCode } from '@bidplace/contracts';
import type { QueryClient } from '@tanstack/react-query';

import { shouldClearSessionForError } from '../errors';
import { authKeys, clearAuthenticatedSession, currentAuthEpoch, installedSessionBinding, issueDraftWriteLease } from './query-cache';

export function createUnauthorizedSessionRecovery(queryClient: QueryClient) {
  let recovery: Promise<void> | null = null;

  return (error: unknown): Promise<void> | null => {
    if (!shouldClearSessionForError(error)) {
      return null;
    }

    if (error instanceof ApiClientError && error.requestSessionBinding !== undefined &&
        error.requestSessionBinding !== installedSessionBinding(queryClient)) return null;

    if (!recovery) {
      const retired = currentAuthEpoch(queryClient) + 2;
      recovery = clearAuthenticatedSession(queryClient).then(async () => {
        if (error instanceof ApiClientError && error.code === ApiErrorCode.SESSION_CHANGED &&
            currentAuthEpoch(queryClient) === retired && queryClient.getQueryData(authKeys.session) == null) {
          await queryClient.refetchQueries({ queryKey: authKeys.session, exact: true, type: 'active' });
          if (currentAuthEpoch(queryClient) === retired && installedSessionBinding(queryClient))
            issueDraftWriteLease(queryClient);
        }
      }).finally(() => {
        recovery = null;
      });
    }

    return recovery;
  };
}
