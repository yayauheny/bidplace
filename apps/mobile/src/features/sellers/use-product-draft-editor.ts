import { randomUUID } from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { readOrCreateWorkIntent, clearWorkIntent } from './new-work-intent';
import * as ImagePicker from 'expo-image-picker';
import type { Product } from '@bidplace/contracts';
import { STORY_LIMITS } from '@bidplace/contracts';
import {
  getUserFacingErrorMessage,
  readFormFailure,
  applyFormFailure,
} from '../../errors';
import { getImageUploadErrorMessage } from '../../errors/image-upload-error';
import { useApiClient } from '../../providers/api-provider';
import { useSellerCapability } from '../../hooks/use-seller-capability';
import {
  canWritePrivateCache,
  authKeys,
  categoryKeys,
  invalidateWorkSurfaces,
} from '../../lib/query-cache';
import {
  localPhotoBlob,
  preparePhotoEdit,
  type PhotoEdit,
} from '../../lib/media/photo-edit';
import type { ImageUploadInput } from '../../lib/media/prepare-image-upload';
import { ownerWorkQueryKeys } from './owner-work-query';
import { useProfileOperationGuard } from './seller-profile-operation-guard';
import { useLocalFormRestore } from './local-form-restore';
import {
  emptyProductDraftFormValues,
  productDraftFieldsSchema,
  productDraftFormSchema,
  productToDraftFormValues,
  productDraftToWriteRequest,
  productDraftRequiredErrors,
  productDraftFieldOrder,
} from './product-draft-form';
import {
  editableStoryBlocks,
  writeBlocks,
  storyDraftFieldsSchema,
  type EditableStoryBlock,
} from './story-local-draft';
import {
  createProductWizardDraft,
  canOpenProductWizardStep,
  createProductWizardHref,
  parseProductWizardStepParam,
  resolveProductWizardStep,
  type ProductWizardStepParam,
} from './product-draft-wizard';
import {
  acceptCreatedContent,
  canEditCurrentContent,
  draftBase,
  keepCurrentContent,
  sameContentVersion,
} from './current-content';
import { useProductDraftNavigationGuard } from './product-draft-navigation';

type PhotoIntent = {
  blob: Blob;
  key: string;
  expectedVersion: number;
  kind: 'WORK_PHOTO' | 'STORY_PHOTO';
  replaceAssetId?: string;
};
type Editor = {
  input: ImageUploadInput;
  kind: PhotoIntent['kind'];
  replaceAssetId?: string;
  dispose?: () => void;
};

export function useProductDraftEditor({
  productId,
  stepParam,
}: {
  productId?: string;
  flow?: string;
  stepParam?: ProductWizardStepParam;
}) {
  const api = useApiClient();
  const router = useRouter();
  const queryClient = useQueryClient();
  const guard = useProfileOperationGuard(queryClient);
  const capability = useSellerCapability();
  const detail = useQuery({
    queryKey: ownerWorkQueryKeys.detail(productId ?? 'new'),
    enabled: Boolean(productId),
    queryFn: async () => {
      const epoch = guard.authEpoch;
      const result = await api.sellers.getProduct(productId!);
      if (!canWritePrivateCache(queryClient, epoch))
        throw new Error('Private cache is closed');
      const cached = queryClient.getQueryData<{ product: Product }>(
        ownerWorkQueryKeys.detail(productId!),
      );
      return cached &&
        keepCurrentContent(cached.product, result.product) === cached.product
        ? cached
        : result;
    },
    retry: false,
  });
  const categories = useQuery({
    queryKey: categoryKeys.all,
    queryFn: ({ signal }) => api.categories.list({ signal }),
  });
  const product = detail.data?.product;
  const [base, setBase] = useState<Product | null>(null);
  const form = useForm({
    defaultValues: emptyProductDraftFormValues,
    resolver: zodResolver(productDraftFormSchema),
    mode: 'onChange',
    shouldUnregister: false,
  });
  const storyForm = useForm<{ blocks: EditableStoryBlock[] }>({
    defaultValues: { blocks: [] },
  });
  const blocks = useWatch({ control: storyForm.control, name: 'blocks' }) ?? [];
  const [error, setError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [refreshOpen, setRefreshOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [chooseStory, setChooseStory] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [pendingPhoto, setPendingPhoto] = useState<PhotoIntent | null>(null);
  const [discardPhoto, setDiscardPhoto] = useState(false);
  const accountId = canWritePrivateCache(queryClient, guard.authEpoch)
    ? (queryClient.getQueryData<{ id: string }>(authKeys.session)?.id ?? null)
    : null;
  const createId = useRef<string | null>(null);
  const [createConflict, setCreateConflict] = useState<Product | null>(null);
  const dirty = form.formState.isDirty || storyForm.formState.isDirty;
  const content = product ?? base;
  const editable =
    canEditCurrentContent(content?.status) && capability.status === 'APPROVED';
  const busy = guard.inputsLocked;
  const wizard = editable;
  const draft = createProductWizardDraft(content);
  const requested = parseProductWizardStepParam(stepParam);
  const step = wizard ? resolveProductWizardStep(requested, draft) : 4;
  const baseToken = base ? draftBase(base) : null;
  // Dirty fields retain their original CAS version even when a background read reports newer data.
  useEffect(() => {
    if (
      !product ||
      (base && (dirty || pendingPhoto || editor)) ||
      (base && draftBase(base) === draftBase(product))
    )
      return;
    form.reset(productToDraftFormValues(product));
    storyForm.reset({ blocks: editableStoryBlocks(product.storyBlocks) });
    setBase(product);
  }, [product, base, dirty, pendingPhoto, editor, form, storyForm]);
  useEffect(() => {
    const dispose = editor?.dispose;
    return () => dispose?.();
  }, [editor]);
  useEffect(() => {
    setEditor(null);
    setPendingPhoto(null);
    setChooseStory(false);
  }, [guard.authEpoch]);
  const restore = useLocalFormRestore({
    form,
    accountId,
    scope: 'product-draft',
    entityId: productId ?? 'new',
    baseToken,
    serverValues: base ? productToDraftFormValues(base) : null,
    fields: productDraftFieldsSchema,
    queryClient,
    canWrite: () => canWritePrivateCache(queryClient, guard.authEpoch),
  });
  const storyRestore = useLocalFormRestore({
    form: storyForm,
    accountId,
    scope: 'product-story',
    entityId: productId ?? 'new',
    baseToken,
    serverValues: base
      ? { blocks: editableStoryBlocks(base.storyBlocks) }
      : null,
    fields: storyDraftFieldsSchema,
    queryClient,
    canWrite: () => canWritePrivateCache(queryClient, guard.authEpoch),
  });

  function install(saved: Product, keepInput = false) {
    queryClient.setQueryData(ownerWorkQueryKeys.detail(saved.id), {
      product: saved,
    });
    setBase(saved);
    if (!keepInput) {
      form.reset(productToDraftFormValues(saved));
      storyForm.reset({ blocks: editableStoryBlocks(saved.storyBlocks) });
      restore.clearDraft();
      storyRestore.clearDraft();
    }
    void queryClient.invalidateQueries({
      queryKey: ownerWorkQueryKeys.cabinet,
    });
  }
  async function run(action: (owns: () => boolean) => Promise<void>) {
    if (!guard.beginLockedTransition()) return false;
    const attempt = guard.captureAttempt();
    const owns = attempt.stillOwnsScreen;
    setError(null);
    try {
      if (productId)
        await queryClient.cancelQueries({
          queryKey: ownerWorkQueryKeys.detail(productId),
        });
      if (!owns()) return false;
      await action(owns);
      return owns();
    } catch (cause) {
      if (owns()) {
        const failure = readFormFailure(cause, productDraftFieldOrder);
        if (failure.disposition !== 'passthrough')
          applyFormFailure(form, failure, productDraftFieldOrder);
        setError(
          failure.formMessage ??
            getImageUploadErrorMessage(cause) ??
            getUserFacingErrorMessage(cause, 'Не удалось сохранить работу'),
        );
      }
      return false;
    } finally {
      if (guard.sessionStillOwns(attempt.operation, attempt.epoch))
        guard.endLockedTransition();
    }
  }
  async function persist(owns: () => boolean): Promise<Product | null> {
    if (!(await form.trigger()) || !owns()) return null;
    const current = productId
      ? queryClient.getQueryData<{ product: Product }>(
          ownerWorkQueryKeys.detail(productId),
        )?.product
      : undefined;
    if (current && dirty && !sameContentVersion(current, baseToken)) {
      setError(
        'Работа изменилась в другой сессии. Ваш текст остаётся на этой странице. Обновите данные перед сохранением.',
      );
      setRefreshOpen(true);
      return null;
    }
    let saved = current ?? base;
    const storyDirty = storyForm.formState.isDirty;
    if (!saved || form.formState.isDirty) {
      const previous = Boolean(saved);
      const input = productDraftToWriteRequest(form.getValues());
      if (!saved && !createId.current)
        createId.current = readOrCreateWorkIntent(accountId);
      const response = saved
        ? await api.products.update(saved.id, {
            ...input,
            expectedVersion: saved.contentVersion,
          })
        : await api.products.create({ ...input, draftId: createId.current! });
      if (!owns()) return null;
      if (
        !previous &&
        !acceptCreatedContent(
          response.product,
          input,
          productDraftToWriteRequest(
            productToDraftFormValues(response.product),
          ),
        )
      ) {
        setCreateConflict(response.product);
        setError(
          'Черновик уже существует и изменился. Ваш текст остаётся на этой странице. Откройте сохранённую работу для проверки.',
        );
        return null;
      }
      if (!previous) clearWorkIntent(accountId);
      if (!saved)
        restore.noteEntityCreated(
          response.product.id,
          draftBase(response.product),
        );
      saved = response.product;
      install(saved, storyDirty);
      if (storyDirty)
        storyRestore.noteEntityCreated(saved.id, draftBase(saved));
      form.reset(productToDraftFormValues(saved));
      restore.clearDraft();
    }
    if (storyDirty && saved) {
      // A retry never guesses a newer version; the server decides if the draft still owns its base.
      const response = await api.products.replaceCreation(saved.id, {
        expectedVersion: saved.contentVersion,
        blocks: writeBlocks(storyForm.getValues().blocks),
      });
      if (!owns()) return null;
      saved = {
        ...saved,
        contentVersion: response.contentVersion,
        storyBlocks: response.blocks,
      };
      install(saved);
    }
    return saved;
  }
  function go(next: number, checkRequired = false) {
    if (busy || pendingPhoto || editor) return;
    if (!wizard) {
      router.replace('/cabinet');
      return;
    }
    setAttempted(checkRequired || attempted);
    if (
      checkRequired &&
      Object.values(productDraftRequiredErrors(form.getValues())).some(Boolean)
    )
      return;
    void run(async (owns) => {
      const saved = await persist(owns);
      if (!saved || !owns()) return;
      if (!canOpenProductWizardStep(next, createProductWizardDraft(saved)))
        return;
      if (!productId)
        navigationGuard.leave(() =>
          router.replace(createProductWizardHref(saved.id, next)),
        );
      else router.setParams({ flow: 'creation', step: String(next) });
    });
  }
  async function saveBeforeLeave() {
    if (!editable || !dirty) return true;
    let saved = false;
    await run(async (owns) => {
      saved = Boolean(await persist(owns));
    });
    return saved;
  }
  const navigationGuard = useProductDraftNavigationGuard({
    dirty,
    busy: busy || Boolean(pendingPhoto) || Boolean(editor),
    saveBeforeLeave,
  });
  function close() {
    if (busy) return;
    if (pendingPhoto || editor) {
      setDiscardPhoto(true);
      return;
    }
    void saveBeforeLeave().then((saved) => {
      if (saved) navigationGuard.leave(() => router.replace('/cabinet'));
    });
  }
  function refresh() {
    if (!productId) return;
    void run(async (owns) => {
      const response = await api.sellers.getProduct(productId);
      if (!owns()) return;
      setPendingPhoto(null);
      setEditor(null);
      install(response.product);
      setRefreshOpen(false);
    });
  }
  function withdraw() {
    if (!content) return;
    void run(async (owns) => {
      const response = await api.products.withdraw(
        content.id,
        content.contentVersion,
      );
      if (!owns()) return;
      install(response.product);
      setWithdrawOpen(false);
      router.setParams({ flow: 'creation', step: '1' });
      await invalidateWorkSurfaces(queryClient, { publicId: content.publicId });
    });
  }
  function deleteDraft() {
    if (!content) return;
    void run(async (owns) => {
      await api.products.remove(content.id, content.contentVersion);
      if (!owns()) return;
      restore.clearDraft();
      storyRestore.clearDraft();
      queryClient.removeQueries({
        queryKey: ownerWorkQueryKeys.detail(content.id),
      });
      void invalidateWorkSurfaces(queryClient, { publicId: content.publicId });
      navigationGuard.leave(() => router.replace('/cabinet'));
    });
  }
  function submit() {
    void run(async (owns) => {
      const saved = await persist(owns);
      if (!saved || !owns()) return;
      const response = await api.products.submit(
        saved.id,
        saved.contentVersion,
      );
      if (!owns()) return;
      install(response.product);
      navigationGuard.leave(() => router.replace('/cabinet'));
    });
  }

  function changeBlocks(next: EditableStoryBlock[]) {
    if (guard.transitionLock.current) return;
    storyForm.setValue('blocks', next, { shouldDirty: true });
  }
  function appendImage(mediaAssetId: string) {
    const current = storyForm.getValues().blocks;
    if (
      current.filter((block) => block.type === 'IMAGE').length >=
      STORY_LIMITS.maxImages
    )
      return;
    storyForm.setValue(
      'blocks',
      [
        ...current,
        {
          key: randomUUID(),
          type: 'IMAGE',
          mediaAssetId,
          altText: null,
        },
      ],
      { shouldDirty: true },
    );
  }
  async function chooseImage(kind: PhotoIntent['kind']) {
    if (!editable || busy || pendingPhoto) return;
    const attempt = guard.captureAttempt();
    try {
      const selection = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: false,
        quality: 1,
      });
      if (
        attempt.stillOwnsScreen() &&
        !selection.canceled &&
        selection.assets[0]
      ) {
        setChooseStory(false);
        setError(null);
        setEditor({ input: selection.assets[0], kind });
      }
    } catch (cause) {
      if (attempt.stillOwnsScreen())
        setError(getUserFacingErrorMessage(cause, 'Не удалось выбрать фото'));
    }
  }
  function editImage(id: string) {
    if (!content || pendingPhoto) return;
    const image = content.images.find((item) => item.id === id);
    if (!image) return;
    void run(async (owns) => {
      const blob = await api.images.getImage(id, { source: true });
      const local = await localPhotoBlob(blob);
      if (!owns()) {
        local.dispose();
        return;
      }
      setEditor({
        input: {
          uri: local.uri,
          width: image.width,
          height: image.height,
          mimeType: blob.type,
        },
        kind: 'WORK_PHOTO',
        replaceAssetId: id,
        dispose: local.dispose,
      });
    });
  }
  async function upload(
    intent: PhotoIntent,
    saved: Product,
    owns: () => boolean,
  ) {
    const result = await api.images.uploadWorkImage(saved.id, intent.blob, {
      kind: intent.kind,
      expectedVersion: intent.expectedVersion,
      idempotencyKey: intent.key,
      replaceAssetId: intent.replaceAssetId,
    });
    if (!owns()) return;
    const latest = await api.sellers.getProduct(saved.id);
    if (!owns()) return;
    install(latest.product);
    setPendingPhoto(null);
    setEditor(null);
    const asset = result.asset;
    if (
      intent.kind === 'STORY_PHOTO' &&
      asset &&
      latest.product.storyImages.some((image) => image.id === asset.id)
    ) {
      // The reference is local until the next CAS story save. Uploaded bytes are already durable.
      storyForm.setValue(
        'blocks',
        [
          ...editableStoryBlocks(latest.product.storyBlocks),
          {
            key: randomUUID(),
            type: 'IMAGE',
            mediaAssetId: asset.id,
            altText: null,
          },
        ],
        { shouldDirty: true },
      );
    }
  }
  function confirmEditor(edit: PhotoEdit) {
    if (!editor || !content) return;
    const picked = editor;
    void run(async (owns) => {
      const saved = await persist(owns);
      if (!saved || !owns()) return;
      const prepared = await preparePhotoEdit(picked.input, edit);
      try {
        if (!owns()) return;
        const intent = {
          blob: prepared.blob,
          key: randomUUID(),
          expectedVersion: saved.contentVersion,
          kind: picked.kind,
          replaceAssetId: picked.replaceAssetId,
        };
        setPendingPhoto(intent);
        setEditor(null);
        await upload(intent, saved, owns);
      } finally {
        prepared.dispose();
      }
    });
  }
  function retryUpload() {
    if (!pendingPhoto || !content) return;
    void run((owns) => upload(pendingPhoto, content, owns));
  }
  function changeImage(action: 'remove' | 'move', id: string, index?: number) {
    if (!content || pendingPhoto) return;
    void run(async (owns) => {
      const saved = await persist(owns);
      if (!saved || !owns()) return;
      if (action === 'remove')
        await api.images.removeWorkImage(saved.id, id, saved.contentVersion);
      else {
        const ids = saved.images.map((image) => image.id);
        const from = ids.indexOf(id);
        if (from < 0 || index === undefined || index < 0 || index >= ids.length)
          return;
        ids.splice(from, 1);
        ids.splice(index, 0, id);
        await api.images.reorderWorkImages(saved.id, ids, saved.contentVersion);
      }
      if (!owns()) return;
      const latest = await api.sellers.getProduct(saved.id);
      if (owns()) install(latest.product);
    });
  }

  function openExistingDraft() {
    if (!createConflict) return;
    clearWorkIntent(accountId);
    navigationGuard.leave(() =>
      router.replace(createProductWizardHref(createConflict.id, 1)),
    );
  }
  function leaveWithoutPhoto() {
    setPendingPhoto(null);
    setEditor(null);
    setDiscardPhoto(false);
    navigationGuard.leave(() => router.replace('/cabinet'));
  }
  return {
    capability,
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
    wizard,
    draft,
    step,
    dirty,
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
  };
}
