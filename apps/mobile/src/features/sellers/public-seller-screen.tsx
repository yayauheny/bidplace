import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
  useAnimatedScrollHandler,
  useSharedValue,
} from 'react-native-reanimated';
import { ScrollView, View } from 'react-native';

import { ApiClientError } from '@bidplace/api-client';
import { designTokens } from '@bidplace/design-tokens';

import { useDesktopNavigation } from '../../components/layout/public-navigation';
import { PageScrollView } from '../../components/layout/PageScrollView';
import { AppShell, navigateBack } from '../../components/layout';
import { InfrastructureErrorState } from '../../components/shared/InfrastructureErrorState';
import { InfrastructurePageStatus } from '../../components/shared/InfrastructurePageStatus';
import { infrastructurePageFetchStatus } from '../../components/shared/infrastructure-page-status';
import { AppDialog } from '../../components/ui/AppDialog';
import { AppText, PageState, PrimaryButton } from '../../components/ui';
import { useSellerCapability } from '../../hooks/use-seller-capability';
import { retryTransientPublicQuery } from '../../lib/query-retry';
import {
  categoryKeys,
  invalidateWorkSurfaces,
  currentAuthEpoch,
  canWritePrivateCache,
} from '../../lib/query-cache';
import { usePrivateCacheEpoch } from '../../lib/use-private-cache-epoch';
import { useApiClient } from '../../providers/api-provider';

import { useAuthorWorks } from './use-author-works';
import { authorWorksArePending } from './public-author-works-state';
import { FigmaChoiceChip } from '../../components/figma/FigmaChoiceChip';
import { FigmaButton } from '../../components/figma/FigmaButton';
import { FilterOptionRow } from '../../components/figma/FilterOptionRow';
import { FilterSheet } from '../../components/figma/FilterSheet';
import { useAppTheme } from '../../providers/theme-provider';
import {
  PaddedGrid,
  gridColumnsFromWidth,
} from '../../components/figma/PaddedGrid';

import { AuthorAbout } from './AuthorAbout';
import { CreatorWorkCard } from './CreatorWorkCard';
import { CreatorHeader } from './CreatorHeader';

import { type AuthorPublicTab } from './author-public-tabs';

const categorySheetBottomSpace = 20; // Current Figma 4594:35522

export function PublicSellerScreen({
  slug,
  sort = 'newest',
  category,
  categoryIds,
}: {
  slug: string;
  sort?: 'newest' | 'oldest';
  category?: string;
  categoryIds?: string[];
}) {
  const palette = useAppTheme();
  const desktop = useDesktopNavigation();
  const api = useApiClient();
  const router = useRouter();
  const queryClient = useQueryClient();
  const capability = useSellerCapability();
  const panelId = useId();
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });
  const [tab, setTab] = useState<AuthorPublicTab>('works');
  const [contentWidth, setContentWidth] = useState(0);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const authEpoch = usePrivateCacheEpoch(queryClient);
  const [hideSelection, setPendingHide] = useState<{
    id: string;
    expectedVersion: number;
    epoch: number;
  } | null>(null);
  const pendingHide = hideSelection?.epoch === authEpoch ? hideSelection : null;
  const [filterOpen, setFilterOpen] = useState(false);
  const selectedCategories = categoryIds?.length
    ? categoryIds
    : category
      ? [category]
      : [];
  const [draftCategories, setDraftCategories] =
    useState<string[]>(selectedCategories);
  const categories = useQuery({
    queryKey: categoryKeys.all,
    queryFn: ({ signal }) => api.categories.list({ signal }),
    retry: retryTransientPublicQuery,
  });
  const query = useAuthorWorks(slug, sort, category, categoryIds);
  const firstPage = query.data?.pages[0];
  const works = query.data?.pages.flatMap((page) => page.works) ?? [];
  const author = firstPage?.author;
  const worksPending = authorWorksArePending(query);
  const isOwner = Boolean(
    author &&
    capability.profile?.slug === author.slug &&
    capability.status === 'APPROVED',
  );
  const hideWork = useMutation({
    mutationFn: ({
      id,
      expectedVersion,
      epoch,
    }: {
      id: string;
      expectedVersion: number;
      epoch: number;
    }) => {
      if (!canWritePrivateCache(queryClient, epoch))
        throw new Error('Private cache is closed');
      return api.portfolio.hideWork(id, expectedVersion);
    },
    onSuccess: (_result, vars) => {
      if (!canWritePrivateCache(queryClient, vars.epoch)) return;
      setPendingHide(null);
      void invalidateWorkSurfaces(queryClient, { sellerSlug: slug });
    },
  });

  const getHideIntent = useMutation({
    mutationFn: async (id: string) => {
      const epoch = currentAuthEpoch(queryClient);
      const { product } = await api.sellers.getProduct(id);
      if (!canWritePrivateCache(queryClient, epoch))
        throw new Error('Private cache is closed');
      return { id, expectedVersion: product.contentVersion, epoch };
    },
    onSuccess: (intent) => {
      if (canWritePrivateCache(queryClient, intent.epoch))
        setPendingHide(intent);
    },
  });
  const pageStatus = infrastructurePageFetchStatus(query);
  if (
    query.isError &&
    pageStatus !== 'loading' &&
    query.error instanceof ApiClientError &&
    query.error.kind === 'not_found'
  ) {
    return (
      <AppShell contentLayout="bleed">
        <View style={{ flex: 1, position: 'relative', overflow: 'visible' }}>
          <PageScrollView
            animated
            onScroll={onScroll}
            scrollEventThrottle={16}
            showsVerticalScrollIndicator={false}
          >
            <PageState
              title="Автор не найден"
              message="Профиль больше недоступен."
            />
          </PageScrollView>
        </View>
      </AppShell>
    );
  }
  if (pageStatus !== 'ready' || !firstPage || !author) {
    return (
      <AppShell contentLayout="bleed">
        <View style={{ flex: 1, position: 'relative', overflow: 'visible' }}>
          <PageScrollView
            animated
            onScroll={onScroll}
            scrollEventThrottle={16}
            showsVerticalScrollIndicator={false}
          >
            <InfrastructurePageStatus
              status={pageStatus === 'loading' ? 'loading' : 'error'}
              onRetry={() => void query.refetch()}
            />
          </PageScrollView>
        </View>
      </AppShell>
    );
  }

  const filters =
    tab === 'works' ? (
      categories.isError ? (
        <PrimaryButton
          label="Повторить загрузку категорий"
          onPress={() => void categories.refetch()}
        />
      ) : (
        <ScrollView
          horizontal
          testID="creator-filter-strip"
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: designTokens.space.x2,
            paddingRight: designTokens.layout.gutter,
          }}
        >
          <FigmaButton
            label={
              selectedCategories.length
                ? `Категория ${selectedCategories.length}`
                : 'Категория'
            }
            icon="arrow-right-01"
            iconPosition="right"
            variant="outline"
            disabled={!categories.data}
            onPress={() => {
              setDraftCategories(selectedCategories);
              setFilterOpen(true);
            }}
          />
          {selectedCategories.map((id) => (
            <FigmaChoiceChip
              key={id}
              label={
                categories.data?.categories.find((item) => item.id === id)
                  ?.name ?? 'Категория'
              }
              selected
              removable
              onPress={() => {
                setDraftCategories(selectedCategories);
                setFilterOpen(true);
              }}
              onRemove={() => {
                const next = selectedCategories.filter(
                  (current) => current !== id,
                );
                router.setParams({
                  categories: next.length ? next.join(',') : undefined,
                  category: undefined,
                });
              }}
            />
          ))}
        </ScrollView>
      )
    ) : null;

  return (
    <AppShell contentLayout="bleed">
      <View style={{ flex: 1, position: 'relative', overflow: 'visible' }}>
        <PageScrollView
          animated
          onScroll={onScroll}
          scrollEventThrottle={16}
          testID="creator-scroll"
          contentContainerStyle={{
            paddingBottom: 0,
            overflow: 'visible',
          }}
          showsVerticalScrollIndicator={false}
        >
          <CreatorHeader
            toolbar={filters}
            scrollY={scrollY}
            profile={author}
            onBack={() => navigateBack(router, { fallbackHref: '/authors' })}
            tabs={[
              {
                value: 'works',
                label: 'Работы',
              },
              { value: 'about', label: 'Об авторе' },
            ]}
            tab={tab}
            onTabChange={(value) =>
              setTab(value === 'about' ? 'about' : 'works')
            }
            panelId={panelId}
            isOwner={isOwner}
            onUnavailable={setUnavailable}
          />

          <View
            testID="author-content"
            onLayout={(event) =>
              setContentWidth(event.nativeEvent.layout.width)
            }
            nativeID={panelId}
            role="tabpanel"
            aria-labelledby={`${panelId}-${tab}`}
            style={{
              backgroundColor: palette.canvas,
              paddingTop:
                tab === 'about'
                  ? designTokens.space.authorHeaderBottom
                  : desktop
                    ? designTokens.space.x8
                    : designTokens.space.sectionGap,
              gap: designTokens.space.authorSectionGap,
            }}
          >
            {tab === 'about' ? (
              <AuthorAbout author={author} />
            ) : worksPending ? (
              <PageState title="Загружаем работы…" loading />
            ) : query.isError ? (
              <InfrastructureErrorState
                presentation="inline"
                onRetry={() => void query.refetch()}
              />
            ) : works.length === 0 ? (
              <PageState
                title={
                  selectedCategories.length
                    ? 'В выбранных категориях пока нет работ'
                    : 'У автора пока нет опубликованных работ'
                }
              />
            ) : (
              <>
                <View
                  style={{
                    width: '100%',
                    gap: designTokens.space.x8,
                  }}
                >
                  <PaddedGrid
                    items={works}
                    columns={gridColumnsFromWidth(contentWidth, {
                      minCardWidth: designTokens.size.coverWidth,
                      gap: designTokens.space.x3,
                      max: 4,
                    })}
                    gap={designTokens.space.x3}
                    keyExtractor={(item) => item.work.publicId}
                    renderItem={(item) => (
                      <CreatorWorkCard
                        item={item}
                        isOwner={isOwner}
                        onHide={(id) => {
                          if (!getHideIntent.isPending)
                            getHideIntent.mutate(id);
                        }}
                      />
                    )}
                  />
                </View>
                {query.hasNextPage ? (
                  <PrimaryButton
                    label="Смотреть все"
                    width="full"
                    loading={query.isFetchingNextPage}
                    onPress={() => void query.fetchNextPage()}
                  />
                ) : null}
              </>
            )}
          </View>
        </PageScrollView>
        <FilterSheet
          presentation="compact"
          bottomSpace={categorySheetBottomSpace}
          open={filterOpen}
          onClose={() => setFilterOpen(false)}
          title="Категория"
          primaryAction={{
            label: 'Показать работы',
            size: 'pickerAction',
            onPress: () => {
              router.setParams({
                categories: draftCategories.length
                  ? draftCategories.join(',')
                  : undefined,
                category: undefined,
              });
              setFilterOpen(false);
            },
          }}
        >
          {(categories.data?.categories ?? []).map((item) => (
            <FilterOptionRow
              key={item.id}
              label={item.name}
              mode="checkbox"
              selected={draftCategories.includes(item.id)}
              disabled={
                !draftCategories.includes(item.id) &&
                draftCategories.length >= 20
              }
              onPress={() =>
                setDraftCategories((current) =>
                  current.includes(item.id)
                    ? current.filter((id) => id !== item.id)
                    : [...current, item.id],
                )
              }
            />
          ))}
        </FilterSheet>
        <FilterSheet
          presentation="compact"
          open={Boolean(unavailable)}
          title="Скоро появится"
          onClose={() => setUnavailable(null)}
          primaryAction={{
            label: 'Понятно',
            onPress: () => setUnavailable(null),
          }}
        >
          <AppText role="bodySmall">
            {unavailable} пока недоступны. Мы добавим эту возможность позже.
          </AppText>
        </FilterSheet>
        {getHideIntent.isError ? (
          <AppText tone="danger" role="bodySmall">
            Не удалось получить актуальные данные работы.
          </AppText>
        ) : null}
        <AppDialog
          open={Boolean(pendingHide) && isOwner}
          title="Скрыть работу?"
          description="Работа исчезнет из публичного профиля и останется доступна в кабинете."
          onClose={() => setPendingHide(null)}
        >
          {hideWork.isError ? (
            <AppText role="bodySmall" tone="danger">
              Не удалось скрыть работу. Повторите попытку.
            </AppText>
          ) : null}
          <PrimaryButton
            label="Скрыть"
            loading={hideWork.isPending}
            disabled={!pendingHide || hideWork.isPending}
            onPress={() => {
              if (pendingHide && isOwner && !hideWork.isPending)
                hideWork.mutate(pendingHide);
            }}
          />
        </AppDialog>
      </View>
    </AppShell>
  );
}
