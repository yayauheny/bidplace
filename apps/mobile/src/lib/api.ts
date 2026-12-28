import { createApiClient } from '@bidplace/api-client';

import { getApiUrl } from './environment';

export function createMobileApiClient(sessionBinding?: string) {
  return createApiClient({
    baseUrl: getApiUrl(),
    credentials: 'include',
    ...(sessionBinding ? { sessionBinding } : {}),
  });
}
