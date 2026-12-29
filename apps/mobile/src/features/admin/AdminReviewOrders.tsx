import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { designTokens } from '@bidplace/design-tokens';
import { AppText, SecondaryButton, TextButton } from '../../components/ui';
import { usePrivatePages } from '../../lib/use-private-pages';
import { adminKeys } from '../../lib/query-cache';
import { useApiClient } from '../../providers/api-provider';
import { ownsCommerceAdminSession } from './admin-session';

export function AdminReviewOrders({
  epoch,
  selectOrder,
}: {
  epoch: number;
  selectOrder: (id: string) => void;
}) {
  const client = useQueryClient(),
    api = useApiClient();
  const review = usePrivatePages({
    queryKey: adminKeys.commerce('review-orders'),
    allowed: () => ownsCommerceAdminSession(client, epoch),
    read: (cursor, signal) =>
      api.commerce.listReviewOrders(
        { limit: 20, ...(cursor ? { cursor } : {}) },
        { signal },
      ),
  });
  const rows = review.pages?.flatMap((page) => page.orders) ?? [];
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
            disabled={review.isFetching}
            onPress={() => void review.retryList()}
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
          disabled={review.isFetching}
          onPress={() => void review.fetchNextPage()}
        />
      ) : null}
    </View>
  );
}
