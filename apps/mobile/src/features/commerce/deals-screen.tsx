import { useId, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { designTokens } from '@bidplace/design-tokens';

import { BackButton } from '../../components/figma/BackButton';
import { FigmaTabs } from '../../components/figma/FigmaTabs';
import { FormPageShell } from '../../components/layout';
import { navigateBack } from '../../components/layout/navigate-back';
import { InfrastructurePageStatus } from '../../components/shared/InfrastructurePageStatus';
import { PrivateCommerceAccessStatus } from '../../components/shared/PrivateCommerceAccessStatus';
import { privateCommerceAccessBlocked } from '../../lib/private-commerce-access';
import { usePrivateCacheEpoch } from '../../lib/use-private-cache-epoch';
import { AppText, PageState, SecondaryButton } from '../../components/ui';
import { useSellerCapability } from '../../hooks/use-seller-capability';
import { sellerCommerceAccess } from './create-lot-form';
import { OrderRow } from './OrderRow';
import { useDeals } from './use-deals';

export function DealsScreen() {
  const client = useQueryClient();
  const epoch = usePrivateCacheEpoch(client);
  if (privateCommerceAccessBlocked(client))
    return (
      <FormPageShell variant="account">
        <PrivateCommerceAccessStatus />
      </FormPageShell>
    );
  return <DealsContent key={epoch} />;
}

function DealsContent() {
  const router = useRouter();
  const panelId = useId();
  const capability = useSellerCapability();
  const sales = sellerCommerceAccess(capability.status);
  const [role, setRole] = useState<'buyer' | 'seller'>('buyer');
  const activeRole = sales.viewSales ? role : 'buyer';
  const deals = useDeals(activeRole, true);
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
      <View
        nativeID={panelId}
        role={sales.viewSales ? 'tabpanel' : undefined}
        aria-labelledby={
          sales.viewSales ? panelId + '-' + activeRole : undefined
        }
        style={{ gap: designTokens.space.x6 }}
      >
        {deals.open.isPending && deals.closed.isPending ? (
          <InfrastructurePageStatus
            status="loading"
            onRetry={() => undefined}
          />
        ) : deals.open.isError &&
          deals.closed.isError &&
          !deals.open.pages?.length &&
          !deals.closed.pages?.length ? (
          <InfrastructurePageStatus
            status="error"
            onRetry={() => {
              void deals.open.retryList();
              void deals.closed.retryList();
            }}
          />
        ) : (
          <>
            <OrderGroup
              title="Открытые"
              list={deals.open}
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
              list={deals.closed}
              empty="Закрытых сделок нет"
            />
          </>
        )}
      </View>
    </FormPageShell>
  );
}

function OrderGroup({
  title,
  list,
  empty,
}: {
  title: string;
  list: ReturnType<typeof useDeals>['open'];
  empty: string;
}) {
  const orders = list.pages?.flatMap((page) => page.orders) ?? [];
  return (
    <View style={{ gap: designTokens.space.x3 }}>
      <AppText role="label">{title}</AppText>
      {list.isPending ? <AppText role="body">Загрузка сделок…</AppText> : null}
      {!list.isPending && !list.isError && orders.length === 0 ? (
        <PageState title={empty} />
      ) : null}
      {orders.map((order) => (
        <OrderRow key={order.publicId} order={order} />
      ))}
      {list.isError ? (
        <>
          <AppText role="body">Не удалось загрузить сделки.</AppText>
          <SecondaryButton
            label="Повторить загрузку"
            disabled={list.isFetching}
            onPress={() => void list.retryList()}
          />
        </>
      ) : list.hasNextPage ? (
        <SecondaryButton
          label="Загрузить ещё"
          onPress={() => void list.fetchNextPage()}
          disabled={list.isFetching}
        />
      ) : null}
    </View>
  );
}
