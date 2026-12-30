/** @vitest-environment jsdom */
import { act, createElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { MediaMutationDto, Product } from '@bidplace/contracts';
import { preparePhotoEdit } from '../../../../src/lib/media/photo-edit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  draftId as id,
  draftCategoryId as categoryId,
  draftWork as work,
} from '../../../support/draft-work';
import { flush, waitFor } from '../../../support/dom';
import {
  authKeys,
  ownerWorkKeys,
  sellerKeys,
  clearAuthenticatedSession,
} from '../../../../src/lib/query-cache';
import { useProductDraftEditor } from '../../../../src/features/sellers/use-product-draft-editor';
import { useProductDraftNavigationGuard } from '../../../../src/features/sellers/product-draft-navigation';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const api = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
  replaceCreation: vi.fn(),
  uploadWorkImage: vi.fn(),
  submit: vi.fn(),
  getProduct: vi.fn(),
  categories: vi.fn(),
  dispatch: vi.fn(),
  replace: vi.fn(),
  setParams: vi.fn(),
  blocked: false,
  focused: true,
  onRemove: null as
    | null
    | ((event: { data: { action: { type: string } } }) => void),
}));
vi.mock('expo-router', () => ({
  useIsFocused: () => api.focused,
  useRouter: () => ({ replace: api.replace, setParams: api.setParams }),
  useNavigation: () => ({ dispatch: api.dispatch }),
}));
vi.mock('expo-router/build/react-navigation/core', async () => ({
  StackActions: (
    await import('expo-router/build/react-navigation/routers/StackRouter')
  ).StackActions,
  usePreventRemove: (blocked: boolean, onRemove: typeof api.onRemove) => {
    api.blocked = blocked;
    api.onRemove = onRemove;
  },
}));
vi.mock('expo-image-picker', () => ({ launchImageLibraryAsync: vi.fn() }));
vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
  View: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../../../../src/lib/media/photo-edit', () => ({
  localPhotoBlob: vi.fn(),
  preparePhotoEdit: vi.fn(),
}));
vi.mock('../../../../src/providers/api-provider', () => ({
  useApiClient: () => ({
    products: {
      create: api.create,
      update: api.update,
      replaceCreation: api.replaceCreation,
      submit: api.submit,
    },
    sellers: { getProduct: api.getProduct },
    images: { uploadWorkImage: api.uploadWorkImage },
    categories: { list: api.categories },
  }),
}));
const cleanups: Array<() => void> = [];
function mount(productId?: string, stepParam = '1', draftId?: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  client.setQueryData(authKeys.session, { id: 'user-a' });
  client.setQueryData(sellerKeys.profile, {
    sellerProfile: { status: 'APPROVED' },
  });
  let editor!: ReturnType<typeof useProductDraftEditor>;
  const root = createRoot(document.createElement('div'));
  function Harness() {
    editor = useProductDraftEditor({
      productId,
      stepParam,
      draftId,
      capability: { status: 'APPROVED', isError: false },
    });
    return null;
  }
  act(() =>
    root.render(
      createElement(QueryClientProvider, { client }, createElement(Harness)),
    ),
  );
  cleanups.push(() => {
    act(() => root.unmount());
    client.clear();
  });
  return {
    client,
    setFocused(focused: boolean) {
      api.focused = focused;
      act(() =>
        root.render(
          createElement(
            QueryClientProvider,
            { client },
            createElement(Harness),
          ),
        ),
      );
    },
    get editor() {
      return editor;
    },
  };
}
function removal() {
  expect(api.blocked).toBe(true);
  act(() => api.onRemove?.({ data: { action: { type: 'POP' } } }));
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}
async function loaded(view: ReturnType<typeof mount>) {
  await waitFor(() => expect(view.editor.base?.id).toBe(id));
}
beforeEach(() => {
  vi.resetAllMocks();
  api.blocked = false;
  api.focused = true;
  api.onRemove = null;
  api.categories.mockResolvedValue({
    categories: [{ id: categoryId, name: 'Painting', slug: 'painting' }],
  });
  api.getProduct.mockResolvedValue({ product: work() });
});
afterEach(() => {
  cleanups.splice(0).forEach((fn) => fn());
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe('current version Work editor', () => {
  it('keeps unsaved title on a failed navigation save and retries the original CAS', async () => {
    const view = mount(id);
    await loaded(view);
    act(() =>
      view.editor.form.setValue('title', 'Unsaved title', {
        shouldDirty: true,
      }),
    );
    api.update.mockRejectedValueOnce(new Error('offline'));
    removal();
    await waitFor(() => expect(view.editor.busy).toBe(false));
    expect(api.update).toHaveBeenCalledWith(
      id,
      expect.objectContaining({ title: 'Unsaved title', expectedVersion: 0 }),
    );
    expect(view.editor.form.getValues('title')).toBe('Unsaved title');
    expect(api.dispatch).not.toHaveBeenCalled();
    expect(api.blocked).toBe(true);
    const response = deferred<{ product: Product }>();
    api.update.mockReturnValueOnce(response.promise);
    removal();
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(2));
    removal();
    expect(api.update).toHaveBeenCalledTimes(2);
    expect(api.dispatch).not.toHaveBeenCalled();
    await act(async () =>
      response.resolve({
        product: work({ title: 'Unsaved title', contentVersion: 1 }),
      }),
    );
    await waitFor(() => expect(api.dispatch).toHaveBeenCalledTimes(1));
    expect(view.editor.form.getValues('title')).toBe('Unsaved title');
  });
  it('saves dirty ordered story before leaving, without deleting it after a failed request', async () => {
    const view = mount(id, '3');
    await loaded(view);
    act(() =>
      view.editor.changeBlocks([
        { key: 'a', type: 'PARAGRAPH', text: 'Story' },
      ]),
    );
    api.replaceCreation.mockRejectedValueOnce(new Error('offline'));
    removal();
    await waitFor(() => expect(view.editor.busy).toBe(false));
    expect(view.editor.blocks[0]).toMatchObject({ text: 'Story' });
    expect(api.dispatch).not.toHaveBeenCalled();
    api.replaceCreation.mockResolvedValueOnce({
      contentVersion: 1,
      blocks: [
        {
          id: '85555555-5555-4555-8555-555555555555',
          position: 0,
          type: 'PARAGRAPH',
          text: 'Story',
        },
      ],
    });
    removal();
    await waitFor(() => expect(api.dispatch).toHaveBeenCalledTimes(1));
    expect(api.replaceCreation).toHaveBeenLastCalledWith(id, {
      expectedVersion: 0,
      blocks: [{ type: 'PARAGRAPH', text: 'Story' }],
    });
    expect(api.update).not.toHaveBeenCalled();
  });
  it('retains the unsaved story against the version of a confirmed text save', async () => {
    const view = mount(id);
    await loaded(view);
    act(() => {
      view.editor.form.setValue('title', 'Saved title update', {
        shouldDirty: true,
      });
      view.editor.changeBlocks([
        { type: 'PARAGRAPH', key: 'story', text: 'Unsaved story' },
      ]);
    });
    api.update.mockResolvedValueOnce({
      product: work({ title: 'Saved title update', contentVersion: 1 }),
    });
    api.replaceCreation.mockRejectedValueOnce(new Error('offline'));
    act(() => view.editor.go(2));
    await waitFor(() => expect(view.editor.error).toBeTruthy());
    expect(api.replaceCreation).toHaveBeenCalledWith(id, {
      expectedVersion: 1,
      blocks: [{ type: 'PARAGRAPH', text: 'Unsaved story' }],
    });
    expect(view.editor.blocks[0]).toMatchObject({ text: 'Unsaved story' });
    expect(
      JSON.parse(
        window.localStorage.getItem(
          `bidplace:draft:user-a:product-story:${id}`,
        )!,
      ),
    ).toMatchObject({
      base: `${id}:1`,
      values: { blocks: [{ type: 'PARAGRAPH', text: 'Unsaved story' }] },
    });
  });
  const savedParagraph = {
    id: '85555555-5555-4555-8555-555555555555',
    type: 'PARAGRAPH' as const,
    position: 0,
    text: 'Saved story',
  };
  const storyAsset = {
    ...work().images[0],
    id: '95555555-5555-4555-8555-555555555555',
    kind: 'STORY_PHOTO' as const,
    previewUrl: '/api/images/95555555-5555-4555-8555-555555555555',
  };
  const storyCopyKey = `bidplace:draft:user-a:product-story:${id}`;
  async function beginStoryUpload() {
    api.getProduct.mockResolvedValue({
      product: work({ storyBlocks: [savedParagraph] }),
    });
    const view = mount(id, '3');
    await loaded(view);
    const blob = new Blob(['fixture'], { type: 'image/png' });
    const input = {
      uri: 'blob:fixture',
      width: 120,
      height: 120,
      file: blob,
      mimeType: 'image/png',
    };
    vi.mocked(preparePhotoEdit).mockResolvedValue({
      input,
      blob,
      dispose: () => undefined,
    });
    const pending = deferred<MediaMutationDto>();
    api.uploadWorkImage.mockReturnValueOnce(pending.promise);
    act(() => view.editor.setEditor({ input, kind: 'STORY_PHOTO' }));
    act(() =>
      view.editor.confirmEditor({
        rotate: 0,
        flipHorizontal: false,
        flipVertical: false,
        crop: null,
      }),
    );
    await waitFor(() => expect(api.uploadWorkImage).toHaveBeenCalledOnce());
    expect(view.editor.pendingPhoto?.expectedVersion).toBe(0);
    expect(view.editor.pendingPhoto?.kind).toBe('STORY_PHOTO');
    expect(view.editor.storyUploading).toBe(true);
    // Generic edits would allow structural changes and stay fully locked.
    act(() => view.editor.changeBlocks([]));
    act(() => view.editor.editStoryText('unknown-key', 'Ignored'));
    act(() =>
      view.editor.editStoryText(savedParagraph.id, 'Ignored', 'altText'),
    );
    expect(view.editor.blocks).toMatchObject([
      { id: savedParagraph.id, type: 'PARAGRAPH', text: 'Saved story' },
    ]);
    act(() =>
      view.editor.editStoryText(savedParagraph.id, 'Unsaved while uploading'),
    );
    expect(view.editor.blocks).toMatchObject([
      {
        id: savedParagraph.id,
        type: 'PARAGRAPH',
        text: 'Unsaved while uploading',
      },
    ]);
    expect(view.editor.busy).toBe(true);
    removal();
    expect(api.replaceCreation).not.toHaveBeenCalled();
    expect(api.dispatch).not.toHaveBeenCalled();
    return { view, pending };
  }
  it('rebases only its own confirmed story upload and preserves the exact in-flight text for the next CAS', async () => {
    const { view, pending } = await beginStoryUpload();
    api.getProduct.mockResolvedValueOnce({
      product: work({
        contentVersion: 1,
        storyBlocks: [savedParagraph],
        storyImages: [storyAsset],
      }),
    });
    await act(async () =>
      pending.resolve({ contentVersion: 1, asset: storyAsset }),
    );
    await waitFor(() => expect(view.editor.busy).toBe(false));
    expect(view.editor.base?.contentVersion).toBe(1);
    expect(view.editor.blocks).toMatchObject([
      { type: 'PARAGRAPH', text: 'Unsaved while uploading' },
      { type: 'IMAGE', mediaAssetId: storyAsset.id },
    ]);
    expect(
      JSON.parse(window.localStorage.getItem(storyCopyKey)!),
    ).toMatchObject({
      base: `${id}:1`,
      values: {
        blocks: [
          { text: 'Unsaved while uploading' },
          { mediaAssetId: storyAsset.id },
        ],
      },
    });
    api.replaceCreation.mockResolvedValueOnce({
      contentVersion: 2,
      blocks: [
        { ...savedParagraph, text: 'Unsaved while uploading' },
        {
          id: 'a5555555-5555-4555-8555-555555555555',
          position: 1,
          type: 'IMAGE',
          mediaAssetId: storyAsset.id,
          altText: null,
        },
      ],
    });
    removal();
    await waitFor(() => expect(api.dispatch).toHaveBeenCalledOnce());
    expect(api.replaceCreation).toHaveBeenCalledExactlyOnceWith(id, {
      expectedVersion: 1,
      blocks: [
        {
          id: savedParagraph.id,
          type: 'PARAGRAPH',
          text: 'Unsaved while uploading',
        },
        { type: 'IMAGE', mediaAssetId: storyAsset.id, altText: null },
      ],
    });
  });
  it('retains the original dirty story base when another mutation wins after the photo response', async () => {
    const { view, pending } = await beginStoryUpload();
    api.getProduct.mockResolvedValueOnce({
      product: work({
        contentVersion: 2,
        storyBlocks: [{ ...savedParagraph, text: 'Remote text' }],
        storyImages: [storyAsset],
      }),
    });
    await act(async () =>
      pending.resolve({ contentVersion: 1, asset: storyAsset }),
    );
    await waitFor(() => expect(view.editor.refreshOpen).toBe(true));
    expect(view.editor.content?.contentVersion).toBe(2);
    expect(view.editor.base?.contentVersion).toBe(0);
    expect(view.editor.blocks).toMatchObject([
      { type: 'PARAGRAPH', text: 'Unsaved while uploading' },
    ]);
    expect(view.editor.pendingPhoto).toBeNull();
    expect(view.editor.dirty).toBe(true);
    await waitFor(() =>
      expect(
        JSON.parse(window.localStorage.getItem(storyCopyKey)!),
      ).toMatchObject({
        base: `${id}:0`,
        values: { blocks: [{ text: 'Unsaved while uploading' }] },
      }),
    );
    act(() => view.editor.setRefreshOpen(false));
    act(() => view.editor.go(4));
    await waitFor(() => expect(view.editor.refreshOpen).toBe(true));
    expect(api.replaceCreation).not.toHaveBeenCalled();
    expect(api.update).not.toHaveBeenCalled();
    expect(api.dispatch).not.toHaveBeenCalled();
  });
  it('does not replace a newer cached Work with the possibly stale confirmation read', async () => {
    const { view, pending } = await beginStoryUpload();
    const remote = work({
      contentVersion: 2,
      storyBlocks: [{ ...savedParagraph, text: 'Newer cached text' }],
      storyImages: [storyAsset],
    });
    act(() =>
      view.client.setQueryData(ownerWorkKeys.detail(id), { product: remote }),
    );
    api.getProduct.mockResolvedValueOnce({
      product: work({
        contentVersion: 1,
        storyBlocks: [savedParagraph],
        storyImages: [storyAsset],
      }),
    });
    await act(async () =>
      pending.resolve({ contentVersion: 1, asset: storyAsset }),
    );
    await waitFor(() => expect(view.editor.refreshOpen).toBe(true));
    expect(view.client.getQueryData(ownerWorkKeys.detail(id))).toEqual({
      product: remote,
    });
    expect(view.editor.base?.contentVersion).toBe(0);
    expect(view.editor.blocks).toMatchObject([
      { text: 'Unsaved while uploading' },
    ]);
    expect(api.replaceCreation).not.toHaveBeenCalled();
    expect(api.update).not.toHaveBeenCalled();
  });
  it('does not reopen the original text-only lock after the screen loses and regains focus', async () => {
    const { view, pending } = await beginStoryUpload();
    const getCount = api.getProduct.mock.calls.length;
    view.setFocused(false);
    expect(view.editor.storyUploading).toBe(false);
    view.setFocused(true);
    expect(view.editor.storyUploading).toBe(false);
    act(() =>
      view.editor.editStoryText(savedParagraph.id, 'Ignored stale owner'),
    );
    expect(view.editor.blocks).toMatchObject([
      { text: 'Unsaved while uploading' },
    ]);
    await act(async () =>
      pending.resolve({ contentVersion: 1, asset: storyAsset }),
    );
    await waitFor(() => expect(view.editor.busy).toBe(false));
    expect(view.editor.base?.contentVersion).toBe(0);
    expect(view.editor.blocks).toMatchObject([
      { text: 'Unsaved while uploading' },
    ]);
    expect(api.getProduct.mock.calls.length).toBe(getCount);
    expect(api.replaceCreation).not.toHaveBeenCalled();
  });
  it('ignores a late story upload result and local edit attempt after the auth epoch retires', async () => {
    const { view, pending } = await beginStoryUpload();
    await act(async () => {
      await clearAuthenticatedSession(view.client);
    });
    // Query retirement itself can refetch a still-mounted observer. The late
    // upload completion must not start a further owned Work read.
    await flush();
    const getCount = api.getProduct.mock.calls.length;
    const blocksBefore = view.editor.storyForm.getValues().blocks;
    act(() =>
      view.editor.editStoryText(savedParagraph.id, 'Should not be installed'),
    );
    expect(view.editor.storyForm.getValues().blocks).toEqual(blocksBefore);
    await act(async () =>
      pending.resolve({ contentVersion: 1, asset: storyAsset }),
    );
    await flush();
    expect(view.editor.storyUploading).toBe(false);
    expect(view.editor.pendingPhoto).toBeNull();
    expect(view.client.getQueryData(ownerWorkKeys.detail(id))).toBeUndefined();
    expect(api.getProduct.mock.calls.length).toBe(getCount);
    expect(api.replaceCreation).not.toHaveBeenCalled();
    expect(api.dispatch).not.toHaveBeenCalled();
  });
  it('allows only the virtual first paragraph to materialize while an empty story upload owns the lock', async () => {
    const view = mount(id, '3');
    await loaded(view);
    const blob = new Blob(['fixture'], { type: 'image/png' });
    const input = {
      uri: 'blob:fixture',
      width: 120,
      height: 120,
      file: blob,
      mimeType: 'image/png',
    };
    vi.mocked(preparePhotoEdit).mockResolvedValue({
      input,
      blob,
      dispose: () => undefined,
    });
    const pending = deferred<MediaMutationDto>();
    api.uploadWorkImage.mockReturnValueOnce(pending.promise);
    act(() => view.editor.setEditor({ input, kind: 'STORY_PHOTO' }));
    act(() =>
      view.editor.confirmEditor({
        rotate: 0,
        flipHorizontal: false,
        flipVertical: false,
        crop: null,
      }),
    );
    await waitFor(() => expect(view.editor.storyUploading).toBe(true));
    act(() => view.editor.editStoryText('unknown-old-key', 'Ignored'));
    act(() =>
      view.editor.changeBlocks([
        { key: 'other', type: 'HEADING', text: 'Ignored' },
      ]),
    );
    expect(view.editor.blocks).toEqual([]);
    act(() => view.editor.editStoryText('virtual', 'First', 'text', true));
    act(() =>
      view.editor.editStoryText('another-virtual', 'Ignored', 'text', true),
    );
    expect(view.editor.blocks).toEqual([
      { key: 'virtual', type: 'PARAGRAPH', text: 'First' },
    ]);
    expect(api.replaceCreation).not.toHaveBeenCalled();
    api.getProduct.mockResolvedValueOnce({
      product: work({ contentVersion: 1, storyImages: [storyAsset] }),
    });
    await act(async () =>
      pending.resolve({ contentVersion: 1, asset: storyAsset }),
    );
    await waitFor(() => expect(view.editor.storyUploading).toBe(false));
    expect(view.editor.blocks).toMatchObject([
      { key: 'virtual', type: 'PARAGRAPH', text: 'First' },
      { type: 'IMAGE', mediaAssetId: storyAsset.id },
    ]);
  });
  it('does not navigate on a route-removal action while an ordinary save is in flight', async () => {
    const view = mount(id);
    await loaded(view);
    act(() =>
      view.editor.form.setValue('title', 'Dirty title', { shouldDirty: true }),
    );
    const pending = deferred<{ product: Product }>();
    api.update.mockReturnValue(pending.promise);
    act(() => view.editor.go(2));
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
    removal();
    await act(async () =>
      pending.resolve({
        product: work({ title: 'Dirty title', contentVersion: 1 }),
      }),
    );
    await waitFor(() => expect(api.setParams).toHaveBeenCalledTimes(1));
    expect(api.dispatch).not.toHaveBeenCalled();
  });
  it('detects an intervening edit and does not PATCH using a fresh remote version', async () => {
    const view = mount(id);
    await loaded(view);
    act(() =>
      view.editor.form.setValue('title', 'My text', { shouldDirty: true }),
    );
    act(() =>
      view.client.setQueryData(ownerWorkKeys.detail(id), {
        product: work({ title: 'Different editor', contentVersion: 1 }),
      }),
    );
    await flush();
    act(() => view.editor.go(2));
    await waitFor(() => expect(view.editor.refreshOpen).toBe(true));
    expect(api.update).not.toHaveBeenCalled();
    expect(view.editor.form.getValues('title')).toBe('My text');
  });
  it('reuses the create identity after an uncertain response and never updates a mismatched replay', async () => {
    const view = mount();
    await waitFor(() => expect(view.editor.categories.isSuccess).toBe(true));
    act(() => {
      view.editor.form.setValue('title', 'My new title', { shouldDirty: true });
      view.editor.form.setValue('categoryId', categoryId, {
        shouldDirty: true,
      });
    });
    api.create.mockRejectedValueOnce(new Error('response lost'));
    act(() => view.editor.go(2, true));
    await waitFor(() => expect(view.editor.error).toBeTruthy());
    api.create.mockResolvedValueOnce({
      product: work({ title: 'Changed remotely', contentVersion: 1 }),
    });
    act(() => view.editor.go(2, true));
    await waitFor(() =>
      expect(view.editor.createConflict?.title).toBe('Changed remotely'),
    );
    expect(api.create).toHaveBeenCalledTimes(2);
    expect(api.create.mock.calls[0]?.[0].draftId).toBe(
      api.create.mock.calls[1]?.[0].draftId,
    );
    expect(api.update).not.toHaveBeenCalled();
    expect(api.replace).not.toHaveBeenCalled();
    expect(api.dispatch).not.toHaveBeenCalled();
    expect(view.editor.form.getValues('title')).toBe('My new title');

    // The conflict action deliberately leaves dirty local text. Dispatch the
    // precise replacement synchronously while that guard is disarmed; a
    // deferred router.replace would re-arm the guard before removal.
    const applied = vi.fn();
    api.dispatch.mockImplementationOnce((action) => {
      if (!api.blocked) applied(action);
    });
    act(() => view.editor.openExistingDraft());
    await waitFor(() =>
      expect(applied).toHaveBeenCalledExactlyOnceWith({
        type: 'REPLACE',
        payload: {
          name: 'products/[id]',
          params: { id, flow: 'creation', step: '1' },
        },
      }),
    );
    expect(api.replace).not.toHaveBeenCalled();
    expect(api.update).not.toHaveBeenCalled();
    expect(view.editor.form.getValues('title')).toBe('My new title');
    // No dispatch in this harness actually unmounts the screen. The dirty
    // guard must be re-armed rather than staying disabled indefinitely.
    expect(api.blocked).toBe(true);
  });
  it('drops a save response after its session was retired', async () => {
    const view = mount(id);
    await loaded(view);
    act(() =>
      view.editor.form.setValue('title', 'Private text', { shouldDirty: true }),
    );
    const response = deferred<{ product: Product }>();
    api.update.mockReturnValue(response.promise);
    act(() => view.editor.go(2));
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
    await act(async () => {
      await clearAuthenticatedSession(view.client);
    });
    await act(async () =>
      response.resolve({
        product: work({ title: 'Private text', contentVersion: 1 }),
      }),
    );
    await flush();
    expect(view.client.getQueryData(ownerWorkKeys.detail(id))).toBeUndefined();
    expect(api.setParams).not.toHaveBeenCalled();
  });
  it('does not submit after author approval is revoked during the preceding save', async () => {
    const view = mount(id);
    await loaded(view);
    act(() =>
      view.editor.form.setValue('title', 'Edited', { shouldDirty: true }),
    );
    const response = deferred<{ product: Product }>();
    api.update.mockReturnValueOnce(response.promise);
    act(() => view.editor.submit());
    await waitFor(() => expect(api.update).toHaveBeenCalledOnce());
    view.client.setQueryData(sellerKeys.profile, {
      sellerProfile: { status: 'SUSPENDED' },
    });
    await act(async () =>
      response.resolve({
        product: work({ title: 'Edited', contentVersion: 1 }),
      }),
    );
    await waitFor(() => expect(view.editor.busy).toBe(false));
    expect(api.submit).not.toHaveBeenCalled();
    expect(api.replace).not.toHaveBeenCalled();
  });
  it('does not replay an exit after the confirmed save loses its author capability', async () => {
    const view = mount(id);
    await loaded(view);
    act(() =>
      view.editor.form.setValue('title', 'Edited', { shouldDirty: true }),
    );
    api.update.mockResolvedValueOnce({
      product: work({ title: 'Edited', contentVersion: 1 }),
    });
    // Revocation arrives as the confirmed content is installed, before the
    // outer operation has completed and can decide whether to navigate.
    const stop = view.client.getQueryCache().subscribe(({ query }) => {
      if (query.queryKey[0] !== 'seller' || query.queryKey[1] !== 'product')
        return;
      const data = query.state.data as { product?: Product } | undefined;
      if (data?.product?.contentVersion !== 1) return;
      view.client.setQueryData(sellerKeys.profile, {
        sellerProfile: { status: 'SUSPENDED' },
      });
    });
    try {
      removal();
      await waitFor(() => expect(api.update).toHaveBeenCalledOnce());
      await waitFor(() => expect(view.editor.busy).toBe(false));
      expect(api.dispatch).not.toHaveBeenCalled();
      expect(api.replace).not.toHaveBeenCalled();
    } finally {
      stop();
    }
  });
  it('does not open editing or the creation flow when a confirmed review is pending', async () => {
    api.getProduct.mockResolvedValue({
      product: work({ status: 'PENDING_REVIEW' }),
    });
    const view = mount(id);
    await loaded(view);
    expect(view.editor.editable).toBe(false);
    expect(view.editor.step).toBe(4);
  });
});

it('debounces meaningful work edits to one server CAS and keeps navigation single-flight', async () => {
  const view = mount(id);
  await loaded(view);
  vi.useFakeTimers();
  try {
    const response = deferred<{ product: Product }>();
    api.update.mockReturnValueOnce(response.promise);
    act(() =>
      view.editor.form.setValue('title', 'First', { shouldDirty: true }),
    );
    await act(async () => vi.advanceTimersByTimeAsync(600));
    act(() =>
      view.editor.form.setValue('title', 'Most recent', { shouldDirty: true }),
    );
    await act(async () => vi.advanceTimersByTimeAsync(600));
    expect(api.update).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(api.update).toHaveBeenCalledExactlyOnceWith(
      id,
      expect.objectContaining({ title: 'Most recent', expectedVersion: 0 }),
    );
    act(() => view.editor.go(2));
    expect(api.update).toHaveBeenCalledTimes(1);
    expect(api.setParams).not.toHaveBeenCalled();
    await act(async () =>
      response.resolve({
        product: work({ title: 'Most recent', contentVersion: 1 }),
      }),
    );
    expect(view.editor.form.getValues('title')).toBe('Most recent');
    expect(view.editor.dirty).toBe(false);
    expect(view.editor.base?.contentVersion).toBe(1);
    await act(async () => vi.advanceTimersByTimeAsync(1500));
    expect(api.update).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it('does not silently rebase a background save onto a remote edit or retry an unchanged failed draft', async () => {
  const view = mount(id);
  await loaded(view);
  vi.useFakeTimers();
  try {
    act(() =>
      view.editor.form.setValue('title', 'Unsaved', { shouldDirty: true }),
    );
    act(() =>
      view.client.setQueryData(ownerWorkKeys.detail(id), {
        product: work({ title: 'Remote', contentVersion: 1 }),
      }),
    );
    await act(async () => vi.advanceTimersByTimeAsync(1100));
    expect(api.update).not.toHaveBeenCalled();
    expect(view.editor.refreshOpen).toBe(true);
    expect(view.editor.form.getValues('title')).toBe('Unsaved');
    expect(view.editor.dirty).toBe(true);
    act(() => view.editor.setRefreshOpen(false));
    await act(async () => vi.advanceTimersByTimeAsync(2500));
    expect(api.update).not.toHaveBeenCalled();
    expect(view.editor.refreshOpen).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it('reserves one new work on the same editor route after idle editing and only navigates on Continue', async () => {
  const view = mount();
  vi.useFakeTimers();
  try {
    await act(async () => vi.advanceTimersByTimeAsync(1500));
    expect(api.create).not.toHaveBeenCalled();
    api.create.mockImplementationOnce(async (input) => ({
      product: work({
        id: input.draftId,
        title: input.title,
        categoryId: null,
        images: [],
      }),
    }));
    act(() =>
      view.editor.form.setValue('title', 'New draft', { shouldDirty: true }),
    );
    await act(async () => vi.advanceTimersByTimeAsync(1100));
    const createdId = api.create.mock.calls[0]?.[0].draftId;
    expect(createdId).toBeTruthy();
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(api.setParams).toHaveBeenCalledWith({
      draftId: createdId,
      step: '1',
    });
    expect(api.replace).not.toHaveBeenCalled();
    expect(api.dispatch).not.toHaveBeenCalled();
    expect(view.editor.form.getValues('title')).toBe('New draft');
    expect(api.update).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it('resumes the saved draftId on the new-work route without a new POST', async () => {
  api.getProduct.mockResolvedValue({
    product: work({ images: [], uniqueness: 'Единственный экземпляр' }),
  });
  const view = mount(undefined, '1', id);
  await loaded(view);
  expect(api.getProduct).toHaveBeenCalledWith(id);
  expect(view.editor.form.getValues('title')).toBe('Saved title');
  expect(api.create).not.toHaveBeenCalled();
  act(() => view.editor.go(2, true));
  await waitFor(() =>
    expect(api.dispatch).toHaveBeenCalledExactlyOnceWith({
      type: 'REPLACE',
      payload: {
        name: 'products/[id]',
        params: { id, flow: 'creation', step: '2' },
      },
    }),
  );
  expect(api.create).not.toHaveBeenCalled();
});

it('dispatches a completed save navigation only after its write lock is released', () => {
  const root = createRoot(document.createElement('div'));
  cleanups.push(() => act(() => root.unmount()));
  let navigation!: ReturnType<typeof useProductDraftNavigationGuard>;
  const saveBeforeLeave = vi.fn(async () => true);
  function Harness({ busy }: { busy: boolean }) {
    navigation = useProductDraftNavigationGuard({
      dirty: false,
      busy,
      saveBeforeLeave,
    });
    return null;
  }
  act(() => root.render(createElement(Harness, { busy: true })));
  act(() => navigation.replace('cabinet'));
  // Dispatching before the write transition unlocks can be denied as busy.
  expect(api.dispatch).not.toHaveBeenCalled();
  expect(api.blocked).toBe(true);
  removal();
  expect(saveBeforeLeave).not.toHaveBeenCalled();
  act(() => root.render(createElement(Harness, { busy: false })));
  expect(api.dispatch).toHaveBeenCalledExactlyOnceWith({
    type: 'REPLACE',
    payload: { name: 'cabinet', params: undefined },
  });
  expect(api.blocked).toBe(false);
});
