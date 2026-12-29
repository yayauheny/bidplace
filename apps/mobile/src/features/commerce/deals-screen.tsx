import { useId, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { designTokens } from '@bidplace/design-tokens';

import { BackButton } from '../../components/figma/BackButton';
import { FigmaTabs } from '../../components/figma/FigmaTabs';
import { FormPageShell } from '../../components/layout';
import { navigateBack } from '../../components/layout/navigate-back';
import { InfrastructurePageStatus } from '../../components/shared/InfrastructurePageStatus';
import { AppText, PageState, SecondaryButton } from '../../components/ui';
import { useSellerCapability } from '../../hooks/use-seller-capability';
import { sellerCommerceAccess } from './create-lot-form';
import { OrderRow } from './OrderRow';
import { useDeals } from './use-deals';

export function DealsScreen() {
  const router = useRouter();
  const panelId = useId();
  const capability = useSellerCapability();
  const sales = sellerCommerceAccess(capability.status);
  const [role, setRole] = useState<'buyer' | 'seller'>('buyer');
  const activeRole = sales.viewSales ? role : 'buyer';
  const deals = useDeals(activeRole, true);
  const loading =
    (deals.open.isLoading && !deals.open.data) ||
    (deals.closed.isLoading && !deals.closed.data);
  const failed = deals.open.isError || deals.closed.isError;
  return (
    <FormPageShell variant="account">
      <BackButton
        onPress={() => navigateBack(router, { fallbackHref: '/account' })}
      />
      <AppText role="sectionTitle">Сделки</AppText>
      {sales.viewSales ? (
        <FigmaTabs
          label="Сторона сделки"
          panelId={panelId}
          variant="segmented"
          appearance="plain"
          fill
          value={activeRole}
          tabs={[
            { value: 'buyer', label: 'Покупаю' },
            { value: 'seller', label: 'Продаю' },
          ]}
          onChange={(value) => setRole(value === 'seller' ? 'seller' : 'buyer')}
        />
      ) : null}
      {loading ? (
        <InfrastructurePageStatus status="loading" onRetry={() => undefined} />
      ) : null}
      {failed ? (
        <InfrastructurePageStatus
          status="error"
          onRetry={() => {
            void deals.open.refetch();
            void deals.closed.refetch();
          }}
        />
      ) : null}
      {!loading && !failed ? (
        <View style={{ gap: designTokens.space.x6 }}>
          <OrderGroup
            title="Открытые"
            orders={deals.open.data?.pages.flatMap((page) => page.orders) ?? []}
            more={
              deals.open.hasNextPage
                ? () => void deals.open.fetchNextPage()
                : undefined
            }
            pending={deals.open.isFetchingNextPage}
            empty={
              activeRole === 'buyer'
                ? 'Пока нет покупок. Работы с ценой и аукционы — в разделе Обзор'
                : sales.startSale
                  ? 'Пока нет продаж. Выставить работу можно на её странице'
                  : 'Пока нет продаж. Новая продажа недоступна, пока аккаунт приостановлен.'
            }
          />
          <OrderGroup
            title="Закрытые"
            orders={
              deals.closed.data?.pages.flatMap((page) => page.orders) ?? []
            }
            more={
              deals.closed.hasNextPage
                ? () => void deals.closed.fetchNextPage()
                : undefined
            }
            pending={deals.closed.isFetchingNextPage}
            empty="Закрытых сделок нет"
          />
        </View>
      ) : null}
    </FormPageShell>
  );
}

function OrderGroup({
  title,
  orders,
  empty,
  more,
  pending,
}: {
  title: string;
  orders: Parameters<typeof OrderRow>[0]['order'][];
  empty: string;
  more: (() => void) | undefined;
  pending: boolean;
}) {
  return (
    <View style={{ gap: designTokens.space.x3 }}>
      <AppText role="label">{title}</AppText>
      {orders.length === 0 ? <PageState title={empty} /> : null}
      {orders.map((order) => (
        <OrderRow key={order.publicId} order={order} />
      ))}
      {more ? (
        <SecondaryButton
          label="Загрузить ещё"
          onPress={more}
          disabled={pending}
        />
      ) : null}
    </View>
  );
}
