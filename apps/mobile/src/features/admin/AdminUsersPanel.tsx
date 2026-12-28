import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AdminUser } from '@bidplace/contracts';
import { emailAddressSchema } from '@bidplace/contracts';
import { View } from 'react-native';
import { designTokens } from '@bidplace/design-tokens';
import {
  AppDialog,
  AppText,
  FormSection,
  PrimaryButton,
  SecondaryButton,
  TextField,
} from '../../components/ui';
import { getUserFacingErrorMessage } from '../../errors';
import { useApiClient } from '../../providers/api-provider';
import { invalidateWorkSurfaces, adminKeys } from '../../lib/query-cache';
import { ownsAdminSession } from './admin-session';

type Action = 'ban' | 'unban' | 'block' | 'unblock' | 'revoke';
const labels: Record<Action, string> = {
  ban: 'Заблокировать',
  unban: 'Разблокировать',
  block: 'Ограничить сделки',
  unblock: 'Снять ограничение сделок',
  revoke: 'Сбросить сессии',
};
export function AdminUsersPanel({ epoch }: { epoch: number }) {
  const api = useApiClient(),
    client = useQueryClient();
  const [email, setEmail] = useState(''),
    [reason, setReason] = useState(''),
    [user, setUser] = useState<AdminUser | null>(null),
    [error, setError] = useState<string | null>(null),
    [message, setMessage] = useState<string | null>(null);
  const [intent, setIntent] = useState<{
    action: Action;
    id: string;
    reason: string;
    key: string;
    epoch: number;
  } | null>(null);
  const saving = useRef(false),
    lookupKey = useRef(0);
  const lookup = useMutation({
    mutationFn: async (value: {
      email: string;
      epoch: number;
      key: number;
    }) => {
      if (!ownsAdminSession(client, value.epoch))
        throw new Error('Admin session changed');
      return api.admin.lookupUsers({ email: value.email });
    },
    onSuccess: (response, value) => {
      if (
        value.key !== lookupKey.current ||
        !ownsAdminSession(client, value.epoch)
      )
        return;
      setUser(response.users[0] ?? null);
      setError(response.users.length ? null : 'Пользователь не найден.');
    },
    onError: (cause, value) => {
      if (
        value.key === lookupKey.current &&
        ownsAdminSession(client, value.epoch)
      )
        setError(
          getUserFacingErrorMessage(cause, 'Не удалось найти пользователя'),
        );
    },
  });
  const mutation = useMutation({
    mutationFn: (input: NonNullable<typeof intent>) => {
      if (!ownsAdminSession(client, input.epoch))
        throw new Error('Admin session changed');
      return input.action === 'revoke'
        ? api.admin.revokeUserSessions(input.id, {
            reason: input.reason,
            idempotencyKey: input.key,
          })
        : input.action === 'block' || input.action === 'unblock'
          ? api.admin.updateTradeBlock(input.id, {
              blocked: input.action === 'block',
              reason: input.reason,
            })
          : api.admin.updateUserStatus(input.id, {
              status: input.action === 'ban' ? 'banned' : 'active',
              reason: input.reason,
            });
    },
    onSuccess: (response, value) => {
      if (!ownsAdminSession(client, value.epoch)) return;
      setUser(response);
      setMessage(
        value.action === 'revoke'
          ? 'Активные сессии сброшены.'
          : 'Решение сохранено.',
      );
      setError(null);
      setIntent(null);
      setReason('');
      void client.invalidateQueries({ queryKey: adminKeys.queueRoot });
      void invalidateWorkSurfaces(client);
    },
    onError: (cause, value) => {
      if (ownsAdminSession(client, value.epoch))
        setError(
          getUserFacingErrorMessage(cause, 'Не удалось сохранить решение'),
        );
    },
    onSettled: () => {
      saving.current = false;
    },
  });
  const pending = lookup.isPending || mutation.isPending;
  const search = () => {
    if (!ownsAdminSession(client, epoch)) return;
    const parsed = emailAddressSchema.safeParse(email);
    if (!parsed.success) {
      setError('Введите корректный email');
      return;
    }
    setUser(null);
    setIntent(null);
    setError(null);
    setMessage(null);
    lookup.mutate({
      email: parsed.data,
      epoch,
      key: ++lookupKey.current,
    });
  };
  const prepare = (action: Action) => {
    if (!ownsAdminSession(client, epoch) || !user || pending || !reason.trim())
      return;
    setError(null);
    setIntent({
      action,
      id: user.id,
      reason: reason.trim(),
      key: randomUUID(),
      epoch,
    });
  };
  const confirm = () => {
    if (!intent || saving.current || !ownsAdminSession(client, intent.epoch))
      return;
    saving.current = true;
    mutation.mutate(intent);
  };
  return (
    <FormSection
      title="Пользователи"
      description="Точный поиск по email, блокировка, ограничение сделок и сброс сессий с обязательной причиной."
    >
      <View style={{ gap: designTokens.space.x3 }}>
        <TextField
          label="Email пользователя"
          value={email}
          onChangeText={(value) => {
            lookupKey.current += 1;
            setEmail(value);
            setUser(null);
            setIntent(null);
            setReason('');
            setError(null);
            setMessage(null);
          }}
          placeholder="name@example.com"
          autoCapitalize="none"
          keyboardType="email-address"
          editable={!pending}
        />
        <PrimaryButton
          label="Найти"
          loading={lookup.isPending}
          disabled={pending}
          onPress={search}
        />
        {user ? (
          <>
            <AppText role="bodySmall" tone="secondary">
              {user.displayName ?? user.email} · {user.email} · {user.status}
            </AppText>
            {user.tradeBlockedAt ? (
              <AppText role="bodySmall" tone="danger">
                Сделки ограничены: {user.tradeBlockReason}
              </AppText>
            ) : null}
            <TextField
              label="Причина действия"
              value={reason}
              onChangeText={setReason}
              placeholder="Кратко опишите инцидент"
              editable={!pending}
              required
            />
            {[
              user.status === 'active' ? ('ban' as const) : ('unban' as const),
              user.tradeBlockedAt ? ('unblock' as const) : ('block' as const),
              'revoke' as const,
            ].map((action) => (
              <SecondaryButton
                key={action}
                label={labels[action]}
                disabled={!reason.trim() || pending || user.role === 'admin'}
                onPress={() => prepare(action)}
              />
            ))}
          </>
        ) : null}
        {message ? (
          <AppText role="bodySmall" tone="secondary">
            {message}
          </AppText>
        ) : null}
        {error && !intent ? (
          <AppText role="bodySmall" tone="danger">
            {error}
          </AppText>
        ) : null}
        <AppDialog
          open={Boolean(intent)}
          title={intent ? labels[intent.action] : 'Подтверждение'}
          description={
            user ? `${user.email}: ${intent?.reason ?? ''}` : undefined
          }
          onClose={() => {
            if (!mutation.isPending) setIntent(null);
          }}
        >
          {error ? (
            <AppText role="bodySmall" tone="danger">
              {error}
            </AppText>
          ) : null}
          <PrimaryButton
            label="Подтвердить"
            loading={mutation.isPending}
            onPress={confirm}
          />
          <SecondaryButton
            label="Отмена"
            disabled={mutation.isPending}
            onPress={() => setIntent(null)}
          />
        </AppDialog>
      </View>
    </FormSection>
  );
}
