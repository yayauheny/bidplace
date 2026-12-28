import { View } from 'react-native';
import { useFormContext, useFormState, useWatch } from 'react-hook-form';
import { designTokens } from '@bidplace/design-tokens';
import { FormPageColumns } from '../../components/layout';
import { FigmaChoiceChip } from '../../components/figma/FigmaChoiceChip';
import { AppText, FormSection, PrimaryButton } from '../../components/ui';
import {
  ProductDraftTextField,
  useProductDraftWriteGuard,
} from './product-draft-fields';
import {
  emptyProductDraftFormValues,
  productDraftRequiredErrors,
  type ProductDraftFormValues,
} from './product-draft-form';

export function ProductDraftAboutStep({
  editable,
  categories,
  stepOneAttempted,
  saveIsPending,
  saveMessage,
  onSavePress,
}: {
  editable: boolean;
  categories: Array<{ id: string; name: string; slug: string }>;
  stepOneAttempted: boolean;
  saveIsPending: boolean;
  saveMessage?: string | null;
  onSavePress: () => void;
}) {
  const guard = useProductDraftWriteGuard();
  const { control, setValue } = useFormContext<ProductDraftFormValues>();
  const [categoryId = '', title = ''] = useWatch({
    control,
    name: ['categoryId', 'title'],
  });
  const { errors } = useFormState({ control, name: 'year' });
  const required = productDraftRequiredErrors({
    ...emptyProductDraftFormValues,
    categoryId,
    title,
  });
  return (
    <>
      <FormPageColumns
        sidebarFirstOnCompact={false}
        sidebar={
          <FormSection
            title="Характеристики"
            description="Параметры помогают точно описать работу."
          >
            <ProductDraftTextField
              name="technique"
              label="Техники"
              placeholder="Необязательно"
              editable={editable}
            />
            <ProductDraftTextField
              name="materials"
              label="Материалы"
              placeholder="Необязательно"
              editable={editable}
            />
            <ProductDraftTextField
              name="dimensions"
              label="Размеры"
              placeholder="Необязательно"
              editable={editable}
            />
            <ProductDraftTextField
              name="year"
              label="Год создания"
              placeholder="Необязательно"
              keyboardType="number-pad"
              editable={editable}
              error={stepOneAttempted ? errors.year?.message : null}
            />
            <ProductDraftTextField
              name="condition"
              label="Состояние"
              placeholder="Необязательно"
              editable={editable}
            />
          </FormSection>
        }
      >
        <FormSection>
          <ProductDraftTextField
            name="title"
            label="Название"
            placeholder="Название"
            editable={editable}
            required
            error={stepOneAttempted ? required.title : undefined}
          />
          <ProductDraftTextField
            name="uniqueness"
            label="Уникальность или тираж"
            placeholder="Необязательно"
            editable={editable}
          />
          <ProductDraftTextField
            name="story"
            label="Описание работы"
            placeholder="Необязательно"
            editable={editable}
            multiline
          />
          <ProductDraftTextField
            name="provenance"
            label="Происхождение"
            placeholder="Необязательно"
            editable={editable}
            multiline
          />
          <ProductDraftTextField
            name="deliveryInfo"
            label="Условия передачи"
            placeholder="Необязательно"
            editable={editable}
            multiline
          />
        </FormSection>
        <FormSection title="Категория">
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: designTokens.space.x2,
            }}
          >
            {categories.map((category) => (
              <FigmaChoiceChip
                key={category.id}
                label={category.name}
                selected={categoryId === category.id}
                disabled={!editable}
                onPress={() => {
                  if (!guard.current)
                    setValue('categoryId', category.id, {
                      shouldDirty: true,
                      shouldTouch: true,
                      shouldValidate: true,
                    });
                }}
              />
            ))}
          </View>
          {stepOneAttempted && required.categoryId ? (
            <AppText role="bodySmall" tone="danger">
              {required.categoryId}
            </AppText>
          ) : null}
        </FormSection>
      </FormPageColumns>
      <AppText role="bodySmall" tone="secondary">
        Дата размещения установится автоматически при публичной публикации.
      </AppText>
      {editable ? (
        <PrimaryButton
          label="Сохранить и продолжить"
          loading={saveIsPending}
          width="block"
          onPress={onSavePress}
        />
      ) : null}
      {saveMessage ? (
        <AppText
          role="bodySmall"
          tone="danger"
          accessibilityLiveRegion="polite"
        >
          {saveMessage}
        </AppText>
      ) : null}
    </>
  );
}
