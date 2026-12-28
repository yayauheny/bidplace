import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

import type { ApiClient } from '@bidplace/api-client';

import { createMobileApiClient } from '../lib/api';
import { SessionBindingContext } from './session-binding-context';

const ApiContext = createContext<ApiClient | null>(null);

export function ApiProvider({ children }: { children: ReactNode }) {
  const [client] = useState(() => createMobileApiClient());

  return <ApiContext.Provider value={client}>{children}</ApiContext.Provider>;
}

export function useApiClient(): ApiClient {
  const context = useContext(ApiContext);
  const binding = useContext(SessionBindingContext);
  const client = useMemo(() => binding ? createMobileApiClient(binding) : context, [binding, context]);

  if (!client) {
    throw new Error('useApiClient must be used within ApiProvider');
  }

  return client;
}
