import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AppDialog,
  AppText,
  PrimaryButton,
  SecondaryButton,
} from '../../components/ui';
import { useAuth } from '../../providers/auth-provider';
import { useApiClient } from '../../providers/api-provider';
import { usePrivateCacheEpoch } from '../../lib/use-private-cache-epoch';
import { canWritePrivateCache } from '../../lib/query-cache';
import { commerceActionError } from './use-lot-actions';

/** Confirm the exact published text before opening a form that creates a financial obligation. */
export function useTradeRulesGate(
  pending: boolean,
  onClose: () => void,
  onAccepted: () => void,
  explicitlyOpened = false,
) {
  const client = useQueryClient(),
    epoch = usePrivateCacheEpoch(client),
    api = useApiClient(),
    auth = useAuth();
  const rules = useQuery({
    queryKey: ['trade-rules'],
    enabled: pending,
    queryFn: () => api.auth.getRules(),
    staleTime: 0,
    retry: false,
  });
  const [accepted, setAccepted] = useState<{
    epoch: number;
    version: string;
  } | null>(null);
  const proof =
    !!rules.data &&
    !rules.isError &&
    !rules.isFetching &&
    (auth.user?.acceptedRulesVersion === rules.data.rules.version ||
      (accepted?.epoch === epoch &&
        accepted.version === rules.data.rules.version));
  const accept = useMutation({
    mutationFn: ({
      version,
      epoch: atOpen,
      actor,
    }: {
      version: string;
      epoch: number;
      actor: string;
    }) => {
      if (!canWritePrivateCache(client, atOpen) || actor !== auth.user?.id)
        throw new Error('Session changed');
      return api.auth.acceptRules({ rulesVersion: version });
    },
    onSuccess: (result, { epoch: captured, version, actor }) => {
      if (!canWritePrivateCache(client, captured) || result.user.id !== actor)
        return;
      setAccepted({ epoch: captured, version });
      void auth.refreshSession({ announce: false });
      onAccepted();
    },
    onError: () => {
      void rules.refetch();
    },
  });
  const dialog = (
    <AppDialog
      key={epoch}
      open={
        pending &&
        (!proof || explicitlyOpened) &&
        !rules.isPending &&
        !rules.isFetching
      }
      title="Правила сделок"
      onClose={onClose}
    >
      {rules.isError ? (
        <SecondaryButton
          label="Повторить загрузку правил"
          onPress={() => void rules.refetch()}
        />
      ) : rules.data ? (
        <>
          <AppText role="caption">
            Версия {rules.data.rules.version}.{' '}
            {proof
              ? 'Вы приняли эти правила.'
              : 'После принятия выберите действие ещё раз.'}
          </AppText>
          <AppText role="bodySmall">{rules.data.rules.text}</AppText>
          <AppText role="caption">
            {rules.data.rules.owner} · {rules.data.rules.contact}
          </AppText>
          {proof ? (
            <SecondaryButton label="Понятно" onPress={onClose} />
          ) : (
            <PrimaryButton
              label="Принять правила сделок"
              disabled={accept.isPending || rules.isFetching}
              onPress={() => {
                if (
                  rules.data &&
                  auth.user &&
                  canWritePrivateCache(client, epoch)
                )
                  accept.mutate({
                    version: rules.data.rules.version,
                    epoch,
                    actor: auth.user.id,
                  });
              }}
            />
          )}
        </>
      ) : (
        <AppText role="caption">Загружаем правила…</AppText>
      )}
      {accept.isError ? (
        <AppText role="bodySmall" tone="danger">
          {commerceActionError(accept.error, 'Не удалось принять правила.')}
        </AppText>
      ) : null}
    </AppDialog>
  );
  return { proof, dialog };
}
