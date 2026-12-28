import { useState, type ReactNode } from 'react';
import { Image as LocalPreviewImage, View } from 'react-native';

import { WORK_PHOTO_LIMITS, type MediaAssetDto } from '@bidplace/contracts';
import { designTokens } from '@bidplace/design-tokens';

import { AppText, ResilientRemoteImage } from '../../components/ui';
import { getApiAssetUrl } from '../../lib/environment';
import { useAppTheme } from '../../providers/theme-provider';

import {
  PaddedGrid,
  gridColumnsFromWidth,
} from '../../components/figma/PaddedGrid';
import { MotionPressable } from '../../components/ui/MotionPressable';
import { FigmaIcon } from '../../components/figma/FigmaIcon';
import { ProductBlockActions } from './product-block-actions';
import { productMediaStyle } from '../../components/ui/product-media-style';
import { FigmaIconButton } from '../../components/figma/FigmaIconButton';
import { PrivateStoryImage } from '../../components/shared/PrivateStoryImage';
import { PhotoDragSurface } from './photo-drag-surface';
import { PhotoDropArea } from './PhotoDropArea';
import { SortablePhotoTile } from './SortablePhotoTile';
import type { PhotoDragPreview } from './sortable-photo-tile';

// Figma4551:31373: unique gallery tile geometry.
const photoTile = { radius: 22, emptyWidth: 177, minWidth: 140 };

export type DraftImageRowProps = {
  local?: boolean;
  url: string;
  position: number;
  editable: boolean;
  isLast: boolean;
  isReordering: boolean;
  isRemoving: boolean;
  onMove: (direction: -1 | 1) => void;
  onDelete: () => void;
};

export function DraftImageRow({
  local = false,
  url,
  position,
  editable,
  isLast,
  isReordering,
  isRemoving,
  onMove,
  onDelete,
}: DraftImageRowProps) {
  const palette = useAppTheme();
  return (
    <ProductBlockActions
      kind="image"
      variant="tile"
      editable={editable}
      disabled={isReordering || isRemoving}
      first={position === 0}
      last={isLast}
      onMove={onMove}
      onDelete={onDelete}
    >
      {local ? (
        <LocalPreviewImage
          source={{ uri: url }}
          accessibilityLabel={`Выбранное изображение ${position + 1}`}
          resizeMode="cover"
          style={{
            ...productMediaStyle('100%', palette),
            borderRadius: photoTile.radius,
          }}
        />
      ) : (
        <ResilientRemoteImage
          uri={getApiAssetUrl(url)}
          component="ProductGallery"
          accessibilityLabel={`Изображение предмета ${position + 1}`}
          fallbackLabel={`Изображение ${position + 1} недоступно`}
          style={{
            ...productMediaStyle('100%', palette),
            borderRadius: photoTile.radius,
          }}
          contentFit="cover"
        />
      )}
    </ProductBlockActions>
  );
}

// Figma4551:31353: two177px tiles with12px gap at390; use the same measured grid at wider widths.
export function DraftImageGrid({
  images,
  renderItem,
  addAction,
  preview,
  onPreview,
  onMove,
}: {
  preview?: PhotoDragPreview | null;
  onPreview?: (value: PhotoDragPreview | null) => void;
  onMove?: (id: string, index: number) => void;
  addAction?: ReactNode;
  images: DraftImage[];
  renderItem: (image: DraftImage, columns: number) => ReactNode;
}) {
  const [width, setWidth] = useState(0);
  const items: Array<{ id: string; image?: DraftImage }> = images.map(
    (image) => ({ id: image.id, image }),
  );
  const columns = gridColumnsFromWidth(width, {
    minCardWidth: photoTile.minWidth,
    gap: designTokens.space.x3,
    max: 3,
  });
  if (addAction) items.push({ id: 'add-image' });
  return (
    <PhotoDropArea preview={preview} onPreview={onPreview} onMove={onMove}>
      <View
        testID="photo-grid"
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        style={{ gap: designTokens.space.x3, overflow: 'visible' }}
      >
        {images.length === 0 && addAction ? (
          <View
            style={{
              width: photoTile.emptyWidth,
              maxWidth: '100%',
              alignSelf: 'center',
            }}
          >
            {addAction}
          </View>
        ) : (
          <PaddedGrid
            items={items}
            activeItemId={preview?.id}
            columns={columns}
            gap={designTokens.space.x3}
            keyExtractor={(item) => item.id}
            renderItem={(item) =>
              item.image ? renderItem(item.image, columns) : addAction
            }
          />
        )}
      </View>
    </PhotoDropArea>
  );
}

type DraftImage = {
  id: string;
  url: string;
  position: number;
};

export function ProductDraftImagesStep({
  images,
  authEpoch,
  editable,
  busy,
  onChooseImage,
  onEdit,
  onMove,
  onRemove,
}: {
  images: MediaAssetDto[];
  authEpoch: number;
  editable: boolean;
  busy: boolean;
  onChooseImage: () => void;
  onEdit: (id: string) => void;
  onMove: (id: string, index: number) => void;
  onRemove: (id: string) => void;
}) {
  const palette = useAppTheme();
  const [dragPreview, setDragPreview] = useState<PhotoDragPreview | null>(null);
  return (
    <View
      style={{
        gap: designTokens.space.x5,
        paddingBottom: designTokens.space.x3,
      }}
    >
      <AppText
        role="mediaCaption"
        tone="secondary"
        style={{ textAlign: 'center' }}
        accessibilityLiveRegion="polite"
      >
        {busy
          ? 'Сохранение фотографий'
          : `Загружено ${images.length} из ${WORK_PHOTO_LIMITS.maxPhotos}`}
      </AppText>
      <DraftImageGrid
        images={images.map((image, index) => ({
          id: image.id,
          url: image.previewUrl,
          position: index,
        }))}
        preview={dragPreview}
        onPreview={setDragPreview}
        onMove={onMove}
        addAction={
          editable && images.length < WORK_PHOTO_LIMITS.maxPhotos ? (
            <MotionPressable
              accessibilityRole="button"
              accessibilityLabel="Добавить изображения"
              disabled={busy}
              onPress={onChooseImage}
              preset="card"
              style={{
                aspectRatio: designTokens.ratio.productPortrait,
                borderRadius: photoTile.radius,
                backgroundColor: palette.surfaceMuted,
                alignItems: 'center',
                justifyContent: 'center',
                gap: designTokens.space.x3,
              }}
            >
              <FigmaIcon name="image-add-02" size={40} />
              <AppText role="body">Добавить фото</AppText>
            </MotionPressable>
          ) : undefined
        }
        renderItem={(image, columns) => (
          <SortablePhotoTile
            id={image.id}
            index={image.position}
            count={images.length}
            columns={columns}
            disabled={!editable || busy}
            preview={dragPreview}
            onPreview={setDragPreview}
            onMove={onMove}
          >
            <View
              style={{
                aspectRatio: designTokens.ratio.productPortrait,
                borderRadius: photoTile.radius,
                overflow: 'hidden',
                backgroundColor: palette.surfaceMuted,
              }}
            >
              <PhotoDragSurface>
                <PrivateStoryImage
                  mediaAssetId={image.id}
                  authEpoch={authEpoch}
                  label={`Фото ${image.position + 1}`}
                  style={{ width: '100%', height: '100%' }}
                />
              </PhotoDragSurface>
              {image.position === 0 ? (
                <View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    top: 10,
                    left: 9,
                    borderRadius: designTokens.radius.pill,
                    paddingVertical: 6,
                    paddingHorizontal: 11,
                    backgroundColor: palette.overlayScrim,
                  }}
                >
                  <AppText
                    role="feedbackTitle"
                    style={{ color: palette.white }}
                  >
                    Главная
                  </AppText>
                </View>
              ) : null}
              {editable ? (
                <View
                  style={{
                    position: 'absolute',
                    right: 8,
                    bottom: 8,
                    flexDirection: 'row',
                    gap: 10,
                  }}
                >
                  <View
                    style={{
                      backgroundColor: palette.surface,
                      borderRadius: designTokens.radius.pill,
                    }}
                  >
                    <FigmaIconButton
                      icon="edit-03"
                      iconSize={22}
                      surface="outline"
                      label={`Редактировать фото ${image.position + 1}`}
                      disabled={busy}
                      onPress={() => onEdit(image.id)}
                    />
                  </View>
                  <FigmaIconButton
                    icon="delete-02"
                    iconSize={22}
                    surface="destructive"
                    label={`Удалить фото ${image.position + 1}`}
                    disabled={busy}
                    onPress={() => onRemove(image.id)}
                  />
                </View>
              ) : null}
            </View>
          </SortablePhotoTile>
        )}
      />
    </View>
  );
}
