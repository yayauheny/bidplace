import { useCallback, useEffect, useRef, useState } from 'react';
import type { LegalDocumentsResponse } from '@bidplace/contracts';

import { useApiClient } from '../../providers/api-provider';

type LegalRead =
  | { status: 'idle' | 'pending' | 'failed'; documents: null }
  | { status: 'ready'; documents: LegalDocumentsResponse };

/** Read on demand for login, or once the registration route is ready.
 * A failed read waits for an explicit retry. An interrupted read may restart.
 */
export function useAuthLegalDocuments(prefetch = false) {
  const api = useApiClient();
  const [read, setRead] = useState<LegalRead>({
    status: 'idle',
    documents: null,
  });
  const active = useRef<AbortController | null>(null);
  const attempted = useRef(false);

  useEffect(
    () => () => {
      if (!active.current) return;
      active.current.abort();
      active.current = null;
      attempted.current = false;
    },
    [],
  );

  const reload = useCallback(async () => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    attempted.current = true;
    setRead({ status: 'pending', documents: null });
    try {
      const documents = await api.auth.getLegalDocuments({
        signal: controller.signal,
      });
      if (!controller.signal.aborted) setRead({ status: 'ready', documents });
    } catch {
      if (!controller.signal.aborted)
        setRead({ status: 'failed', documents: null });
    } finally {
      if (active.current === controller) active.current = null;
    }
  }, [api]);

  useEffect(() => {
    if (prefetch && !attempted.current) void reload();
  }, [prefetch, reload]);

  return { ...read, reload };
}
