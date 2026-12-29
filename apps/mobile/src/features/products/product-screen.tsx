import { PageScrollView } from '../../components/layout/PageScrollView';
import { useEffect, useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { ScrollView, View } from 'react-native';

import { designTokens } from '@bidplace/design-tokens';
import { AppShell } from '../../components/layout';
import { InfrastructurePageStatus } from '../../components/shared/InfrastructurePageStatus';
import {
  AppText,
  PageState,
  ResilientRemoteImage,
  productMediaStyle,
} from '../../components/ui';
import { WorkCoverCard } from '../../components/figma/WorkCoverCard';
import { WorkFactsList } from '../../components/figma/WorkFactsList';
import { FigmaButton } from '../../components/figma/FigmaButton';
import { ShareSheet } from '../../components/figma/ShareSheet';
import { getApiAssetUrl } from '../../lib/environment';
import { portfolioKeys } from '../../lib/query-cache';
import { retryTransientPublicQuery } from '../../lib/query-retry';
import { useApiClient } from '../../providers/api-provider';
import { useAppTheme } from '../../providers/theme-provider';
import { resolvePublicWorkPageState } from './public-work-page-state';
import { resolveWorkTab, workFacts, workTabs } from './work-content';
import { navigateWorkPageBack } from './work-page-back';
import { useWorkSale } from '../commerce/WorkSale';
import { DEAL_STEPS } from '../commerce/LotPanel';
import { WorkHeader } from './WorkHeader';

export function ProductScreen({ publicId }: { publicId: string }) {
  const api = useApiClient();
  const router = useRouter();
  const { tab: requestedTab, sell } = useLocalSearchParams<{
    tab?: string;
    sell?: string;
  }>();
  const panelId = useId();
  const palette = useAppTheme();
  const [shareOpen, setShareOpen] = useState(false);
  const query = useQuery({
    queryKey: portfolioKeys.work(publicId),
    queryFn: ({ signal }) => api.portfolio.getWork(publicId, { signal }),
    retry: retryTransientPublicQuery,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchInterval: 60_000,
  });
  const trade = useWorkSale(publicId, query.data, sell);
  useEffect(() => {
    if (
      !query.data ||
      !requestedTab ||
      (trade.loading && requestedTab === 'delivery')
    )
      return;
    if (
      resolveWorkTab(
        query.data.work.creationStory.blocks,
        requestedTab,
        trade.sale,
      ) !== requestedTab
    )
      router.setParams({ tab: undefined });
  }, [query.data, requestedTab, router, trade.sale, trade.loading]);
  const pageState = resolvePublicWorkPageState(query);
  if (pageState === 'not_found') {
    return (
      <AppShell contentLayout="bleed">
        <PageScrollView>
          <PageState
            title="Работа не найдена"
            message="Работа больше недоступна."
          />
        </PageScrollView>
      </AppShell>
    );
  }
  if (pageState === 'loading' || pageState === 'error' || !query.data)
    return (
      <AppShell contentLayout="bleed">
        <PageScrollView>
          <InfrastructurePageStatus
            status={pageState === 'loading' ? 'loading' : 'error'}
            onRetry={() => void query.refetch()}
          />
        </PageScrollView>
      </AppShell>
    );
  const { work, author, relatedWorks } = query.data;
  const tab = resolveWorkTab(
    work.creationStory.blocks,
    requestedTab,
    trade.sale,
  );
  const gallery = work.images.map((image) => ({
    id: image.id,
    url: image.previewUrl,
    width: image.width,
    height: image.height,
    ...(image.fullUrl
      ? {
          full: {
            url: image.fullUrl,
            width: image.width,
            height: image.height,
          },
        }
      : {}),
  }));
  const storyAsset = (id: string) =>
    [...work.images, ...work.storyImages].find((image) => image.id === id);
  const facts = workFacts(work);
  const related = relatedWorks.filter(
    (item) => item.work.publicId !== publicId,
  );
  const chips = [
    ...new Set(
      [author.city, work.materials, work.technique].filter(
        (value): value is string => Boolean(value),
      ),
    ),
  ];
  return (
    <AppShell contentLayout="bleed">
      <PageScrollView
        testID="product-scroll-view"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: 0,
          gap: designTokens.space.sectionGap,
        }}
      >
        <WorkHeader
          key={publicId}
          images={[gallery[0]!, ...gallery.slice(1)]}
          title={work.title}
          authorName={author.fullName}
          authorHref={
            {
              pathname: '/seller/[slug]',
              params: { slug: author.slug },
            } as Href
          }
          chips={chips}
          tabs={workTabs(work.creationStory.blocks, trade.sale)}
          tab={tab}
          onTabChange={(value) => router.setParams({ tab: value })}
          panelId={panelId}
          onBack={() => navigateWorkPageBack(router)}
          onShare={() => setShareOpen(true)}
          summary={trade.panel}
        >
          <View
            style={{
              gap: designTokens.space.x10,
            }}
          >
            <View
              nativeID={panelId}
              role="tabpanel"
              aria-labelledby={`${panelId}-${tab}`}
              style={{ paddingBottom: designTokens.space.sectionGap }}
            >
              {tab === 'story' ? (
                <View
                  testID="work-history"
                  style={{ gap: designTokens.space.x5 }}
                >
                  {work.creationStory.blocks.map((block) =>
                    block.type === 'IMAGE' ? (
                      storyAsset(block.mediaAssetId) ? (
                        <View key={block.id} testID="work-history-image">
                          <ResilientRemoteImage
                            uri={getApiAssetUrl(
                              storyAsset(block.mediaAssetId)!.previewUrl,
                            )}
                            component="ProductGallery"
                            accessibilityLabel={
                              block.altText ?? `${work.title}, фото из истории`
                            }
                            fallbackLabel="Изображение недоступно"
                            style={productMediaStyle('100%', palette)}
                          />
                        </View>
                      ) : null
                    ) : (
                      <AppText
                        key={block.id}
                        role={block.type === 'HEADING' ? 'label' : 'bodySmall'}
                      >
                        {block.text}
                      </AppText>
                    ),
                  )}
                </View>
              ) : tab === 'delivery' && trade.sale ? (
                <View testID="work-deal" style={{ gap: designTokens.space.x3 }}>
                  {DEAL_STEPS.map((step) => (
                    <AppText key={step} role="bodySmall">
                      {step}
                    </AppText>
                  ))}
                  {trade.view?.contactLine ? (
                    <AppText role="bodySmall">{trade.view.contactLine}</AppText>
                  ) : null}
                </View>
              ) : (
                <WorkFactsList facts={facts} />
              )}
            </View>
            {related.length > 0 ? (
              <View style={{ gap: designTokens.space.sectionGap }}>
                <AppText
                  role="workTitle"
                  accessibilityRole="header"
                  aria-level={2}
                >
                  Другие работы автора
                </AppText>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ marginRight: -designTokens.layout.gutter }}
                  contentContainerStyle={{
                    gap: designTokens.space.x3,
                    paddingRight: designTokens.layout.gutter,
                  }}
                >
                  {related.map((item) => (
                    <View
                      key={item.work.publicId}
                      style={{ width: designTokens.size.coverWidth }}
                    >
                      <WorkCoverCard
                        href={`/product/${item.work.publicId}`}
                        imageUrl={item.work.images[0].previewUrl}
                        imagePresentation={item.work.images[0]}
                        imageLabel={item.work.title}
                        title={item.work.title}
                        authorSlug={item.author.slug}
                      />
                    </View>
                  ))}
                </ScrollView>
                <FigmaButton
                  label="Смотреть все"
                  variant="outline"
                  icon="arrow-right-01"
                  iconPosition="right"
                  accessibilityHint={`Открыть все работы автора ${author.fullName}`}
                  onPress={() =>
                    router.push({
                      pathname: '/seller/[slug]',
                      params: { slug: author.slug },
                    } as Href)
                  }
                />
              </View>
            ) : null}
          </View>
        </WorkHeader>
      </PageScrollView>
      {trade.dialogs}
      <ShareSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        sharePath={work.sharePath}
        workCard={{
          imageUrl: work.images[0].fullUrl ?? work.images[0].previewUrl,
          publicId: work.publicId,
          card: {
            title: work.title,
            handle: author.slug,
            price: trade.view?.priceLabel ?? null,
            timer: trade.view?.timerLabel ?? null,
            status: trade.view?.statusLabel ?? null,
            description: work.story,
          },
        }}
      />
    </AppShell>
  );
}
