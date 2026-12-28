import { useEffect, useRef, useState } from 'react';
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';

import type { SellerProfile } from '@bidplace/contracts';

import {
  canWritePrivateCache,
  currentAuthEpoch,
  invalidateWorkSurfaces,
} from '../../lib/query-cache';
import { usePrivateCacheEpoch } from '../../lib/use-private-cache-epoch';
import { useApiClient } from '../../providers/api-provider';
import {
  AUTHOR_CABINET_PAGE_SIZE,
  authorCabinetWorksFromPages,
} from '../sellers/author-cabinet-state';
import { isAuthorCabinetAvailable } from '../../hooks/use-seller-capability';
import { ownerWorkQueryKeys } from '../sellers/owner-work-query';

/**
 * Единый owner-контроллер кабинета: /cabinet и /account делят этот hook,
 * запрос не дублируется (один query key, дедупликация react-query).
 */
export function useAuthorCabinetWorks(status: SellerProfile['status'] | null) {
  const api = useApiClient();
  const queryClient = useQueryClient();
  const query = useInfiniteQuery({
    queryKey: ownerWorkQueryKeys.cabinet,
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const epoch = currentAuthEpoch(queryClient);
      const page = await api.portfolio.listCabinetWorks({
        page: pageParam,
        limit: AUTHOR_CABINET_PAGE_SIZE,
      });
      if (!canWritePrivateCache(queryClient, epoch)) {
        throw new Error('Private cache is closed');
      }
      return page;
    },
    getNextPageParam: (page) =>
      page.pagination.hasMore ? page.pagination.page + 1 : undefined,
    enabled: isAuthorCabinetAvailable(status),
  });
  return {
    ...query,
    works: authorCabinetWorksFromPages(query.data?.pages ?? []),
  };
}

export type CabinetVisibilityAction = 'hide' | 'restore';

/**
 * Операция видимости целиком принадлежает одному intent {workId, action}:
 * ошибка и retry не могут адресовать другую работу, чем подтверждает
 * пользователь. Начало нового intent сбрасывает ошибку предыдущего;
 * во время pending смена цели запрещена; поздний успех не закрывает
 * чужой confirm.
 */
export type CabinetVisibilityIntent = {
  workId: string;
  action: CabinetVisibilityAction;
  expectedVersion: number;
  title?: string;
};

function sameIntent(
  a: CabinetVisibilityIntent | null,
  b: CabinetVisibilityIntent | null,
) {
  return (
    a?.workId === b?.workId &&
    a?.action === b?.action &&
    a?.expectedVersion === b?.expectedVersion
  );
}

export function useAuthorCabinetVisibility() {
  const api = useApiClient();
  const queryClient = useQueryClient();
  const epoch = usePrivateCacheEpoch(queryClient);
  const [selection, setSelection] = useState<{
    intent: CabinetVisibilityIntent;
    epoch: number;
  } | null>(null);
  const intent = selection?.epoch === epoch ? selection.intent : null;
  const pending = useRef<number | null>(null);
  const [isPreparing, setPreparing] = useState(false);
  const [prepareError, setPrepareError] = useState<unknown>(null);
  const mutation = useMutation({
    mutationFn: ({
      intent: { workId, action, expectedVersion },
      epoch,
    }: {
      intent: CabinetVisibilityIntent;
      epoch: number;
    }) => {
      if (!canWritePrivateCache(queryClient, epoch))
        throw new Error('Private cache is closed');
      return action === 'restore'
        ? api.portfolio.unhideWork(workId, expectedVersion)
        : api.portfolio.hideWork(workId, expectedVersion);
    },
    onSuccess: (_data, vars) => {
      if (!canWritePrivateCache(queryClient, vars.epoch)) return;
      setSelection((current) =>
        current?.epoch === vars.epoch && sameIntent(current.intent, vars.intent)
          ? null
          : current,
      );
      void invalidateWorkSurfaces(queryClient);
    },
    onSettled: (_data, _error, vars) => {
      if (pending.current === vars.epoch) pending.current = null;
    },
  });
  const reset = mutation.reset;
  useEffect(() => {
    // Session replacement owns the new confirmation state. Late completions cannot repopulate it.
    pending.current = null;
    setSelection(null);
    setPreparing(false);
    setPrepareError(null);
    reset();
  }, [epoch, reset]);

  function begin(next: CabinetVisibilityIntent) {
    if (!canWritePrivateCache(queryClient, epoch) || pending.current !== null)
      return false;
    if (!sameIntent(intent, next)) reset();
    setPrepareError(null);
    setSelection({ intent: next, epoch });
    return true;
  }
  // Public cards carry no private CAS version. Resolve it once, while owning
  // the same intent lock as confirmation; never open a dialog for a later click.
  async function prepareHide(workId: string) {
    if (
      !canWritePrivateCache(queryClient, epoch) ||
      pending.current !== null ||
      intent
    )
      return false;
    pending.current = epoch;
    setPreparing(true);
    setPrepareError(null);
    reset();
    try {
      const { product } = await api.sellers.getProduct(workId);
      if (!canWritePrivateCache(queryClient, epoch)) return false;
      if (product.id !== workId) throw new Error('Unexpected work');
      setSelection({
        epoch,
        intent: {
          workId,
          action: 'hide',
          expectedVersion: product.contentVersion,
          title: product.title ?? undefined,
        },
      });
      return true;
    } catch (error) {
      if (canWritePrivateCache(queryClient, epoch)) setPrepareError(error);
      return false;
    } finally {
      if (pending.current === epoch) {
        pending.current = null;
        setPreparing(false);
      }
    }
  }
  function cancel() {
    if (pending.current !== null) return;
    reset();
    setPrepareError(null);
    setSelection(null);
  }
  function execute(next: CabinetVisibilityIntent) {
    if (!canWritePrivateCache(queryClient, epoch) || pending.current !== null)
      return;
    pending.current = epoch;
    mutation.mutate({ intent: next, epoch });
  }
  function restore(workId: string, expectedVersion: number) {
    const next: CabinetVisibilityIntent = {
      workId,
      action: 'restore',
      expectedVersion,
    };
    if (begin(next)) execute(next);
  }
  const confirm = () => {
    if (intent) execute(intent);
  };
  return {
    intent,
    begin,
    prepareHide,
    isPreparing,
    prepareError,
    cancel,
    restore,
    confirm,
    retry: confirm,
    mutation,
  };
}
