import { View } from 'react-native';
import { useWatch } from 'react-hook-form';
import { designTokens } from '@bidplace/design-tokens';
import type { MediaAssetDto } from '@bidplace/contracts';
import {
  AppText,
  FormSection,
  PrimaryButton,
  SecondaryButton,
} from '../../components/ui';
import { DraftImageGrid } from './product-draft-images';
import { PrivateStoryImage } from '../../components/shared/PrivateStoryImage';
import { productMediaStyle } from '../../components/ui/product-media-style';
import { useAppTheme } from '../../providers/theme-provider';
import type { ProductDraftFormValues } from './product-draft-form';
import type { EditableStoryBlock } from './story-local-draft';

export function ProductDraftReviewStep({
  categories,
  authEpoch,
  images,
  blocks,
  editable,
  submitPending,
  submitError,
  onSubmitPress,
  onBackToStory,
}: {
  categories: Array<{ id: string; name: string }>;
  authEpoch: number;
  images: MediaAssetDto[];
  blocks: EditableStoryBlock[];
  editable: boolean;
  submitPending: boolean;
  submitError?: string | null;
  onSubmitPress: () => void;
  onBackToStory: () => void;
}) {
  const values = useWatch<ProductDraftFormValues>();
  const palette = useAppTheme();
  const characteristics = [
    [
      'Категория',
      categories.find((item) => item.id === values.categoryId)?.name,
    ],
    ['Материалы', values.materials],
    ['Техники', values.technique],
    ['Размеры', values.dimensions],
    ['Год создания', values.year],
    ['Уникальность', values.uniqueness],
    ['Описание', values.story],
    ['Состояние', values.condition],
    ['Происхождение', values.provenance],
    ['Условия передачи', values.deliveryInfo],
  ] as const;
  return (
    <FormSection
      title="Проверка перед модерацией"
      description="Проверьте обязательные поля, изображения и историю создания. После отправки редактирование будет ограничено статусом модерации."
    >
      <AppText role="label">
        Название: {values.title?.trim() || 'Не заполнено'}
      </AppText>
      <AppText role="bodySmall" tone="secondary">
        Изображения: {images.length}/10 · История:{' '}
        {blocks.length ? 'заполнена' : 'не заполнена'}
      </AppText>
      <View style={{ gap: designTokens.space.x3 }}>
        {characteristics
          .filter(([, value]) => value?.trim())
          .map(([label, value]) => (
            <AppText key={label} role="bodySmall">
              {label}: {value}
            </AppText>
          ))}
        <DraftImageGrid
          images={images.map((image, index) => ({
            id: image.id,
            url: image.previewUrl,
            position: index,
          }))}
          renderItem={(image) => (
            <PrivateStoryImage
              mediaAssetId={image.id}
              authEpoch={authEpoch}
              label={`Фото ${image.position + 1}`}
              style={productMediaStyle('100%', palette)}
            />
          )}
        />
        {blocks.map((block) =>
          block.type === 'IMAGE' ? (
            <PrivateStoryImage
              key={block.key}
              mediaAssetId={block.mediaAssetId}
              authEpoch={authEpoch}
              label={block.altText || 'Фото истории работы'}
              style={productMediaStyle('100%', palette)}
            />
          ) : (
            <AppText
              key={block.key}
              role="bodySmall"
              style={
                block.type === 'HEADING'
                  ? designTokens.typography.storyHeading
                  : undefined
              }
            >
              {block.text}
            </AppText>
          ),
        )}
      </View>
      {editable ? (
        <PrimaryButton
          label="Отправить на модерацию"
          loading={submitPending}
          disabled={!images.length || submitPending}
          onPress={onSubmitPress}
        />
      ) : null}
      {submitError ? (
        <AppText role="bodySmall" tone="danger">
          {submitError}
        </AppText>
      ) : null}
      <SecondaryButton
        label="Назад к истории создания"
        disabled={submitPending}
        onPress={onBackToStory}
      />
    </FormSection>
  );
}
