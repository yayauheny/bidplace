import { useRef, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { SellerProfile } from '@bidplace/contracts';
import { ApiClientError, type ApiClient } from '@bidplace/api-client';
import { designTokens } from '@bidplace/design-tokens';
import { FormPageShell, FormPageColumns } from '../../components/layout';
import { BackButton } from '../../components/figma/BackButton';
import { FigmaTabs } from '../../components/figma/FigmaTabs';
import {
  AppDialog,
  AppText,
  FormSection,
  PageHeader,
  PrimaryButton,
  SecondaryButton,
  TextField,
} from '../../components/ui';
import { InfrastructurePageStatus } from '../../components/shared/InfrastructurePageStatus';
import { PrivateCommerceAccessStatus } from '../../components/shared/PrivateCommerceAccessStatus';
import { privateCommerceAccessBlocked } from '../../lib/private-commerce-access';
import { PrivateStoryImage } from '../../components/shared/PrivateStoryImage';
import { useApiClient } from '../../providers/api-provider';
import { adminKeys, invalidateWorkSurfaces } from '../../lib/query-cache';
import { ownsAdminSession } from './admin-session';
import { usePrivateCacheEpoch } from '../../lib/use-private-cache-epoch';
import { getUserFacingErrorMessage } from '../../errors';
import {
  presentEnum,
  productStatusLabels,
  sellerStatusLabels,
} from '../../lib/presentation';

type Action = 'APPROVED' | 'DRAFT' | 'ARCHIVED' | 'SUSPENDED';
const labels: Record<Action, string> = {
  APPROVED: 'Одобрить',
  DRAFT: 'Вернуть на исправление',
  ARCHIVED: 'Скрыть работу',
  SUSPENDED: 'Приостановить автора',
};
const tabs = [
  { value: 'preview', label: 'Просмотр' },
  { value: 'history', label: 'История' },
];

type DetailProps = { id: string; kind: 'products' | 'authors' };
export function AdminModerationDetail(props: DetailProps) {
  const client = useQueryClient();
  const epoch = usePrivateCacheEpoch(client);
  if (privateCommerceAccessBlocked(client))
    return (
      <FormPageShell hideDock>
        <PrivateCommerceAccessStatus />
      </FormPageShell>
    );
  if (!ownsAdminSession(client, epoch))
    return (
      <FormPageShell hideDock>
        <InfrastructurePageStatus status="loading" onRetry={() => undefined} />
      </FormPageShell>
    );
  return (
    <AdminModerationRecord
      key={`${epoch}:${props.kind}:${props.id}`}
      {...props}
      epoch={epoch}
    />
  );
}
function AdminModerationRecord({
  id,
  kind,
  epoch,
}: DetailProps & { epoch: number }) {
  const api = useApiClient(),
    router = useRouter(),
    client = useQueryClient();
  const [tab, setTab] = useState('preview'),
    [intent, setIntent] = useState<{
      action: Action;
      expectedVersion: number;
      epoch: number;
    } | null>(null),
    [reason, setReason] = useState(''),
    [error, setError] = useState<string | null>(null),
    [stale, setStale] = useState(false);
  const saving = useRef(false),
    queryKey = adminKeys.detail(kind, id);
  const query = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      if (!ownsAdminSession(client, epoch))
        throw new Error('Admin session changed');
      const result =
        kind === 'products'
          ? ({
              kind,
              data: await api.admin.getProductDetail(id, { signal }),
            } as const)
          : ({
              kind,
              data: await api.admin.getSellerDetail(id, { signal }),
            } as const);
      if (!ownsAdminSession(client, epoch))
        throw new Error('Admin session changed');
      return result;
    },
    refetchOnMount: 'always',
  });
  const history = useInfiniteQuery({
    queryKey: adminKeys.history(kind, id),
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam, signal }) => {
      if (!ownsAdminSession(client, epoch))
        throw new Error('Admin session changed');
      const result = await (kind === 'products'
        ? api.admin.getProductHistory(
            id,
            { limit: 20, ...(pageParam ? { cursor: pageParam } : {}) },
            { signal },
          )
        : api.admin.getSellerHistory(
            id,
            { limit: 20, ...(pageParam ? { cursor: pageParam } : {}) },
            { signal },
          ));
      if (!ownsAdminSession(client, epoch))
        throw new Error('Admin session changed');
      return result;
    },
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: tab === 'history',
  });
  const decision = useMutation({
    mutationFn: async (input: {
      action: Action;
      expectedVersion: number;
      reason: string;
      epoch: number;
    }) => {
      if (!ownsAdminSession(client, input.epoch))
        throw new Error('Admin session changed');
      const request = {
        expectedVersion: input.expectedVersion,
        reason: input.reason.trim() || undefined,
      };
      if (kind === 'products') {
        if (input.action === 'SUSPENDED')
          throw new Error('Недоступное действие');
        return api.admin.updateProductStatus(id, {
          ...request,
          status: input.action,
        });
      }
      if (input.action === 'ARCHIVED') throw new Error('Недоступное действие');
      return api.admin.updateSellerStatus(id, {
        ...request,
        status: input.action,
      });
    },
    onSuccess: (_, vars) => {
      if (!ownsAdminSession(client, vars.epoch)) return;
      setIntent(null);
      setError(null);
      setReason('');
      void client.invalidateQueries({ queryKey: adminKeys.queueRoot });
      void client.invalidateQueries({ queryKey });
      void client.invalidateQueries({ queryKey: adminKeys.history(kind, id) });
      void invalidateWorkSurfaces(client);
    },
    onError: (cause, vars) => {
      if (!ownsAdminSession(client, vars.epoch)) return;
      setError(
        getUserFacingErrorMessage(cause, 'Не удалось сохранить решение'),
      );
      if (cause instanceof ApiClientError && cause.status === 409)
        setStale(true);
    },
    onSettled: () => {
      saving.current = false;
    },
  });
  if (query.isLoading || query.isError || !query.data)
    return (
      <FormPageShell hideDock>
        <BackButton onPress={() => router.back()} />
        <InfrastructurePageStatus
          status={query.isLoading ? 'loading' : 'error'}
          onRetry={() => void query.refetch()}
        />
      </FormPageShell>
    );
  const data = query.data,
    entity = data.data.entity;
  const actions: Action[] =
    entity.status === 'PENDING_REVIEW'
      ? [
          'APPROVED',
          'DRAFT',
          ...(kind === 'authors'
            ? ['SUSPENDED' as const]
            : ['ARCHIVED' as const]),
        ]
      : entity.status === 'APPROVED'
        ? [kind === 'authors' ? 'SUSPENDED' : 'ARCHIVED']
        : entity.status === 'SUSPENDED' && kind === 'authors'
          ? ['APPROVED']
          : [];
  const open = (action: Action) => {
    if (!ownsAdminSession(client, epoch)) return;
    setIntent({ action, expectedVersion: entity.contentVersion, epoch });
    setReason('');
    setError(null);
    setStale(false);
  };
  const confirm = () => {
    if (
      !intent ||
      !ownsAdminSession(client, intent.epoch) ||
      saving.current ||
      stale ||
      (intent.action !== 'APPROVED' && !reason.trim())
    )
      return;
    saving.current = true;
    decision.mutate({ ...intent, reason });
  };
  return (
    <FormPageShell hideDock>
      <BackButton onPress={() => router.back()} />
      <PageHeader
        title={
          data.kind === 'authors'
            ? (data.data.entity.fullName ?? 'Автор')
            : (data.data.entity.title ?? 'Работа')
        }
      />
      <AppText role="bodySmall">
        {presentEnum(
          entity.status,
          kind === 'authors' ? sellerStatusLabels : productStatusLabels,
          'Статус неизвестен',
        )}{' '}
        · версия {entity.contentVersion}
      </AppText>
      {entity.lastModerationReason ? (
        <AppText role="bodySmall" tone="danger">
          {entity.lastModerationReason}
        </AppText>
      ) : null}
      {entity.status === 'APPROVED' && !entity.publicationReady ? (
        <AppText role="bodySmall" tone="secondary">
          Подготовка публикации
        </AppText>
      ) : null}
      {data.data.hasBlockingSale ? (
        <AppText role="bodySmall" tone="danger">
          Есть действующая продажа или сделка. Ручная проверка обязательна.
        </AppText>
      ) : null}
      <FigmaTabs
        tabs={tabs}
        value={tab}
        onChange={setTab}
        label="Информация о заявке"
        panelId="admin-detail"
      />
      {tab === 'preview' ? (
        <>
          {data.kind === 'authors' ? (
            <AuthorPreview author={data.data.entity} epoch={epoch} />
          ) : (
            <WorkPreview detail={data.data} epoch={epoch} />
          )}
          {actions.map((action) => (
            <PrimaryButton
              key={action}
              label={labels[action]}
              disabled={
                decision.isPending ||
                (data.data.hasBlockingSale &&
                  action !== 'SUSPENDED' &&
                  action !== 'ARCHIVED')
              }
              onPress={() => open(action)}
            />
          ))}
          <SecondaryButton
            label="Обновить"
            onPress={() => void query.refetch()}
          />
        </>
      ) : (
        <FormSection title="История модерации">
          {history.isLoading || history.isError ? (
            <InfrastructurePageStatus
              status={history.isLoading ? 'loading' : 'error'}
              onRetry={() => void history.refetch()}
            />
          ) : null}
          {history.data?.pages
            .flatMap((page) => page.events)
            .map((item) => (
              <View key={item.id} style={{ gap: designTokens.space.x1 }}>
                <AppText role="label">
                  {item.oldStatus ?? '—'} → {item.newStatus ?? '—'}
                </AppText>
                <AppText role="caption">
                  {new Date(item.createdAt).toLocaleString('ru-RU')}
                </AppText>
                <AppText role="bodySmall" tone="secondary">
                  {item.actor?.slug
                    ? `@${item.actor.slug}`
                    : (item.actorUserId ?? 'Система')}
                </AppText>
                {item.reason ? (
                  <AppText role="bodySmall">{item.reason}</AppText>
                ) : null}
              </View>
            ))}
          {!history.isLoading &&
          !history.isError &&
          !history.data?.pages.some((page) => page.events.length) ? (
            <AppText role="bodySmall">Решений пока нет.</AppText>
          ) : null}
          {history.hasNextPage ? (
            <SecondaryButton
              label="Загрузить ещё"
              loading={history.isFetchingNextPage}
              onPress={() => void history.fetchNextPage()}
            />
          ) : null}
        </FormSection>
      )}
      <AppDialog
        open={Boolean(intent)}
        title={intent ? labels[intent.action] : 'Решение'}
        description={
          data.data.hasBlockingSale &&
          (intent?.action === 'SUSPENDED' || intent?.action === 'ARCHIVED')
            ? 'Открытые продажи будут сняты, в том числе аукционы со ставками. Действующие сделки останутся открытыми для ручной проверки.'
            : 'Решение применяется к версии, которую вы проверили.'
        }
        onClose={() => {
          if (!decision.isPending) setIntent(null);
        }}
      >
        {intent?.action !== 'APPROVED' ? (
          <TextField
            label="Причина решения"
            required
            value={reason}
            onChangeText={setReason}
            editable={!decision.isPending && !stale}
            multiline
          />
        ) : null}
        {error ? (
          <AppText role="bodySmall" tone="danger">
            {error}
          </AppText>
        ) : null}
        {stale ? (
          <SecondaryButton
            label="Обновить и проверить заново"
            onPress={() => {
              setIntent(null);
              void query.refetch();
            }}
          />
        ) : (
          <PrimaryButton
            label={intent ? labels[intent.action] : 'Подтвердить'}
            loading={decision.isPending}
            disabled={
              !intent || (intent.action !== 'APPROVED' && !reason.trim())
            }
            onPress={confirm}
          />
        )}
        <SecondaryButton
          label="Отмена"
          disabled={decision.isPending}
          onPress={() => setIntent(null)}
        />
      </AppDialog>
    </FormPageShell>
  );
}
function Facts({
  values,
}: {
  values: ReadonlyArray<readonly [string, string | number | null | undefined]>;
}) {
  return (
    <>
      {values.map(([label, value]) => (
        <View key={label} style={{ gap: designTokens.space.x1 }}>
          <AppText role="label">{label}</AppText>
          <AppText role="bodySmall">{value ?? 'Не указано'}</AppText>
        </View>
      ))}
    </>
  );
}
function AuthorPreview({
  author,
  epoch,
}: {
  author: SellerProfile;
  epoch: number;
}) {
  return (
    <FormPageColumns
      sidebarFirstOnCompact
      sidebar={
        author.avatar ? (
          <PrivateStoryImage
            mediaAssetId={author.avatar.id}
            authEpoch={epoch}
            label="Фото автора"
            style={{
              width: '100%',
              aspectRatio: 1,
              borderRadius: designTokens.radius.image,
            }}
          />
        ) : null
      }
    >
      <FormSection title="Данные автора">
        <Facts
          values={[
            ['Имя', author.fullName],
            ['Никнейм', author.slug],
            ['Страна', author.country],
            ['Город', author.city],
            ['Направление', author.discipline],
            ['Биография', author.biography],
            ['Telegram', author.telegramUrl],
            ['Instagram', author.instagramUrl],
            ['Сайт', author.websiteUrl],
            ['Email', author.publicEmail],
          ]}
        />
      </FormSection>
    </FormPageColumns>
  );
}
type WorkDetail = Awaited<ReturnType<ApiClient['admin']['getProductDetail']>>;
function WorkPreview({ detail, epoch }: { detail: WorkDetail; epoch: number }) {
  const { entity: product, author, category } = detail;
  const authorLabel =
    [author.fullName, author.slug ? `@${author.slug}` : null]
      .filter(Boolean)
      .join(' · ') || author.id;
  return (
    <>
      <FormSection title="Изображения">
        {product.images.map((image) => (
          <PrivateStoryImage
            key={image.id}
            mediaAssetId={image.id}
            authEpoch={epoch}
            label="Фото работы"
            style={{
              width: '100%',
              aspectRatio: designTokens.ratio.productPortrait,
              borderRadius: designTokens.radius.image,
            }}
          />
        ))}
      </FormSection>
      <FormSection title="Данные работы">
        <Facts
          values={[
            ['Название', product.title],
            ['Автор', authorLabel],
            ['Категория', category?.name],
            ['Описание', product.story],
            ['Техника', product.technique],
            ['Материалы', product.materials],
            ['Размеры', product.dimensions],
            ['Год', product.year],
            ['Состояние', product.condition],
            ['Тираж', product.uniqueness],
            ['Происхождение', product.provenance],
            ['Передача', product.deliveryInfo],
          ]}
        />
        <SecondaryButton
          label="Профиль автора"
          href={`/admin/authors/${author.id}`}
        />
      </FormSection>
      {product.storyBlocks.length ? (
        <FormSection title="История создания">
          {product.storyBlocks.map((block) =>
            block.type === 'IMAGE' ? (
              <PrivateStoryImage
                key={block.id}
                mediaAssetId={block.mediaAssetId}
                authEpoch={epoch}
                label={block.altText ?? 'Фото истории'}
                style={{
                  width: '100%',
                  aspectRatio: designTokens.ratio.productPortrait,
                  borderRadius: designTokens.radius.image,
                }}
              />
            ) : (
              <AppText
                key={block.id}
                role={block.type === 'HEADING' ? 'label' : 'bodySmall'}
              >
                {block.text}
              </AppText>
            ),
          )}
        </FormSection>
      ) : null}
    </>
  );
}
