import { useEffect, useRef, useState } from 'react';
import { randomUUID } from 'expo-crypto';
import { useQueryClient } from '@tanstack/react-query';
import { FormProvider } from 'react-hook-form';
import { View } from 'react-native';
import type { MediaAssetDto } from '@bidplace/contracts';
import { STORY_LIMITS } from '@bidplace/contracts';
import { designTokens } from '@bidplace/design-tokens';
import { AppShell, FormPageShell } from '../../components/layout';
import { InfrastructurePageStatus } from '../../components/shared/InfrastructurePageStatus';
import {
  AppDialog,
  AppText,
  PageState,
  PrimaryButton,
  SecondaryButton,
} from '../../components/ui';
import { useSellerCapability } from '../../hooks/use-seller-capability';
import { isNotFoundError } from '../../errors';
import { usePrivateCacheEpoch } from '../../lib/use-private-cache-epoch';
import { canWritePrivateCache } from '../../lib/query-cache';
import { originalPhotoEdit } from '../../lib/media/photo-edit';
import { ProductDraftAboutStep } from './product-draft-about';
import { ProductDraftWriteGuard } from './product-draft-fields';
import { ProductDraftImagesStep } from './product-draft-images';
import { ProductDraftReviewStep } from './product-draft-review';
import { ProductDraftStoryStep } from './product-draft-story';
import {
  ProductDraftStatusHeader,
  ProductDraftWizardHeader,
} from './product-draft-screen-chrome';
import { PhotoEditor } from './photo-editor';
import type { ProductWizardStepParam } from './product-draft-wizard';
import { PrivateStoryImage } from '../../components/shared/PrivateStoryImage';
import { useProductDraftEditor } from './use-product-draft-editor';

type DraftScreenProps = {
  productId?: string;
  draftId?: string;
  flow?: string;
  stepParam?: ProductWizardStepParam;
};

export function ProductDraftScreen(props: DraftScreenProps) {
  const client = useQueryClient();
  const epoch = usePrivateCacheEpoch(client);
  if (!canWritePrivateCache(client, epoch))
    return (
      <AppShell>
        <InfrastructurePageStatus status="loading" onRetry={() => undefined} />
      </AppShell>
    );
  return (
    <GuardedProductDraft
      key={`${epoch}:${props.productId ?? 'new'}`}
      {...props}
    />
  );
}
function GuardedProductDraft(props: DraftScreenProps) {
  const capability = useSellerCapability();
  const [hadApproval, setHadApproval] = useState(false);
  const approved = capability.status === 'APPROVED' && !capability.isError;
  useEffect(() => {
    if (!capability.isTemporarilyUnavailable) setHadApproval(approved);
  }, [approved, capability.isTemporarilyUnavailable]);
  const keepDraft =
    hadApproval &&
    capability.status === 'APPROVED' &&
    capability.isTemporarilyUnavailable;
  if (capability.isLoading || (capability.isError && !keepDraft))
    return (
      <AppShell>
        <InfrastructurePageStatus
          status={capability.isError ? 'error' : 'loading'}
          onRetry={() => void capability.refetch()}
        />
      </AppShell>
    );
  if (
    !capability.profile ||
    (!(props.productId ?? props.draftId) && capability.status !== 'APPROVED')
  )
    return (
      <FormPageShell hideDock>
        <PageState
          title="Создание работы пока недоступно"
          message="Заполните профиль автора и дождитесь одобрения."
        />
        <PrimaryButton label="Открыть профиль" href="/profile" />
      </FormPageShell>
    );
  return <ProductDraftEditor {...props} capability={capability} />;
}

function ProductDraftEditor({
  productId: routeProductId,
  draftId,
  stepParam,
  capability,
}: DraftScreenProps & { capability: ReturnType<typeof useSellerCapability> }) {
  const {
    categories,
    detail,
    product,
    base,
    content,
    form,
    storyForm,
    blocks,
    guard,
    editable,
    busy,
    step,
    dirty,
    autosaveMessage,
    attempted,
    error,
    restore,
    storyRestore,
    createConflict,
    setCreateConflict,
    openExistingDraft,
    refreshOpen,
    setRefreshOpen,
    refresh,
    withdrawOpen,
    setWithdrawOpen,
    withdraw,
    deleteOpen,
    setDeleteOpen,
    deleteDraft,
    chooseStory,
    setChooseStory,
    editor,
    setEditor,
    pendingPhoto,
    discardPhoto,
    setDiscardPhoto,
    leaveWithoutPhoto,
    go,
    close,
    submit,
    changeBlocks,
    appendImage,
    chooseImage,
    editImage,
    confirmEditor,
    retryUpload,
    changeImage,
  } = useProductDraftEditor({
    productId: routeProductId,
    draftId,
    stepParam,
    capability,
  });
  const cancelledPhoto = useRef<string | null>(null);
  const productId = routeProductId ?? draftId;
  if (
    categories.isLoading ||
    (Boolean(productId) && detail.isLoading) ||
    (Boolean(product) && !base)
  )
    return (
      <AppShell>
        <InfrastructurePageStatus status="loading" onRetry={() => undefined} />
      </AppShell>
    );
  if (categories.isError || detail.isError) {
    if (isNotFoundError(detail.error))
      return (
        <FormPageShell hideDock>
          <PageState title="Предмет не найден" />
          <PrimaryButton label="Открыть кабинет" href="/cabinet" />
        </FormPageShell>
      );
    return (
      <AppShell>
        <InfrastructurePageStatus
          status="error"
          onRetry={() => {
            void categories.refetch();
            if (productId) void detail.refetch();
          }}
        />
      </AppShell>
    );
  }
  if (editor && !capability.isError)
    return (
      <PhotoEditor
        input={editor.input}
        confirmed={originalPhotoEdit}
        pending={busy}
        error={error}
        onConfirm={confirmEditor}
        cancelFocusTarget={
          editor.replaceAssetId
            ? () => {
                // The gallery is unmounted while editing; resolve the cancelled
                // session's actual asset, not a possibly different photo position.
                if (
                  cancelledPhoto.current !== editor.replaceAssetId ||
                  typeof document === 'undefined'
                )
                  return null;
                cancelledPhoto.current = null;
                const target = document.querySelector<HTMLElement>(
                  `[data-testid="photo-grid"] [data-photo-id="${CSS.escape(editor.replaceAssetId!)}"] [aria-label^="Редактировать фото "]:not([disabled]):not([aria-disabled="true"])`,
                );
                return target?.getClientRects().length &&
                  !target.closest('[inert], [aria-hidden="true"]')
                  ? target
                  : null;
              }
            : undefined
        }
        onCancel={() => {
          if (!busy) {
            cancelledPhoto.current = editor.replaceAssetId ?? null;
            setEditor(null);
          }
        }}
      />
    );
  const availableImages: MediaAssetDto[] = [
    ...(content?.images ?? []),
    ...(content?.storyImages ?? []),
  ];
  const photoError = pendingPhoto
    ? (error ?? 'Загрузка фотографии ещё не подтверждена.')
    : null;
  return (
    <FormProvider {...form}>
      <ProductDraftWriteGuard guard={guard.transitionLock}>
        <FormPageShell
          hideDock
          variant={editable ? 'creation' : 'default'}
          contentGap={step === 3 ? designTokens.space.x3 : undefined}
          bottomAction={
            editable && step === 2 ? (
              <PrimaryButton
                label="Продолжить"
                size="creationAction"
                width="block"
                disabled={
                  busy || Boolean(pendingPhoto) || !content?.images.length
                }
                onPress={() => go(3)}
              />
            ) : undefined
          }
        >
          {capability.isTemporarilyUnavailable ? (
            <View>
              <AppText role="bodySmall" accessibilityLiveRegion="polite">
                Не удалось проверить профиль автора. Введённые данные остались
                на экране. Сохранение временно недоступно.
              </AppText>
              <SecondaryButton
                label="Повторить проверку профиля"
                onPress={() => void capability.refetch()}
              />
            </View>
          ) : null}
          {editable ? (
            <ProductDraftWizardHeader
              work={content}
              step={step}
              dirty={dirty}
              busy={busy}
              pendingPhoto={Boolean(pendingPhoto)}
              onStepPress={go}
              onClose={close}
            />
          ) : (
            <ProductDraftStatusHeader
              work={content}
              onRefresh={() => void detail.refetch()}
            />
          )}
          {autosaveMessage ? (
            <AppText
              role="caption"
              tone="secondary"
              accessibilityLiveRegion="polite"
            >
              {autosaveMessage}
            </AppText>
          ) : null}
          {[restore, storyRestore].map((draft, index) =>
            draft.recoveryText ? (
              <View key={index} style={{ gap: designTokens.space.x2 }}>
                <AppText role="bodySmall" tone="secondary">
                  Несохранённый текст относится к более ранней версии. Его можно
                  скопировать, но он не будет применён автоматически.
                </AppText>
                <AppText role="bodySmall" selectable>
                  {draft.recoveryText}
                </AppText>
                <SecondaryButton
                  label="Удалить сохранённую копию текста"
                  onPress={draft.discardRecovery}
                />
              </View>
            ) : null,
          )}
          {restore.storageError || storyRestore.storageError ? (
            <AppText role="bodySmall" tone="danger">
              {restore.storageError ?? storyRestore.storageError}
            </AppText>
          ) : null}
          {editable && step === 1 ? (
            <ProductDraftAboutStep
              editable={!busy}
              categories={categories.data?.categories ?? []}
              stepOneAttempted={attempted}
              saveIsPending={busy}
              saveMessage={error}
              onSavePress={() => go(2, true)}
            />
          ) : null}
          {editable && step === 2 && content ? (
            <ProductDraftImagesStep
              images={content.images}
              authEpoch={guard.authEpoch}
              editable={editable}
              busy={busy || Boolean(pendingPhoto)}
              onChooseImage={() => void chooseImage('WORK_PHOTO')}
              onEdit={(id) => {
                cancelledPhoto.current = null;
                editImage(id);
              }}
              onMove={(id, index) => changeImage('move', id, index)}
              onRemove={(id) => changeImage('remove', id)}
            />
          ) : null}
          {editable && step === 3 && content ? (
            <ProductDraftStoryStep
              authEpoch={guard.authEpoch}
              isCreationFlow
              blocks={blocks}
              editable={!busy}
              canAddText={
                blocks.filter((block) => block.type !== 'IMAGE').length <
                STORY_LIMITS.maxTextBlocks
              }
              canAddImage={
                blocks.filter((block) => block.type === 'IMAGE').length <
                STORY_LIMITS.maxImages
              }
              savePending={busy}
              uploading={busy}
              saveError={error}
              retryUpload={Boolean(pendingPhoto)}
              onAddText={(type, text = '', key = randomUUID()) => {
                const next = [
                  ...storyForm.getValues().blocks,
                  { key, type, text },
                ];
                changeBlocks(next);
                return key;
              }}
              onEditText={(key, text) =>
                changeBlocks(
                  blocks.map((block) =>
                    block.key === key && block.type !== 'IMAGE'
                      ? { ...block, text }
                      : block,
                  ),
                )
              }
              onEditAlt={(key, altText) =>
                changeBlocks(
                  blocks.map((block) =>
                    block.key === key && block.type === 'IMAGE'
                      ? { ...block, altText }
                      : block,
                  ),
                )
              }
              onRemove={(key) =>
                changeBlocks(blocks.filter((block) => block.key !== key))
              }
              onMove={(key, direction) => {
                const index = blocks.findIndex((block) => block.key === key);
                const target = index + direction;
                if (index < 0 || target < 0 || target >= blocks.length) return;
                const next = [...blocks];
                [next[index], next[target]] = [next[target]!, next[index]!];
                changeBlocks(next);
              }}
              onChooseImage={() => setChooseStory(true)}
              onRetryUpload={retryUpload}
              onSaveAndContinue={() => go(4)}
            />
          ) : null}
          {step === 4 && content ? (
            <ProductDraftReviewStep
              categories={categories.data?.categories ?? []}
              authEpoch={guard.authEpoch}
              images={content.images}
              blocks={blocks}
              editable={editable}
              submitPending={busy}
              submitError={error}
              onSubmitPress={submit}
              onBackToStory={() => go(3)}
            />
          ) : null}
          {error && step === 2 ? (
            <AppText role="bodySmall" tone="danger">
              {error}
            </AppText>
          ) : null}
          {photoError && step !== 3 ? (
            <>
              <AppText role="bodySmall" tone="danger">
                {photoError}
              </AppText>
              <SecondaryButton
                label="Повторить загрузку фото"
                disabled={busy}
                onPress={retryUpload}
              />
            </>
          ) : null}
          {pendingPhoto ? (
            <SecondaryButton
              label="Отменить загрузку и обновить"
              disabled={busy}
              onPress={() => setRefreshOpen(true)}
            />
          ) : null}
          {content &&
          (content.status === 'APPROVED' ||
            content.status === 'PENDING_REVIEW') &&
          capability.status === 'APPROVED' ? (
            <PrimaryButton
              label="Снять и редактировать"
              disabled={busy}
              onPress={() => setWithdrawOpen(true)}
            />
          ) : null}
          {content && editable ? (
            <SecondaryButton
              label="Удалить черновик"
              disabled={busy || Boolean(pendingPhoto)}
              onPress={() => setDeleteOpen(true)}
            />
          ) : null}
          {content && error ? (
            <SecondaryButton
              label="Обновить данные"
              disabled={busy}
              onPress={() => setRefreshOpen(true)}
            />
          ) : null}
          <AppDialog
            open={Boolean(createConflict)}
            title="Черновик уже изменён"
            description="Серверная версия не будет перезаписана. Скопируйте нужный несохранённый текст перед открытием существующей работы."
            onClose={() => setCreateConflict(null)}
          >
            <AppText role="bodySmall" selectable>
              {Object.entries(form.getValues())
                .filter(([, value]) => value.trim())
                .map(([name, value]) => `${name}: ${value}`)
                .join('\n')}
            </AppText>
            <PrimaryButton
              label="Открыть сохранённую работу"
              onPress={openExistingDraft}
            />
            <SecondaryButton
              label="Остаться"
              onPress={() => setCreateConflict(null)}
            />
          </AppDialog>
          <AppDialog
            open={chooseStory}
            title="Добавить фото в историю"
            onClose={() => setChooseStory(false)}
          >
            {availableImages.map((image) => (
              <View key={image.id} style={{ gap: designTokens.space.x2 }}>
                <PrivateStoryImage
                  mediaAssetId={image.id}
                  authEpoch={guard.authEpoch}
                  label="Фото работы"
                  style={{ width: 100, height: 100 }}
                />
                <SecondaryButton
                  label="Использовать это фото"
                  onPress={() => {
                    appendImage(image.id);
                    setChooseStory(false);
                  }}
                />
                {image.kind === 'STORY_PHOTO' &&
                !blocks.some(
                  (block) =>
                    block.type === 'IMAGE' && block.mediaAssetId === image.id,
                ) ? (
                  <SecondaryButton
                    label="Удалить неиспользуемое фото"
                    disabled={busy}
                    onPress={() => {
                      setChooseStory(false);
                      changeImage('remove', image.id);
                    }}
                  />
                ) : null}
              </View>
            ))}
            {(content?.storyImages.length ?? 0) >= STORY_LIMITS.maxImages ? (
              <AppText role="bodySmall" tone="secondary">
                Достигнут лимит фото истории. Используйте загруженные фото или
                удалите неиспользуемое.
              </AppText>
            ) : null}
            <PrimaryButton
              label="Загрузить новое фото"
              disabled={
                (content?.storyImages.length ?? 0) >= STORY_LIMITS.maxImages
              }
              onPress={() => void chooseImage('STORY_PHOTO')}
            />
          </AppDialog>
          <AppDialog
            open={refreshOpen}
            title="Обновить работу?"
            description="Несохранённые изменения будут заменены последними данными с сервера."
            onClose={() => {
              if (!busy) setRefreshOpen(false);
            }}
          >
            <PrimaryButton label="Обновить" loading={busy} onPress={refresh} />
            <SecondaryButton
              label="Отмена"
              disabled={busy}
              onPress={() => setRefreshOpen(false)}
            />
          </AppDialog>
          <AppDialog
            open={withdrawOpen}
            title="Снять с публикации или проверки?"
            description="Работа скроется. После изменений её нужно отправить на повторную модерацию."
            onClose={() => {
              if (!busy) setWithdrawOpen(false);
            }}
          >
            {error ? (
              <AppText tone="danger" role="bodySmall">
                {error}
              </AppText>
            ) : null}
            <PrimaryButton
              label="Снять и редактировать"
              loading={busy}
              onPress={withdraw}
            />
            <SecondaryButton
              label="Отмена"
              disabled={busy}
              onPress={() => setWithdrawOpen(false)}
            />
          </AppDialog>
          <AppDialog
            open={deleteOpen}
            title="Удалить черновик?"
            description="Черновик и его фотографии станут недоступны."
            onClose={() => {
              if (!busy) setDeleteOpen(false);
            }}
          >
            {error ? (
              <AppText role="bodySmall" tone="danger">
                {error}
              </AppText>
            ) : null}
            <PrimaryButton
              label="Удалить"
              loading={busy}
              onPress={deleteDraft}
            />
            <SecondaryButton
              label="Отмена"
              disabled={busy}
              onPress={() => setDeleteOpen(false)}
            />
          </AppDialog>
          <AppDialog
            open={discardPhoto}
            title="Выйти без сохранения фото?"
            description="Подтверждённые сервером фотографии останутся в черновике."
            onClose={() => setDiscardPhoto(false)}
          >
            <PrimaryButton label="Выйти" onPress={leaveWithoutPhoto} />
            <SecondaryButton
              label="Остаться"
              onPress={() => setDiscardPhoto(false)}
            />
          </AppDialog>
        </FormPageShell>
      </ProductDraftWriteGuard>
    </FormProvider>
  );
}
