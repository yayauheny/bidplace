import { ApiClientError } from '@bidplace/api-client';
import {
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
  type QueryKey,
} from '@tanstack/react-query';
import {
  canUsePrivateCommerce,
  retireCommerceOnDeniedRead,
} from './private-commerce-access';
import { usePrivateCacheEpoch } from './use-private-cache-epoch';

function transientReadError(error: unknown) {
  return (
    error instanceof ApiClientError &&
    (error.kind === 'network' ||
      (error.status >= 500 && error.kind === 'server'))
  );
}

export function usePrivatePages<Page extends { nextCursor: string | null }>({
  queryKey,
  read,
  enabled = true,
  allowed,
  refetchInterval,
  retryTransientOnce = false,
}: {
  queryKey: QueryKey;
  read: (cursor: string | null, signal: AbortSignal) => Promise<Page>;
  enabled?: boolean;
  allowed?: () => boolean;
  refetchInterval?: number;
  retryTransientOnce?: boolean;
}) {
  const client = useQueryClient();
  const epoch = usePrivateCacheEpoch(client);
  const owns = () =>
    enabled && canUsePrivateCommerce(client, epoch) && (allowed?.() ?? true);
  const query = useInfiniteQuery({
    queryKey,
    initialPageParam: null as string | null,
    enabled: owns(),
    retry: (count, error) =>
      retryTransientOnce && count < 1 && transientReadError(error),
    refetchInterval,
    queryFn: async ({ pageParam, signal }) => {
      if (!owns()) throw Error('Session changed');
      try {
        const page = await read(pageParam, signal);
        if (!owns() || signal.aborted) throw Error('Session changed');
        return page;
      } catch (error) {
        // An authoritative rejection must not resurface old rows on the next offline retry.
        if (
          !signal.aborted &&
          owns() &&
          !transientReadError(error) &&
          !retireCommerceOnDeniedRead(client, epoch, error)
        ) {
          client.setQueryData<InfiniteData<Page>>(queryKey, (old) =>
            old ? { pages: [], pageParams: [] } : undefined,
          );
        }
        throw error;
      }
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const pages =
    owns() && (!query.isError || transientReadError(query.error))
      ? query.data?.pages
      : undefined;
  return {
    isError: query.isError,
    isFetching: query.isFetching,
    isPending: query.isPending,
    hasNextPage: query.hasNextPage,
    fetchNextPage: query.fetchNextPage,
    pages,
    retryList:
      query.isFetchNextPageError && query.hasNextPage && pages?.length
        ? query.fetchNextPage
        : query.refetch,
  };
}
