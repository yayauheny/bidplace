/** @vitest-environment jsdom */
import { act, createElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Product } from '@bidplace/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, waitFor } from '../../../../src/testing/dom';
import {
  authKeys,
  ownerWorkKeys,
  clearAuthenticatedSession,
} from '../../../../src/lib/query-cache';
import { useProductDraftEditor } from '../../../../src/features/sellers/use-product-draft-editor';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const api = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
  replaceCreation: vi.fn(),
  submit: vi.fn(),
  getProduct: vi.fn(),
  categories: vi.fn(),
  dispatch: vi.fn(),
  replace: vi.fn(),
  setParams: vi.fn(),
  blocked: false,
  onRemove: null as
    | null
    | ((event: { data: { action: { type: string } } }) => void),
}));
vi.mock('expo-router', () => ({
  useIsFocused: () => true,
  useRouter: () => ({ replace: api.replace, setParams: api.setParams }),
  useNavigation: () => ({ dispatch: api.dispatch }),
}));
vi.mock('expo-router/build/react-navigation/core', () => ({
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
vi.mock('../../../../src/hooks/use-seller-capability', () => ({
  useSellerCapability: () => ({
    status: 'APPROVED',
    isLoading: false,
    isError: false,
  }),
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
    categories: { list: api.categories },
  }),
}));
const id = '11111111-1111-4111-8111-111111111111',
  categoryId = '33333333-3333-4333-8333-333333333333';
const date = '2026-09-27T00:00:00.000Z';
function work(overrides: Partial<Product> = {}): Product {
  return {
    id,
    publicId: 'draftwork01',
    sellerProfileId: '44444444-4444-4444-8444-444444444444',
    categoryId,
    title: 'Saved title',
    story: null,
    technique: null,
    materials: null,
    dimensions: null,
    year: null,
    condition: null,
    uniqueness: null,
    provenance: null,
    deliveryInfo: null,
    status: 'DRAFT',
    contentVersion: 0,
    publicationReady: false,
    publishedAt: null,
    images: [
      {
        id: '55555555-5555-4555-8555-555555555555',
        kind: 'WORK_PHOTO',
        state: 'READY',
        position: 0,
        previewUrl: '/api/images/55555555-5555-4555-8555-555555555555',
        fullUrl: null,
        width: 120,
        height: 120,
      },
    ],
    storyImages: [],
    storyBlocks: [],
    lastModerationReason: null,
    createdAt: date,
    updatedAt: date,
    ...overrides,
  };
}
const cleanups: Array<() => void> = [];
function mount(productId?: string, stepParam = '1') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  client.setQueryData(authKeys.session, { id: 'user-a' });
  let editor!: ReturnType<typeof useProductDraftEditor>;
  const root = createRoot(document.createElement('div'));
  function Harness() {
    editor = useProductDraftEditor({ productId, stepParam });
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
    expect(view.editor.form.getValues('title')).toBe('My new title');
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
