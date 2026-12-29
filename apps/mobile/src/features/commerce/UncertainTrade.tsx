import { View } from 'react-native';
import type { Currency } from '@bidplace/contracts';
import { designTokens } from '@bidplace/design-tokens';
import { AppText, PrimaryButton, SecondaryButton } from '../../components/ui';
import { formatMoney } from '../../lib/money';

export type TradeIntent =
  | { kind: 'bid'; amountMinor: number }
  | { kind: 'buy'; amountMinor: number; comment: string };

export function UncertainTrade({
  intent,
  currency,
  pending,
  onRetry,
  onNew,
}: {
  intent: TradeIntent;
  currency: Currency;
  pending: boolean;
  onRetry: () => Promise<void>;
  onNew?: () => void;
}) {
  const bid = intent.kind === 'bid';
  const amount = formatMoney(intent.amountMinor, currency);
  return (
    <View style={{ gap: designTokens.space.x3 }}>
      <AppText role="bodySmall">
        Ответ не получен. {bid ? 'Ставка' : 'Покупка'} на {amount} могла пройти.
        Повтор проверит именно этот запрос, не повысит цену и не создаст дубль.
      </AppText>
      {intent.kind === 'buy' && intent.comment ? (
        <AppText role="caption">Комментарий: {intent.comment}</AppText>
      ) : null}
      <PrimaryButton
        label={`Повторить за ${amount}`}
        width="full"
        disabled={pending}
        onPress={() => void onRetry()}
      />
      {onNew ? (
        <SecondaryButton
          label={bid ? 'Ввести новую ставку' : 'Вернуться к оформлению'}
          disabled={pending}
          onPress={onNew}
        />
      ) : null}
    </View>
  );
}
