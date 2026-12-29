import { OrderCover } from './OrderCover';
import { useRouter, type Href } from 'expo-router';
import { View } from 'react-native';
import type { OrderSummary } from '@bidplace/contracts';
import { designTokens } from '@bidplace/design-tokens';

import { AppText, MotionPressable } from '../../components/ui';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { formatMoney } from '../../lib/money';
import { orderStatusLabel } from './order-view';

export function OrderRow({ order }: { order: OrderSummary }) {
  const router = useRouter();
  return (
    <MotionPressable
      accessibilityRole="button"
      accessibilityLabel={`${order.workTitle}, ${orderStatusLabel(order)}`}
      onPress={() => router.push(`/account/orders/${order.publicId}` as Href)}
      preset="card"
      style={{
        flexDirection: 'row',
        gap: designTokens.space.x3,
        alignItems: 'center',
      }}
    >
      <OrderCover path={order.coverImageUrl} width={56} height={72} />
      <View style={{ flex: 1, gap: designTokens.space.x1 }}>
        <AppText role="body">{order.workTitle}</AppText>
        <AppText role="caption">
          {formatMoney(order.amountMinor, order.currency)}
        </AppText>
        <StatusBadge
          tone={tone(order.status)}
          label={orderStatusLabel(order)}
        />
        <AppText role="caption">{order.dealCode}</AppText>
      </View>
    </MotionPressable>
  );
}

function tone(status: OrderSummary['status']) {
  if (status === 'COMPLETED') return 'success' as const;
  if (status === 'FAILED') return 'danger' as const;
  return 'neutral' as const;
}
