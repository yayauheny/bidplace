import { useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type OrderDetail,
  ORDER_FAIL_REASONS,
  FAULT_SIDES,
} from '@bidplace/contracts';
import { designTokens } from '@bidplace/design-tokens';
import { AppText, SecondaryButton, TextButton } from '../../components/ui';
import {
  adminKeys,
  commerceKeys,
  invalidateWorkSurfaces,
} from '../../lib/query-cache';
import { useApiClient } from '../../providers/api-provider';
import { formatMoney } from '../../lib/money';
import { orderStatusLabel } from '../commerce/order-view';
import { AdminReasonAction } from './AdminReasonAction';
import { ownsCommerceAdminSession } from './admin-session';
import { retireCommerceOnDeniedRead } from '../../lib/private-commerce-access';

const labels: Record<(typeof ORDER_FAIL_REASONS)[number], string> = {
  BUYER_REFUSED: 'Покупатель отказался',
  BUYER_NO_CONTACT: 'Покупатель не вышел на связь',
  BUYER_INVALID_CONTACTS: 'Неверные контакты покупателя',
  SELLER_REFUSED: 'Автор отказался',
  ADMIN_CANCELLED: 'Отмена администратором',
};
const sides = { BUYER: 'Покупатель', SELLER: 'Автор', NONE: 'Никто' } as const;

export function AdminOrderCorrection({
  id,
  epoch,
}: {
  id: string;
  epoch: number;
}) {
  const client = useQueryClient(),
    api = useApiClient(),
    key = adminKeys.commerce('order:' + id);
  const order = useQuery({
    queryKey: key,
    retry: false,
    enabled: ownsCommerceAdminSession(client, epoch),
    queryFn: async ({ signal }) => {
      if (!ownsCommerceAdminSession(client, epoch))
        throw Error('Admin session changed');
      try {
        const result = await api.commerce.getOrder(id, { signal });
        if (signal.aborted || !ownsCommerceAdminSession(client, epoch))
          throw Error('Admin session changed');
        return result;
      } catch (error) {
        if (!signal.aborted) retireCommerceOnDeniedRead(client, epoch, error);
        throw error;
      }
    },
  });
  const [failure, setFailure] =
    useState<(typeof ORDER_FAIL_REASONS)[number]>('ADMIN_CANCELLED');
  const [fault, setFault] = useState<(typeof FAULT_SIDES)[number] | null>(null);
  const [showFailed, setShowFailed] = useState(false);
  const row = order.data;
  if (order.isPending || order.isFetching)
    return <AppText role="body">Загрузка сделки…</AppText>;
  if (
    order.isError ||
    !order.isFetchedAfterMount ||
    row?.role !== 'admin' ||
    row.publicId !== id
  )
    return (
      <>
        <AppText role="body">Сделка недоступна.</AppText>
        <TextButton
          label="Проверить ещё раз"
          onPress={() => void order.refetch()}
        />
      </>
    );
  const expected = {
    expectedStatus: row.status,
    ...(row.status === 'FAILED' && row.failReason
      ? {
          expectedFailure: { reason: row.failReason, faultSide: row.faultSide },
        }
      : {}),
  };
  const observedKey = [
    row.publicId,
    row.status,
    row.failReason,
    row.faultSide,
  ].join(':');
  const target = `${row.workTitle} · сделка ${id} · ${orderStatusLabel(row)}`;
  function isCurrent() {
    const state = client.getQueryState<OrderDetail>(key),
      latest = state?.data;
    return (
      state?.status === 'success' &&
      state.fetchStatus === 'idle' &&
      latest?.publicId === id &&
      latest.role === 'admin' &&
      latest.status === row?.status &&
      latest.failReason === row.failReason &&
      latest.faultSide === row.faultSide
    );
  }
  function refresh() {
    return Promise.all([
      client.invalidateQueries({ queryKey: key }),
      client.invalidateQueries({
        queryKey: adminKeys.commerce('review-orders'),
      }),
      invalidateWorkSurfaces(client, { publicId: row?.workPublicId }),
      client.invalidateQueries({ queryKey: commerceKeys.order(id) }),
      client.invalidateQueries({ queryKey: ['user', 'orders'] }),
    ]);
  }
  return (
    <View style={{ gap: designTokens.space.x2 }}>
      <AppText role="label">{target}</AppText>
      {row.reviewRequired && row.adminReviewReason ? (
        <AppText role="body">
          Основание проверки: {row.adminReviewReason}
        </AppText>
      ) : null}
      {row.reviewRequired ? (
        <AppText role="body">
          Требуется решение модератора. Стороны не могут изменить исход.
        </AppText>
      ) : null}
      <AppText role="body">
        {formatMoney(row.amountMinor, row.currency)}
      </AppText>
      {row.status !== 'COMPLETED' ? (
        <AdminReasonAction
          key={observedKey}
          label="Отметить состоявшейся"
          description={`Изменить исход на «Состоялась»: ${target}.`}
          isCurrent={isCurrent}
          refresh={refresh}
          apply={(reason) =>
            api.commerce.setOrderOutcome(id, {
              to: 'COMPLETED',
              ...expected,
              reason,
            })
          }
        />
      ) : null}
      <SecondaryButton
        label="Исправить исход на «Не состоялась»"
        onPress={() => setShowFailed(!showFailed)}
      />
      {showFailed ? (
        <>
          <AppText role="body">Причина срыва: {labels[failure]}</AppText>
          {ORDER_FAIL_REASONS.map((value) => (
            <TextButton
              key={value}
              label={labels[value]}
              onPress={() => setFailure(value)}
            />
          ))}
          <AppText role="body">
            Ответственная сторона: {fault ? sides[fault] : 'Не указана'}
          </AppText>
          <TextButton label="Не указана" onPress={() => setFault(null)} />
          {FAULT_SIDES.map((value) => (
            <TextButton
              key={value}
              label={sides[value]}
              onPress={() => setFault(value)}
            />
          ))}
          <AdminReasonAction
            key={[observedKey, failure, fault].join(':')}
            label="Отметить несостоявшейся"
            description={`${target}. Причина: ${labels[failure]}. Ответственная сторона: ${fault ? sides[fault] : 'не указана'}.`}
            isCurrent={isCurrent}
            refresh={refresh}
            apply={(reason) =>
              api.commerce.setOrderOutcome(id, {
                to: 'FAILED',
                ...expected,
                failReason: failure,
                ...(fault ? { faultSide: fault } : {}),
                reason,
              })
            }
          />
        </>
      ) : null}
    </View>
  );
}
