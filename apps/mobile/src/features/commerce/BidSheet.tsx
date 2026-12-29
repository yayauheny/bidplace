import { useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import { getApiErrorCode } from '@bidplace/api-client';
import { View } from 'react-native';
import {
  ApiErrorCode,
  COMMERCE_LIMITS,
  type PublicLot,
} from '@bidplace/contracts';

import { designTokens } from '@bidplace/design-tokens';

import { AppDialog } from '../../components/ui/AppDialog';
import { AppText } from '../../components/ui/AppText';
import { PrimaryButton, SecondaryButton } from '../../components/ui/Button';
import { TextField } from '../../components/ui/TextField';
import { formatMoney, parseMoneyInput } from '../../lib/money';
import { bidPress, steppedAmount } from './bid-amount';
import { commerceActionError, type AttemptResult } from './use-lot-actions';

const OBLIGATION =
  'Ставка является обязательством купить работу в случае победы. Размещая её, вы соглашаетесь с условиями торгов.';

type BidActions = {
  pending: boolean;
  error: unknown;
  onClearError: () => void;
  onClose: () => void;
  onSubmit: (amountMinor: number) => Promise<AttemptResult<null>>;
};

export function BidSheet({
  open,
  lot,
  recovery,
  ...actions
}: BidActions & {
  open: boolean;
  lot: PublicLot | null;
  recovery?: ReactNode;
}) {
  const rejectedQuote =
    getApiErrorCode(actions.error) === ApiErrorCode.BID_TOO_LOW;
  const clearTransientError = useEffectEvent(() => {
    if (actions.error && !rejectedQuote) actions.onClearError();
  });
  const clearRefusedQuote = useEffectEvent(() => {
    if (rejectedQuote) actions.onClearError();
  });
  useEffect(() => {
    if (open) clearTransientError();
  }, [open]);
  // The form remounts on reopen; only the server can replace its stale quote.
  useEffect(() => {
    clearRefusedQuote();
  }, [lot?.serverNow]);
  return (
    <AppDialog
      presentation="sheet"
      open={open}
      title="Участие в торгах"
      onClose={actions.onClose}
    >
      {open && recovery ? (
        recovery
      ) : open && lot?.minimumBidMinor != null && lot.bidStepMinor != null ? (
        <BidForm
          key={lot.id}
          lot={lot}
          minimum={lot.minimumBidMinor}
          step={lot.bidStepMinor}
          rejectedQuote={rejectedQuote}
          {...actions}
        />
      ) : null}
    </AppDialog>
  );
}

function BidForm({
  lot,
  minimum,
  step,
  rejectedQuote,
  pending,
  error,
  onClearError,
  onClose,
  onSubmit,
}: BidActions & {
  lot: PublicLot;
  minimum: number;
  step: number;
  rejectedQuote: boolean;
}) {
  const [draft, setDraft] = useState(majorText(minimum));
  const [confirming, setConfirming] = useState(false);
  // A higher live quote never changes the amount the buyer actually typed.
  const parsed = parseMoneyInput(draft, lot.currency);
  const fieldError =
    amountError(parsed, minimum, lot.currency) ??
    (rejectedQuote
      ? 'Дождитесь нового минимума или измените сумму.'
      : undefined);
  const stepFrom = parsed ?? minimum;
  const message = commerceActionError(error, 'Не удалось отправить ставку.');
  const stepText = majorText(step);
  return (
    <View style={{ gap: designTokens.space.x3 }}>
      <AppText role="caption">Измените цену</AppText>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: designTokens.space.x2,
        }}
      >
        <SecondaryButton
          label={`−${stepText}`}
          accessibilityHint="Уменьшить ставку на шаг"
          disabled={pending || stepFrom <= minimum}
          onPress={() => changeByStep(-1)}
        />
        <View style={{ flex: 1 }}>
          <TextField
            label="Сумма ставки"
            value={draft}
            editable={!pending}
            inputMode="decimal"
            error={fieldError}
            onChangeText={changeDraft}
          />
        </View>
        <SecondaryButton
          label={`+${stepText}`}
          accessibilityHint="Увеличить ставку на шаг"
          disabled={pending || stepFrom >= COMMERCE_LIMITS.maxAmountMinor}
          onPress={() => changeByStep(1)}
        />
      </View>
      {message ? (
        <AppText role="bodySmall" tone="danger" accessibilityRole="alert">
          {message}
        </AppText>
      ) : (
        <AppText role="caption">
          {`Минимум ${formatMoney(minimum, lot.currency)}, шаг ${formatMoney(step, lot.currency)}`}
        </AppText>
      )}
      <PrimaryButton
        label={
          fieldError || parsed === null
            ? 'Сделать ставку'
            : `${confirming ? 'Подтвердите ставку' : 'Сделать ставку'} ${formatMoney(parsed, lot.currency)}`
        }
        width="full"
        loading={pending}
        disabled={pending || Boolean(fieldError)}
        onPress={() => void submit()}
      />
      <AppText role="caption">{OBLIGATION}</AppText>
    </View>
  );

  function changeDraft(next: string) {
    setDraft(next);
    setConfirming(false);
    if (error) onClearError();
  }

  function changeByStep(direction: -1 | 1) {
    changeDraft(
      majorText(
        steppedAmount({
          minimumMinor: minimum,
          stepMinor: step,
          amountMinor: stepFrom,
          direction,
        }),
      ),
    );
  }

  async function submit() {
    if (parsed === null || fieldError || pending) return;
    const decision = bidPress({
      amountMinor: parsed,
      minimumMinor: minimum,
      confirming,
    });
    setConfirming(decision.confirming);
    if (!decision.submit) return;
    const result = await onSubmit(parsed);
    if (result.status === 'accepted') onClose();
  }
}

function amountError(
  amount: number | null,
  minimum: number,
  currency: PublicLot['currency'],
) {
  if (amount === null)
    return 'Введите сумму числом: не более двух знаков после запятой.';
  if (amount < minimum) return `Минимум: ${formatMoney(minimum, currency)}.`;
  if (amount > COMMERCE_LIMITS.maxAmountMinor)
    return `Максимальная ставка: ${formatMoney(COMMERCE_LIMITS.maxAmountMinor, currency)}.`;
}

function majorText(minor: number): string {
  const major = minor / 100;
  return Number.isInteger(major)
    ? String(major)
    : major.toFixed(2).replace('.', ',');
}
