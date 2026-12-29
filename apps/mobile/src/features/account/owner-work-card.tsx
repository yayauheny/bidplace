import { View } from 'react-native';

import { designTokens } from '@bidplace/design-tokens';
import type { PortfolioCabinetWorksResponse } from '@bidplace/contracts';

import {
  WorkCoverCaption,
  WorkCoverCard,
} from '../../components/figma/WorkCoverCard';
import { coverCaptionCardFrameStyle } from '../../components/figma/cover-card-style';
import {
  AppText,
  ImagePlaceholder,
  PrimaryButton,
  SecondaryButton,
} from '../../components/ui';
import { useAppTheme } from '../../providers/theme-provider';
import { usePrivateImage } from '../../lib/media/use-private-image';
import { useQueryClient } from '@tanstack/react-query';
import { usePrivateCacheEpoch } from '../../lib/use-private-cache-epoch';
import {
  authorCabinetPrimaryAction,
  authorCabinetVisibilityActions,
  authorCabinetWorkState,
} from '../sellers/author-cabinet-state';

export type OwnerCabinetWork = PortfolioCabinetWorksResponse['works'][number];

/**
 * Owner-карточка работы кабинета/аккаунта: caption-вариант обложки +
 * статус/модерация + действия. Кнопки — siblings ссылки, не вложены в Link
 * карточки. Права/статусы решает author-cabinet-state; shared card не знает
 * seller permissions.
 */
export function OwnerWorkCard({
  work,
  authorName,
  authorSlug,
  isSuspended,
  visibilityPending,
  onSale,
  onHide,
  onRestore,
}: {
  work: OwnerCabinetWork;
  /** Отображаемое имя автора для caption. */
  authorName: string;
  /** Канонический slug для a11y/fallback caption. */
  authorSlug: string;
  isSuspended: boolean;
  visibilityPending: boolean;
  onSale?: (() => void) | undefined;
  onHide: () => void;
  onRestore: () => void;
}) {
  const palette = useAppTheme();
  const epoch = usePrivateCacheEpoch(useQueryClient());
  const cover = usePrivateImage(work.coverImage?.id, epoch);
  const title = work.title ?? 'Без названия';
  const visibility = authorCabinetVisibilityActions({
    status: work.status,
    isSuspended,
  });

  return (
    <View style={{ gap: designTokens.space.x2 }}>
      {cover.uri && work.coverImage ? (
        <WorkCoverCard
          href={`/products/${work.id}`}
          variant="caption"
          imageUrl={cover.uri}
          imagePresentation={work.coverImage}
          imageLabel={title}
          title={title}
          authorSlug={authorSlug}
          authorLabel={authorName}
        />
      ) : (
        <>
          <View style={coverCaptionCardFrameStyle(palette)}>
            <ImagePlaceholder
              ratio={designTokens.ratio.ownerCardMedia}
              label="Обложка работы не добавлена"
            />
          </View>
          <WorkCoverCaption author={authorName} title={title} />
        </>
      )}
      <View style={{ gap: designTokens.space.x1 }}>
        <AppText role="bodySmall" tone="secondary">
          {authorCabinetWorkState(work)}
        </AppText>
        {work.moderationMessage ? (
          <AppText role="bodySmall" tone="danger">
            {work.moderationMessage}
          </AppText>
        ) : null}
      </View>
      {onSale ? (
        <SecondaryButton
          label="Управлять продажей"
          width="block"
          onPress={onSale}
        />
      ) : null}
      <PrimaryButton
        label={authorCabinetPrimaryAction({
          status: work.status,
          isSuspended,
        })}
        width="block"
        href={`/products/${work.id}`}
      />
      {visibility.canHide ? (
        <SecondaryButton
          label="Скрыть"
          width="block"
          disabled={visibilityPending}
          onPress={onHide}
        />
      ) : null}
      {visibility.canRestore ? (
        <SecondaryButton
          label="Вернуть в черновик"
          width="block"
          loading={visibilityPending}
          disabled={visibilityPending}
          onPress={onRestore}
        />
      ) : null}
    </View>
  );
}
