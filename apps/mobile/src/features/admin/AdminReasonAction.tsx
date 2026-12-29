import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiClientError } from '@bidplace/api-client';
import { adminOrderReasonRequestSchema } from '@bidplace/contracts';
import {
  AppDialog,
  AppText,
  PrimaryButton,
  SecondaryButton,
  TextButton,
  TextField,
} from '../../components/ui';
import { usePrivateCacheEpoch } from '../../lib/use-private-cache-epoch';
import { ownsAdminSession, ownsCommerceAdminSession } from './admin-session';

type Props = {
  label: string;
  description: string;
  isCurrent: () => boolean;
  apply: (reason: string) => Promise<unknown>;
  refresh: () => Promise<unknown>;
  requireVerifiedEmail?: boolean;
};

/** The target is fixed when the dialog opens. Recheck the session and selected
 * resource on confirmation, including the gap before React can re-render. */
export function AdminReasonAction({
  label,
  description,
  isCurrent,
  apply,
  refresh,
  requireVerifiedEmail = true,
}: Props) {
  const client = useQueryClient(),
    epoch = usePrivateCacheEpoch(client);
  const [dialog, setDialog] = useState<{
    epoch: number;
    description: string;
  } | null>(null);
  const [reason, setReason] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  const lock = useRef(false),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const ownsSession = requireVerifiedEmail
    ? ownsCommerceAdminSession
    : ownsAdminSession;
  const owns = (id: number) => mounted.current && ownsSession(client, id);
  const parsed = adminOrderReasonRequestSchema.safeParse({ reason });
  async function confirm() {
    if (!dialog || lock.current || !parsed.success) return;
    const captured = dialog;
    setDialog(null);
    if (!owns(captured.epoch)) return;
    if (description !== captured.description || !isCurrent()) {
      setNotice('Данные изменились. Проверьте запись ещё раз.');
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      await apply(parsed.data.reason);
      if (owns(captured.epoch)) setNotice('Решение сохранено.');
    } catch (error) {
      if (owns(captured.epoch))
        setNotice(
          error instanceof ApiClientError && error.status === 409
            ? 'Запись уже изменилась. Проверьте её ещё раз.'
            : 'Не удалось сохранить решение. Проверьте запись перед повтором.',
        );
    } finally {
      try {
        if (ownsSession(client, captured.epoch)) await refresh();
      } catch {
        if (owns(captured.epoch))
          setNotice(
            'Обновить данные не удалось. Перезагрузите страницу перед повтором.',
          );
      } finally {
        lock.current = false;
        if (owns(captured.epoch)) setBusy(false);
      }
    }
  }
  if (!ownsSession(client, epoch)) return null;
  return (
    <>
      <SecondaryButton
        label={label}
        disabled={busy}
        onPress={() => {
          if (!lock.current && owns(epoch) && isCurrent()) {
            setReason('');
            setNotice('');
            setDialog({ epoch, description });
          }
        }}
      />
      {notice ? <AppText role="bodySmall">{notice}</AppText> : null}
      {dialog?.epoch === epoch ? (
        <AppDialog
          open
          title={label}
          description={dialog.description}
          onClose={() => setDialog(null)}
        >
          <TextField
            label="Основание решения"
            value={reason}
            onChangeText={setReason}
            maxLength={2000}
            multiline
          />
          <PrimaryButton
            label="Подтвердить"
            disabled={!parsed.success || busy}
            onPress={() => void confirm()}
          />
          <TextButton label="Отмена" onPress={() => setDialog(null)} />
        </AppDialog>
      ) : null}
    </>
  );
}
