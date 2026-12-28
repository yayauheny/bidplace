import { useInfiniteQuery } from '@tanstack/react-query';

import { portfolioKeys } from '../../lib/query-cache';
import { retryTransientPublicQuery } from '../../lib/query-retry';
import { useApiClient } from '../../providers/api-provider';
import {
  nextCatalogPage,
  uniqueCatalogItems,
} from '../discovery/catalog-pagination';
import {
  toPortfolioWorksListQuery,
  WORKS_PAGE_SIZE,
  type PortfolioWorksRouteState,
} from './portfolio-works-query';

export function usePortfolioWorks(state: PortfolioWorksRouteState) {
  const api = useApiClient();
  const listQuery = {
    ...toPortfolioWorksListQuery(state),
    limit: WORKS_PAGE_SIZE,
  };
  const query = useInfiniteQuery({
    queryKey: portfolioKeys.works(listQuery),
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      api.portfolio.listWorks({ ...listQuery, page: pageParam }, { signal }),
    getNextPageParam: (page) => nextCatalogPage(page.pagination),
    enabled: true,
    retry: retryTransientPublicQuery,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchInterval: 60_000,
  });
  const items = uniqueCatalogItems(
    query.data?.pages.flatMap((page) => page.works) ?? [],
    (item) => item.work.id,
  );
  return { ...query, items, listQuery };
}
