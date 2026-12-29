import { useState } from 'react';
import { Linking, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import type { OrderDetail } from '@bidplace/contracts';
import { designTokens } from '@bidplace/design-tokens';

import { AppDialog } from '../../components/ui/AppDialog';
import { AppText } from '../../components/ui/AppText';
import {
  PrimaryButton,
  SecondaryButton,
  TextButton,
} from '../../components/ui/Button';
import { getSupportEmail, getSupportTelegramUrl } from '../../lib/environment';
import { commerceActionError } from './use-lot-actions';
import {
  FAIL_REASON_LABEL,
  orderActions,
  type SellerFailReason,
} from './order-view';
import { ReportSheet } from './ReportSheet';
import type { useOrderCommands } from './use-order-actions';

export function OrderActions({
  order,
  commands,
  canStartSale = true,
}: {
  order: OrderDetail;
  commands: ReturnType<typeof useOrderCommands>;
  canStartSale?: boolean;
}) {
  const router = useRouter();
  const model = orderActions(order, Date.now(), { canStartSale });
  const [confirm, setConfirm] = useState<
    | null
    | { kind: 'refuse' }
    | { kind: 'complete' }
    | { kind: 'fail'; reason: SellerFailReason }
  >(null);
  const [reportOpen, setReportOpen] = useState(false);
  const pending = commands.complete.pending || commands.fail.pending;
  const error = commands.complete.error ?? commands.fail.error;
  const telegram = getSupportTelegramUrl();
  const email = getSupportEmail();
  return (
    <View style={{ gap: designTokens.space.x2 }}>
      {order.reviewRequired && order.status === 'ACTIVE' ? (
        <AppText role="bodySmall">
          Сделку проверяет модератор. До решения изменить результат нельзя.
        </AppText>
      ) : null}
      {model.paymentWarning ? (
        <AppText role="bodySmall">
          bidplace не принимает оплату. Не переводите деньги, пока не
          договорились с автором.
        </AppText>
      ) : null}
      {model.buyerRefuse ? (
        <SecondaryButton
          label="Отказаться от покупки"
          width="full"
          disabled={pending}
          onPress={() => setConfirm({ kind: 'refuse' })}
        />
      ) : null}
      {model.complete ? (
        <PrimaryButton
          label="Сделка состоялась"
          width="full"
          disabled={pending}
          onPress={() => setConfirm({ kind: 'complete' })}
        />
      ) : null}
      {model.failReasons.length > 0 ? (
        <View style={{ gap: designTokens.space.x2 }}>
          <AppText role="caption">Не состоялась</AppText>
          {model.failReasons.map((item) => (
            <View key={item.reason} style={{ gap: designTokens.space.x1 }}>
              <SecondaryButton
                label={FAIL_REASON_LABEL[item.reason]}
                width="full"
                disabled={!item.enabled || pending}
                onPress={() =>
                  setConfirm({ kind: 'fail', reason: item.reason })
                }
              />
              {item.hint ? <AppText role="caption">{item.hint}</AppText> : null}
            </View>
          ))}
        </View>
      ) : null}
      {model.relist ? (
        <SecondaryButton
          label="Выставить снова"
          width="full"
          onPress={() =>
            router.push(`/product/${order.workPublicId}?sell=1` as Href)
          }
        />
      ) : null}
      {model.report ? (
        <TextButton label="Пожаловаться" onPress={() => setReportOpen(true)} />
      ) : null}
      {telegram ? (
        <TextButton
          label="Поддержка в Telegram"
          onPress={() => void Linking.openURL(telegram)}
        />
      ) : null}
      {email ? (
        <TextButton
          label="Поддержка по почте"
          onPress={() => void Linking.openURL(`mailto:${email}`)}
        />
      ) : null}
      {error ? (
        <AppText role="bodySmall" tone="danger">
          {commerceActionError(error, 'Не удалось выполнить действие.')}
        </AppText>
      ) : null}
      <Confirm
        confirm={
          order.reviewRequired || order.status !== 'ACTIVE' ? null : confirm
        }
        pending={pending}
        onClose={() => setConfirm(null)}
        onConfirm={() => void apply()}
      />
      <ReportSheet
        open={reportOpen}
        report={commands.report}
        onClose={() => setReportOpen(false)}
      />
    </View>
  );

  async function apply() {
    if (
      !confirm ||
      pending ||
      order.reviewRequired ||
      order.status !== 'ACTIVE'
    )
      return;
    if (confirm.kind === 'refuse') {
      await commands.fail.submit({ reason: 'BUYER_REFUSED', confirm: true });
    } else if (confirm.kind === 'complete') {
      await commands.complete.submit(undefined);
    } else if (confirm.kind === 'fail') {
      await commands.fail.submit({ reason: confirm.reason });
    }
    setConfirm(null);
  }
}

function Confirm({
  confirm,
  pending,
  onClose,
  onConfirm,
}: {
  confirm: { kind: string } | null;
  pending: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const title =
    confirm?.kind === 'refuse'
      ? 'Отказаться от покупки'
      : confirm?.kind === 'complete'
        ? 'Сделка состоялась'
        : 'Подтвердите действие';
  const body =
    confirm?.kind === 'refuse'
      ? 'Бронь будет снята. Автор сможет сам выставить работу снова.'
      : 'Это действие записывается в заказ.';
  return (
    <AppDialog open={confirm !== null} title={title} onClose={onClose}>
      <View style={{ gap: designTokens.space.x3 }}>
        <AppText role="bodySmall">{body}</AppText>
        <PrimaryButton
          label="Подтвердить"
          width="full"
          loading={pending}
          disabled={pending}
          onPress={onConfirm}
        />
        <SecondaryButton label="Отмена" width="full" onPress={onClose} />
      </View>
    </AppDialog>
  );
}
