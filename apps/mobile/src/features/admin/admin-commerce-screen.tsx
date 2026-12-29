import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { type AdminReport } from '@bidplace/contracts';
import { designTokens } from '@bidplace/design-tokens';
import { AppShell } from '../../components/layout';
import { PrivateCommerceAccessStatus } from '../../components/shared/PrivateCommerceAccessStatus';
import { privateCommerceAccessBlocked } from '../../lib/private-commerce-access';
import { useDockInset } from '../../components/layout/use-dock-inset';
import {
  AppText,
  PageHeader,
  SecondaryButton,
  TextButton,
  TextField,
} from '../../components/ui';
import { usePrivatePages } from '../../lib/use-private-pages';
import { adminKeys } from '../../lib/query-cache';
import { usePrivateCacheEpoch } from '../../lib/use-private-cache-epoch';
import { useApiClient } from '../../providers/api-provider';
import { AccountLogoutButton } from '../auth/AccountLogoutButton';
import { REPORT_REASON_LABEL } from '../commerce/order-view';
import { AdminReviewOrders } from './AdminReviewOrders';
import { AdminOrderCorrection } from './AdminOrderCorrection';
import { AdminReasonAction } from './AdminReasonAction';
import { ownsCommerceAdminSession } from './admin-session';

const queueKey = adminKeys.commerce('reports:OPEN');
type ReportsPage = { reports: AdminReport[]; nextCursor: string | null };

export function AdminCommerceScreen() {
  const client = useQueryClient(),
    epoch = usePrivateCacheEpoch(client);
  return (
    <AppShell>
      {privateCommerceAccessBlocked(client) ? (
        <PrivateCommerceAccessStatus />
      ) : ownsCommerceAdminSession(client, epoch) ? (
        <CommerceQueue key={epoch} epoch={epoch} />
      ) : (
        <AppText role="body">Требуется доступ администратора.</AppText>
      )}
    </AppShell>
  );
}

function CommerceQueue({ epoch }: { epoch: number }) {
  const client = useQueryClient(),
    api = useApiClient(),
    router = useRouter(),
    { reserve } = useDockInset();
  const [typed, setTyped] = useState(''),
    [selected, setSelected] = useState<string | null>(null);
  const reports = usePrivatePages({
    queryKey: queueKey,
    allowed: () => ownsCommerceAdminSession(client, epoch),
    read: (cursor, signal) =>
      api.commerce.listReports(
        { status: 'OPEN', limit: 20, ...(cursor ? { cursor } : {}) },
        { signal },
      ),
  });
  function select(id: string) {
    setTyped(id);
    setSelected(id);
  }
  function isOpen(report: AdminReport) {
    const state = client.getQueryState<InfiniteData<ReportsPage>>(queueKey);
    return (
      state?.status === 'success' &&
      state.data?.pages.some((page) =>
        page.reports.some(
          (r) =>
            r.id === report.id &&
            r.orderPublicId === report.orderPublicId &&
            r.status === 'OPEN',
        ),
      ) === true
    );
  }
  const rows = reports.pages?.flatMap((page) => page.reports) ?? [];
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        gap: designTokens.space.x4,
        paddingBottom: reserve,
      }}
    >
      <PageHeader
        title="Сделки и жалобы"
        description="Решение по жалобе и исправление исхода сделки сохраняются отдельно."
      />
      <TextButton label="К модерации" onPress={() => router.push('/admin')} />
      <AccountLogoutButton />
      <AppText role="label">Поиск сделки</AppText>
      <TextField
        label="Публичный ID сделки"
        value={typed}
        onChangeText={(text) => {
          setTyped(text);
          setSelected(null);
        }}
        maxLength={11}
      />
      <SecondaryButton
        label="Найти сделку"
        disabled={!/^[A-Za-z0-9_-]{11}$/.test(typed.trim())}
        onPress={() => select(typed.trim())}
      />
      {selected ? (
        <AdminOrderCorrection key={selected} id={selected} epoch={epoch} />
      ) : null}
      <AdminReviewOrders epoch={epoch} selectOrder={select} />
      <AppText role="label">Открытые жалобы</AppText>
      {reports.isError ? (
        <>
          <AppText role="body">
            {rows.length ? 'Не удалось обновить жалобы.' : 'Жалобы недоступны.'}
          </AppText>
          <TextButton
            label="Повторить загрузку"
            disabled={reports.isFetching}
            onPress={() => void reports.retryList()}
          />
        </>
      ) : reports.isPending ? (
        <AppText role="body">Загрузка жалоб…</AppText>
      ) : rows.length === 0 ? (
        <AppText role="body">Нет открытых жалоб.</AppText>
      ) : null}
      {rows.map((report) => (
        <View
          key={report.id}
          testID={'report-' + report.id}
          style={{ gap: designTokens.space.x2 }}
        >
          <AppText role="label">
            {report.reporterRole === 'buyer' ? 'Покупатель' : 'Автор'} ·{' '}
            {REPORT_REASON_LABEL[report.reason]} · {report.orderPublicId}
          </AppText>
          {report.text ? <AppText role="body">{report.text}</AppText> : null}
          <TextButton
            label="Открыть сделку"
            onPress={() => select(report.orderPublicId)}
          />
          {!reports.isError &&
            (['UPHELD', 'REJECTED'] as const).map((status) => (
              <AdminReasonAction
                key={status}
                label={
                  status === 'UPHELD'
                    ? 'Подтвердить жалобу'
                    : 'Отклонить жалобу'
                }
                description={`Жалоба ${report.id} по сделке ${report.orderPublicId}. Исход сделки не изменится.`}
                isCurrent={() => isOpen(report)}
                apply={(adminNote) =>
                  api.commerce.resolveReport(report.id, { status, adminNote })
                }
                refresh={() => client.invalidateQueries({ queryKey: queueKey })}
              />
            ))}
        </View>
      ))}
      {!reports.isError && reports.hasNextPage ? (
        <SecondaryButton
          label="Ещё жалобы"
          disabled={reports.isFetching}
          onPress={() => void reports.fetchNextPage()}
        />
      ) : null}
    </ScrollView>
  );
}
