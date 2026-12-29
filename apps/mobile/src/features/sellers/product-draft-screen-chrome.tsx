import { Platform, View } from 'react-native';

import type { Product } from '@bidplace/contracts';
import { designTokens } from '@bidplace/design-tokens';

import { AppText, FormSection, SecondaryButton } from '../../components/ui';
import { presentEnum, productStatusLabels } from '../../lib/presentation';
import { MotionPressable } from '../../components/ui/MotionPressable';
import { BackButton } from '../../components/figma/BackButton';
import { FigmaIconButton } from '../../components/figma/FigmaIconButton';
import {
  canOpenProductWizardStep,
  createProductWizardDraft,
  type ProductWizardStep,
} from './product-draft-wizard';
import { useAppTheme } from '../../providers/theme-provider';

const steps = [
  { label: 'О работе', title: 'Основная информация' },
  { label: 'Изображения', title: 'Подготовка фотографий' },
  { label: 'История создания', title: null },
  { label: 'Проверка', title: 'Проверка' },
] as const;

function ModerationNotice({ reason }: { reason?: string | null }) {
  return reason ? (
    <FormSection title="Комментарий модератора">
      <AppText role="bodySmall" tone="danger">
        {reason}
      </AppText>
    </FormSection>
  ) : null;
}

export function ProductDraftWizardHeader({
  work,
  step,
  busy,
  pendingPhoto,
  dirty,
  onStepPress,
  onClose,
}: {
  work: Pick<Product, 'images' | 'lastModerationReason'> | null;
  step: ProductWizardStep;
  busy: boolean;
  pendingPhoto: boolean;
  dirty: boolean;
  onStepPress: (step: number) => void;
  onClose: () => void;
}) {
  const palette = useAppTheme();
  const draft = createProductWizardDraft(work);
  const stepsLocked = busy || pendingPhoto;
  const title = steps[step - 1]?.title;
  return (
    <>
      <View style={{ gap: designTokens.space.x2 }}>
        <View
          style={{
            height:
              Platform.OS === 'web'
                ? designTokens.authorApplication.chromeFrame
                : designTokens.size.touch,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <BackButton
            surface="plain"
            label={step === 3 ? 'Назад к изображениям' : 'Назад'}
            disabled={stepsLocked}
            onPress={() => (step > 1 ? onStepPress(step - 1) : onClose())}
          />
          <View
            accessibilityLabel={`Шаг ${step} из ${steps.length}`}
            style={{ flexDirection: 'row' }}
          >
            {steps.map(({ label }, index) => {
              const disabled =
                stepsLocked || !canOpenProductWizardStep(index + 1, draft);
              return (
                <MotionPressable
                  key={label}
                  accessibilityRole="button"
                  accessibilityLabel={`${index + 1}. ${label}`}
                  accessibilityState={{
                    selected: index + 1 === step,
                    disabled,
                  }}
                  disabled={disabled}
                  onPress={() => onStepPress(index + 1)}
                  preset="icon"
                  style={{
                    width: designTokens.size.touch,
                    height: designTokens.size.touch,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <View
                    style={{
                      width: designTokens.size.stepDot,
                      height: designTokens.size.stepDot,
                      borderRadius: designTokens.radius.pill,
                      backgroundColor:
                        index + 1 === step ? palette.inkStrong : palette.border,
                    }}
                  />
                </MotionPressable>
              );
            })}
          </View>
          <FigmaIconButton
            icon="x"
            label={dirty ? 'Сохранить и закрыть' : 'Закрыть'}
            disabled={busy}
            onPress={onClose}
          />
        </View>
        {title ? (
          <AppText role="workTitle" style={{ textAlign: 'center' }}>
            {title}
          </AppText>
        ) : null}
      </View>
      <ModerationNotice reason={work?.lastModerationReason} />
    </>
  );
}

export function ProductDraftStatusHeader({
  work,
  onRefresh,
}: {
  work: Pick<Product, 'status' | 'lastModerationReason'> | null;
  onRefresh: () => void;
}) {
  return (
    <>
      <View style={{ gap: designTokens.space.x2 }}>
        <AppText role="screenTitle">
          {work ? 'Редактировать предмет' : 'Новый предмет'}
        </AppText>
        <AppText role="bodySmall" tone="secondary">
          Черновик можно сохранить неполным. Для модерации нужны название,
          категория и хотя бы одно изображение.
        </AppText>
      </View>
      <ModerationNotice reason={work?.lastModerationReason} />
      {work ? (
        <>
          <FormSection title="Статус предмета">
            <AppText
              role="bodySmall"
              tone={
                work.status === 'APPROVED'
                  ? 'success'
                  : work.status === 'ARCHIVED'
                    ? 'danger'
                    : 'secondary'
              }
            >
              {presentEnum(
                work.status,
                productStatusLabels,
                'Неизвестный статус предмета',
              )}
            </AppText>
            <SecondaryButton label="Обновить" onPress={onRefresh} />
          </FormSection>
          <AppText role="bodySmall" tone="danger">
            Предмет уже нельзя редактировать или изменять его изображения.
          </AppText>
        </>
      ) : null}
    </>
  );
}
