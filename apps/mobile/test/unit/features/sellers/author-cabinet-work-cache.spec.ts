/**
 * @vitest-environment jsdom
 */
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clearAuthenticatedSession,
  ownerWorkKeys,
  portfolioKeys,
} from '../../../../src/lib/query-cache';
import { flush, setInput } from '../../../support/dom';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const productId = '11111111-1111-4111-8111-111111111111';
const categoryId = '33333333-3333-4333-8333-333333333333';

const harness = vi.hoisted(() => ({
  listCategories: vi.fn(),
  getProduct: vi.fn(),
  updateProduct: vi.fn(),
  withdrawProduct: vi.fn(),
  getImage: vi.fn(),
  auth: {
    isAuthenticated: true,
    isAdmin: false,
    logout: vi.fn(),
    user: {
      id: 'user-a',
      email: 'author@example.com',
      emailVerifiedAt: '2026-09-27T00:00:00.000Z',
      role: 'user',
    },
  },
  getMyProfile: vi.fn(),
  listCabinetWorks: vi.fn(),
  publicReads: { count: 0 },
}));

vi.mock('../../../../src/components/layout/PageScrollView', () => ({
  PageScrollView: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
}));

vi.mock('../../../../src/components/figma/FigmaChoiceChip', () => ({
  FigmaChoiceChip: ({
    label,
    selected,
    onPress,
    disabled,
  }: {
    label: string;
    selected: boolean;
    onPress: () => void;
    disabled?: boolean;
  }) =>
    createElement(
      'button',
      {
        type: 'button',
        disabled,
        'aria-pressed': selected,
        onClick: onPress,
      },
      label,
    ),
}));

vi.mock('../../../../src/components/figma/FigmaSelectField', () => ({
  FigmaSelectField: ({
    label,
    value,
    onPress,
  }: {
    label: string;
    value: string;
    onPress: () => void;
  }) =>
    createElement(
      'button',
      {
        type: 'button',
        'aria-label': label,
        onClick: onPress,
      },
      value || label,
    ),
}));

vi.mock('react-native-svg', () => {
  const shape = ({ children }: { children?: ReactNode }) =>
    createElement('svg', null, children);
  return {
    default: shape,
    Svg: shape,
    SvgXml: shape,
    Circle: shape,
    Ellipse: shape,
    G: shape,
    Line: shape,
    Path: shape,
    Rect: shape,
  };
});

// Named icon exports stay undefined (same as other specs); only HugeiconsIcon
// is used at runtime by the components under test.
vi.mock('@hugeicons/react-native', () => ({
  HugeiconsIcon: () => null,
}));

vi.mock('expo-image', () => ({
  Image: () => null,
}));

vi.mock('react-native', () => ({
  TextInput: () => null,
  Platform: { OS: 'web' },
  View: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  ActivityIndicator: () => null,
  Pressable: ({
    children,
    onPress,
    accessibilityLabel,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    accessibilityLabel?: string;
  }) =>
    createElement(
      'button',
      { type: 'button', onClick: onPress, 'aria-label': accessibilityLabel },
      children,
    ),
  StyleSheet: {
    create: (styles: unknown) => styles,
    flatten: (style: unknown) => style,
    compose: (a: unknown) => a,
    absoluteFill: {},
  },
}));

vi.mock('expo-router', () => ({
  useIsFocused: () => true,
  useRouter: () => ({ replace: vi.fn(), setParams: vi.fn(), push: vi.fn() }),
  useNavigation: () => ({ dispatch: vi.fn() }),
  Link: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
}));

vi.mock('expo-router/build/react-navigation/core', () => ({
  usePreventRemove: () => undefined,
}));

vi.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: vi.fn(),
}));

vi.mock('../../../../src/providers/auth-provider', () => ({
  useAuth: () => harness.auth,
}));

vi.mock('../../../../src/providers/api-provider', () => ({
  useApiClient: () => ({
    categories: { list: harness.listCategories },
    sellers: {
      getProduct: harness.getProduct,
      getMyProfile: harness.getMyProfile,
    },
    products: {
      create: vi.fn(),
      update: harness.updateProduct,
      withdraw: harness.withdrawProduct,
      submit: vi.fn(),
    },
    images: { getImage: harness.getImage },
    portfolio: { listCabinetWorks: harness.listCabinetWorks },
  }),
}));

vi.mock('../../../../src/features/auth/AccountLogoutButton', () => ({
  AccountLogoutButton: () =>
    createElement('button', { type: 'button' }, 'Выйти'),
}));

vi.mock('../../../../src/components/layout', () => ({
  AppShell: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  FormPageShell: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  FormPageColumns: ({
    children,
    sidebar,
  }: {
    children?: ReactNode;
    sidebar?: ReactNode;
  }) => createElement('div', null, sidebar, children),
}));

vi.mock('../../../../src/components/shared/InfrastructurePageStatus', () => ({
  InfrastructurePageStatus: () => null,
}));

vi.mock('../../../../src/components/ui', () => {
  function PressButton({
    label,
    onPress,
    disabled,
  }: {
    label: string;
    onPress?: () => void;
    disabled?: boolean;
  }) {
    return createElement(
      'button',
      {
        type: 'button',
        disabled: Boolean(disabled),
        onClick: () => {
          if (!disabled) onPress?.();
        },
      },
      label,
    );
  }
  return {
    AppDialog: ({
      open,
      title,
      children,
    }: {
      open: boolean;
      title?: string;
      children?: ReactNode;
    }) =>
      open ? createElement('div', { role: 'dialog' }, title, children) : null,
    AppText: ({ children }: { children?: ReactNode }) =>
      createElement('span', null, children),
    FormSection: ({ children }: { children?: ReactNode }) =>
      createElement('section', null, children),
    ImagePlaceholder: ({ label }: { label: string }) =>
      createElement('div', null, label),
    PageHeader: ({ title }: { title: string }) =>
      createElement('h1', null, title),
    PageState: () => null,
    PrimaryButton: PressButton,
    SecondaryButton: PressButton,
    TextButton: PressButton,
    ResilientRemoteImage: ({
      accessibilityLabel,
    }: {
      accessibilityLabel?: string;
    }) => createElement('div', null, accessibilityLabel),
    TextField: ({
      label,
      value,
      onChangeText,
    }: {
      label: string;
      value?: string;
      onChangeText?: (value: string) => void;
    }) =>
      createElement('input', {
        'aria-label': label,
        value: value ?? '',
        onChange: (event: { target: { value: string } }) =>
          onChangeText?.(event.target.value),
      }),
  };
});

import { AuthorCabinetScreen } from '../../../../src/features/sellers/author-cabinet-screen';
import { ProductDraftScreen } from '../../../../src/features/sellers/product-draft-screen';

function PublicProbe() {
  const query = useQuery({
    queryKey: portfolioKeys.works(),
    queryFn: async () => {
      harness.publicReads.count += 1;
      return { marker: true };
    },
  });
  return createElement('div', {
    'data-public': query.data?.marker ? 'yes' : 'no',
  });
}

const coverImage = {
  id: '55555555-5555-4555-8555-555555555555',
  kind: 'WORK_PHOTO',
  state: 'READY',
  position: 0,
  previewUrl: '/api/images/55555555-5555-4555-8555-555555555555',
  fullUrl: null,
  width: 640,
  height: 480,
};
function product(overrides: Record<string, unknown> = {}) {
  return {
    id: productId,
    publicId: 'draftwork01',
    sellerProfileId: '44444444-4444-4444-8444-444444444444',
    categoryId,
    title: 'Saved title',
    story: null,
    technique: 'Oil',
    materials: null,
    dimensions: null,
    year: null,
    condition: null,
    uniqueness: null,
    provenance: null,
    deliveryInfo: null,
    publishedAt: null,
    status: 'DRAFT',
    contentVersion: 2,
    publicationReady: false,
    images: [coverImage],
    storyImages: [],
    storyBlocks: [],
    lastModerationReason: null,
    createdAt: '2026-09-27T00:00:00.000Z',
    updatedAt: '2026-09-28T00:00:00.000Z',
    ...overrides,
  };
}
function cabinetWork(overrides: Record<string, unknown> = {}) {
  return {
    id: productId,
    publicId: 'draftwork01',
    title: 'Saved title',
    status: 'DRAFT',
    contentVersion: 2,
    publicationReady: false,
    updatedAt: '2026-09-28T00:00:00.000Z',
    moderationMessage: null,
    coverImage,
    ...overrides,
  };
}
function cabinetPage(overrides: Record<string, unknown> = {}) {
  return {
    works: [cabinetWork(overrides)],
    pagination: { page: 1, limit: 20, hasMore: false },
  };
}

function mount() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  queryClient.setQueryData(['user', 'me'], { id: 'user-a' });
  const container = document.createElement('div');
  document.body.append(container);
  const root: Root = createRoot(container);
  act(() => {
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(PublicProbe),
        createElement(AuthorCabinetScreen),
        createElement(ProductDraftScreen, { productId, stepParam: '1' }),
      ),
    );
  });
  return {
    container,
    queryClient,
    unmount() {
      act(() => root.unmount());
      container.remove();
    },
  };
}

async function until(
  container: HTMLElement,
  predicate: () => boolean,
  label: string,
) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (predicate()) return;
    await flush();
  }
  throw new Error(
    `Timed out waiting for ${label}. Body: ${container.textContent}`,
  );
}

beforeEach(() => {
  harness.publicReads.count = 0;
  harness.auth.isAuthenticated = true;
  harness.listCategories.mockReset();
  harness.getProduct.mockReset();
  harness.updateProduct.mockReset();
  harness.withdrawProduct.mockReset();
  harness.getMyProfile.mockReset();
  harness.listCabinetWorks.mockReset();
  harness.getImage.mockReset();
  harness.getImage.mockResolvedValue(
    new Blob(['photo'], { type: 'image/png' }),
  );
  Object.assign(URL, {
    createObjectURL: vi.fn(() => 'blob:private-work'),
    revokeObjectURL: vi.fn(),
  });
  harness.listCategories.mockResolvedValue({
    categories: [
      { id: categoryId, slug: 'painting', name: 'Painting', active: true },
    ],
  });
  harness.getProduct.mockResolvedValue({ product: product() });
  harness.getMyProfile.mockResolvedValue({
    sellerProfile: {
      id: '44444444-4444-4444-8444-444444444444',
      userId: '11111111-1111-4111-8111-111111111112',
      slug: 'author',
      fullName: 'Author Name',
      status: 'APPROVED',
      contentVersion: 4,
      publicationReady: true,
      country: 'BY',
      city: null,
      discipline: 'Ceramics',
      biography: 'Maker',
      telegramUrl: null,
      instagramUrl: null,
      websiteUrl: null,
      publicEmail: null,
      showContactsToBuyer: true,
      avatar: null,
      profilePhotoUrl: null,
      lastModerationReason: null,
      createdAt: '2026-09-27T00:00:00.000Z',
      updatedAt: '2026-09-27T00:00:00.000Z',
    },
  });
  harness.listCabinetWorks.mockResolvedValue(cabinetPage());
});

afterEach(() => {
  document.body.replaceChildren();
});

describe('owner work cache', () => {
  async function beginSave(view: ReturnType<typeof mount>) {
    await until(
      view.container,
      () =>
        view.container.querySelector('[aria-label="Название"]') !== null &&
        view.container.textContent?.includes('Черновик') === true,
      'cabinet and editor',
    );
    setInput(view.container, 'Название', 'New title');
    await until(
      view.container,
      () =>
        [...view.container.querySelectorAll('button')].some(
          (button) =>
            button.textContent === 'Сохранить и продолжить' && !button.disabled,
        ),
      'save action',
    );
    const save = [...view.container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Сохранить и продолжить',
    );
    act(() => save?.click());
    await until(
      view.container,
      () => harness.updateProduct.mock.calls.length === 1,
      'actual versioned save request',
    );
    expect(harness.updateProduct).toHaveBeenCalledWith(
      productId,
      expect.objectContaining({ title: 'New title', expectedVersion: 2 }),
    );
  }
  it('updates the retained cabinet and owner detail after a private draft save without churning public caches', async () => {
    let resolveSave: (value: {
      product: ReturnType<typeof product>;
    }) => void = () => undefined;
    harness.updateProduct.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }),
    );
    const view = mount();
    await beginSave(view);
    const publicReads = harness.publicReads.count;
    harness.listCabinetWorks.mockResolvedValue(
      cabinetPage({ title: 'Normalized title', contentVersion: 3 }),
    );
    await act(async () => {
      resolveSave({
        product: product({ title: 'Normalized title', contentVersion: 3 }),
      });
      await Promise.resolve();
    });
    await until(
      view.container,
      () => view.container.textContent?.includes('Normalized title') === true,
      'updated retained cabinet',
    );
    expect(view.container.textContent).toContain('Черновик');
    expect(view.container.textContent).not.toContain(
      'Обложка работы не добавлена',
    );
    expect(
      view.queryClient.getQueryData(ownerWorkKeys.detail(productId)),
    ).toMatchObject({
      product: { title: 'Normalized title', contentVersion: 3 },
    });
    expect(harness.listCabinetWorks.mock.calls.length).toBe(2);
    expect(harness.publicReads.count).toBe(publicReads);
    expect(view.queryClient.getQueryData(['portfolio-works'])).toEqual({
      marker: true,
    });
    view.unmount();
  });
  it('refreshes public queries on an actual withdrawal, but preserves the current draft and cover', async () => {
    harness.getProduct.mockResolvedValue({
      product: product({
        status: 'APPROVED',
        publicationReady: true,
        publishedAt: '2026-09-28T00:00:00.000Z',
      }),
    });
    harness.listCabinetWorks.mockResolvedValue(
      cabinetPage({ status: 'APPROVED', publicationReady: true }),
    );
    const view = mount();
    await until(
      view.container,
      () =>
        [...view.container.querySelectorAll('button')].some(
          (button) => button.textContent === 'Снять и редактировать',
        ),
      'withdraw action',
    );
    const publicReads = harness.publicReads.count;
    harness.withdrawProduct.mockResolvedValue({
      product: product({ contentVersion: 3 }),
    });
    harness.listCabinetWorks.mockResolvedValue(
      cabinetPage({ contentVersion: 3 }),
    );
    act(() =>
      [...view.container.querySelectorAll('button')]
        .find((button) => button.textContent === 'Снять и редактировать')
        ?.click(),
    );
    await until(
      view.container,
      () => view.container.querySelector('[role="dialog"]') !== null,
      'withdraw confirmation',
    );
    act(() =>
      [
        ...view.container.querySelectorAll<HTMLButtonElement>(
          '[role="dialog"] button',
        ),
      ]
        .find((button) => button.textContent === 'Снять и редактировать')
        ?.click(),
    );
    await until(
      view.container,
      () => harness.publicReads.count > publicReads,
      'public refresh after withdrawal',
    );
    expect(harness.withdrawProduct).toHaveBeenCalledWith(productId, 2);
    expect(
      view.queryClient.getQueryData(ownerWorkKeys.detail(productId)),
    ).toMatchObject({
      product: { status: 'DRAFT', contentVersion: 3, images: [coverImage] },
    });
    view.unmount();
  });
  it('does not rehydrate or refetch the cabinet from a late save after clearing the session', async () => {
    let resolveSave: (value: {
      product: ReturnType<typeof product>;
    }) => void = () => undefined;
    harness.updateProduct.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }),
    );
    const view = mount();
    await beginSave(view);
    harness.auth.isAuthenticated = false;
    await act(async () => {
      await clearAuthenticatedSession(view.queryClient);
    });
    const reads = harness.listCabinetWorks.mock.calls.length;
    await act(async () => {
      resolveSave({
        product: product({ title: 'Late private content', contentVersion: 3 }),
      });
      await Promise.resolve();
    });
    await flush();
    expect(harness.listCabinetWorks.mock.calls.length).toBe(reads);
    expect(
      view.queryClient.getQueryData(ownerWorkKeys.detail(productId)),
    ).toBeUndefined();
    expect(
      view.queryClient.getQueryData(ownerWorkKeys.cabinet),
    ).toBeUndefined();
    expect(view.container.textContent).not.toContain('Late private content');
    view.unmount();
  });
});
