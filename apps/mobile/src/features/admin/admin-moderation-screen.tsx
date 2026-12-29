import { useRef } from 'react';
import { FlatList, View } from 'react-native';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import {
  adminModerationFilterSchema,
  type AdminQueueQuery,
} from '@bidplace/contracts';
import type { ApiClient } from '@bidplace/api-client';
import { designTokens } from '@bidplace/design-tokens';
import { AppShell } from '../../components/layout';
import { useDockInset } from '../../components/layout/use-dock-inset';
import { FigmaTabs } from '../../components/figma/FigmaTabs';
import {
  AppText,
  MotionPressable,
  PageHeader,
  SecondaryButton,
  TextField,
} from '../../components/ui';
import { InfrastructurePageStatus } from '../../components/shared/InfrastructurePageStatus';
import { PrivateCommerceAccessStatus } from '../../components/shared/PrivateCommerceAccessStatus';
import { privateCommerceAccessBlocked } from '../../lib/private-commerce-access';
import { adminKeys } from '../../lib/query-cache';
import { useApiClient } from '../../providers/api-provider';
import { useAppTheme } from '../../providers/theme-provider';
import {
  presentEnum,
  productStatusLabels,
  sellerStatusLabels,
} from '../../lib/presentation';
import { PrivateStoryImage } from '../../components/shared/PrivateStoryImage';
import { usePrivateCacheEpoch } from '../../lib/use-private-cache-epoch';
import { AccountLogoutButton } from '../auth/AccountLogoutButton';
import { AdminUsersPanel } from './AdminUsersPanel';
import { ownsAdminSession } from './admin-session';

type Summary = Awaited<
  ReturnType<ApiClient['admin']['listProductSummaries']>
>['items'][number];
const tabs = [
  { value: 'works', label: 'Работы' },
  { value: 'authors', label: 'Авторы' },
  { value: 'users', label: 'Пользователи' },
];
const filters = [
  { value: 'PENDING_REVIEW', label: 'На проверке' },
  { value: 'DRAFT', label: 'Исправления' },
  { value: 'APPROVED', label: 'Одобрены' },
  { value: 'ALL', label: 'Все' },
];

export function AdminModerationScreen() {
  const client = useQueryClient();
  const epoch = usePrivateCacheEpoch(client);
  if (privateCommerceAccessBlocked(client))
    return (
      <AppShell>
        <PrivateCommerceAccessStatus />
      </AppShell>
    );
  if (!ownsAdminSession(client, epoch))
    return (
      <AppShell>
        <InfrastructurePageStatus status="loading" onRetry={() => undefined} />
      </AppShell>
    );
  return <AdminModerationQueue key={epoch} epoch={epoch} />;
}

function AdminModerationQueue({ epoch }: { epoch: number }) {
  const client = useQueryClient();
  const api = useApiClient();
  const router = useRouter();
  const params = useLocalSearchParams<{
    section?: string;
    filter?: string;
    q?: string;
  }>();
  const section = tabs.some((tab) => tab.value === params.section)
    ? params.section!
    : 'works';
  const parsed = adminModerationFilterSchema.safeParse(
    params.filter ?? 'PENDING_REVIEW',
  );
  const filter = parsed.success ? parsed.data : 'PENDING_REVIEW';
  const search = params.q ?? '';
  const searchError = search.trim().length > 200;
  const { reserve } = useDockInset();
  const list = useRef<FlatList<Summary>>(null);
  const query = useInfiniteQuery({
    queryKey: adminKeys.queue(section, filter, search.trim()),
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam, signal }) => {
      if (!ownsAdminSession(client, epoch))
        throw new Error('Admin session changed');
      const input: Partial<AdminQueueQuery> = {
        filter,
        search: search.trim() || undefined,
        limit: 15,
        ...(pageParam ? { cursor: pageParam } : {}),
      };
      const result = await (section === 'authors'
        ? api.admin.listSellerSummaries(input, { signal })
        : api.admin.listProductSummaries(input, { signal }));
      if (!ownsAdminSession(client, epoch))
        throw new Error('Admin session changed');
      return result;
    },
    enabled: section !== 'users' && !searchError,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const header = (
    <View
      style={{
        gap: designTokens.space.x4,
        paddingTop: designTokens.space.x4,
        paddingBottom: designTokens.space.x4,
      }}
    >
      <PageHeader title="Модерация" description="Проверка работ и авторов" />
      <SecondaryButton
        label="Сделки и жалобы"
        onPress={() => router.push('/admin/commerce')}
      />
      <AccountLogoutButton />
      <FigmaTabs
        selection
        tabs={tabs}
        value={section}
        onChange={(value) => {
          router.setParams({ section: value });
          list.current?.scrollToOffset({ offset: 0 });
        }}
        label="Раздел модерации"
        panelId="moderation-section"
      />
      {section !== 'users' ? (
        <>
          <TextField
            label="Поиск в очереди"
            value={search}
            onChangeText={(q) => router.setParams({ q })}
            error={searchError ? 'Поиск не длиннее 200 символов' : undefined}
          />
          <FigmaTabs
            selection
            tabs={filters}
            value={filter}
            onChange={(value) => {
              router.setParams({ filter: value });
              list.current?.scrollToOffset({ offset: 0 });
            }}
            label="Статус проверки"
            panelId="moderation-filter"
          />
        </>
      ) : null}
    </View>
  );
  return (
    <AppShell>
      <FlatList
        ref={list}
        keyExtractor={(item) => item.id}
        data={section === 'users' ? [] : items}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{
          paddingBottom: reserve,
          gap: designTokens.space.x3,
          flexGrow: 1,
        }}
        ListHeaderComponent={header}
        renderItem={({ item }) => (
          <QueueCard
            item={item}
            authEpoch={epoch}
            section={section === 'authors' ? 'authors' : 'products'}
          />
        )}
        ListEmptyComponent={
          section === 'users' ? (
            <AdminUsersPanel epoch={epoch} />
          ) : searchError ? null : query.isPending || query.isError ? (
            <InfrastructurePageStatus
              status={query.isError ? 'error' : 'loading'}
              onRetry={() => void query.refetch()}
            />
          ) : (
            <AppText role="body">Заявок по выбранным условиям нет.</AppText>
          )
        }
        ListFooterComponent={
          section !== 'users' ? (
            <View style={{ gap: designTokens.space.x3 }}>
              {query.isError && items.length ? (
                <AppText
                  role="bodySmall"
                  tone="danger"
                  accessibilityRole="alert"
                >
                  Не удалось обновить очередь. Загруженные заявки сохранены.
                </AppText>
              ) : null}
              {query.hasNextPage ? (
                <SecondaryButton
                  label={
                    query.isFetchNextPageError
                      ? 'Повторить загрузку'
                      : 'Загрузить ещё'
                  }
                  loading={query.isFetchingNextPage}
                  onPress={() => void query.fetchNextPage()}
                />
              ) : query.isError && items.length ? (
                <SecondaryButton
                  label="Повторить загрузку"
                  onPress={() => void query.refetch()}
                />
              ) : null}
            </View>
          ) : null
        }
      />
    </AppShell>
  );
}

function QueueCard({
  item,
  section,
  authEpoch,
}: {
  item: Summary;
  section: 'authors' | 'products';
  authEpoch: number;
}) {
  const palette = useAppTheme();
  const thumb = item.thumbnail;
  const photoStyle = {
    width: 80,
    height: 104,
    borderRadius: designTokens.radius.image,
  };
  return (
    <Link
      href={{
        pathname:
          section === 'products'
            ? '/admin/products/[id]'
            : '/admin/authors/[id]',
        params: { id: item.id },
      }}
      asChild
    >
      <MotionPressable
        accessibilityRole="link"
        accessibilityLabel={`Проверить: ${item.label ?? 'Без названия'}`}
        preset="card"
        style={{
          flexDirection: 'row',
          gap: designTokens.space.x3,
          padding: designTokens.space.x3,
          borderRadius: designTokens.radius.image,
          borderWidth: 1,
          borderColor: palette.border,
          backgroundColor: palette.surface,
        }}
      >
        {thumb ? (
          <PrivateStoryImage
            mediaAssetId={thumb.id}
            authEpoch={authEpoch}
            label={item.label ?? 'Фото'}
            style={photoStyle}
          />
        ) : (
          <View style={photoStyle}>
            <AppText role="caption" tone="secondary">
              Нет фото
            </AppText>
          </View>
        )}
        <View style={{ flex: 1, minWidth: 0, gap: designTokens.space.x1 }}>
          <AppText role="label" numberOfLines={2}>
            {item.label ?? 'Без названия'}
          </AppText>
          {item.author ? (
            <AppText role="bodySmall" numberOfLines={1}>
              {item.author.fullName} · @{item.author.slug}
            </AppText>
          ) : null}
          <AppText role="caption" tone="secondary">
            {new Date(item.updatedAt).toLocaleString('ru-RU')}
          </AppText>
          <AppText role="bodySmall">
            {presentEnum(
              item.status,
              section === 'products' ? productStatusLabels : sellerStatusLabels,
              'Статус неизвестен',
            )}
          </AppText>
        </View>
      </MotionPressable>
    </Link>
  );
}
