import { View } from 'react-native';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { designTokens } from '@bidplace/design-tokens';
import { AppText, SecondaryButton, TextButton } from '../../components/ui';
import { adminKeys } from '../../lib/query-cache';
import { useApiClient } from '../../providers/api-provider';
import { ownsAdminSession } from './admin-session';

export function AdminReviewOrders({
  epoch,
  selectOrder,
}: {
  epoch: number;
  selectOrder: (id: string) => void;
}) {
  const client = useQueryClient(),
    api = useApiClient();
  const review = useInfiniteQuery({
    queryKey: adminKeys.commerce('review-orders'),
    initialPageParam: null as string | null,
    retry: false,
    queryFn: async ({ pageParam, signal }) => {
      if (!ownsAdminSession(client, epoch))
        throw Error('Admin session changed');
      const result = await api.commerce.listReviewOrders(
        { limit: 20, ...(pageParam ? { cursor: pageParam } : {}) },
        { signal },
      );
      if (!ownsAdminSession(client, epoch))
        throw Error('Admin session changed');
      return result;
    },
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const rows = review.isError
    ? []
    : (review.data?.pages.flatMap((page) => page.orders) ?? []);
  return (
    <View style={{ gap: designTokens.space.x2 }}>
      <AppText role="label">Сделки на ручной проверке</AppText>
      {review.isError ? (
        <>
          <AppText role="body">
            Не удалось загрузить сделки на проверке.
          </AppText>
          <TextButton
            label="Повторить загрузку сделок"
            onPress={() => void review.refetch()}
          />
        </>
      ) : review.isPending ? (
        <AppText role="body">Загрузка сделок…</AppText>
      ) : rows.length === 0 ? (
        <AppText role="body">Нет сделок на проверке.</AppText>
      ) : null}
      {rows.map((order) => (
        <TextButton
          key={order.publicId}
          label={order.workTitle + ' · ' + order.publicId}
          onPress={() => selectOrder(order.publicId)}
        />
      ))}
      {!review.isError && review.hasNextPage ? (
        <SecondaryButton
          label="Ещё сделки на проверке"
          disabled={review.isFetchingNextPage}
          onPress={() => void review.fetchNextPage()}
        />
      ) : null}
    </View>
  );
}
