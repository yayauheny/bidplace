/**
 * @vitest-environment jsdom
 */
import { act, createElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SellerProfile } from '@bidplace/contracts';
import { ApiClientError } from '@bidplace/api-client';

import '../../../support/author-application-mocks';

import { flush, inputValue, setInput, waitFor } from '../../../support/dom';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const harness = vi.hoisted(() => ({
  params: {} as { intro?: string; step?: string },
  focused: true,
  privateImageFailed: false,
  authSlug: null as string | null,
  logout: vi.fn<() => Promise<void>>(),
  replace: vi.fn(),
  push: vi.fn(),
  setParams: vi.fn(),
  getMyProfile: vi.fn(),
  updateProfile: vi.fn(),
  createProfile: vi.fn(),
  withdrawProfile: vi.fn(),
  uploadAvatar: vi.fn(),
  submitAuthorApplication: vi.fn(),
  launchImageLibraryAsync: vi.fn(),
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
  View: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  Image: () => null,
  Pressable: ({
    children,
    onPress,
    disabled,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    disabled?: boolean;
  }) =>
    createElement(
      'div',
      {
        onClick: () => {
          if (!disabled) onPress?.();
        },
      },
      children,
    ),
}));

vi.mock('expo-router', () => ({
  useIsFocused: () => harness.focused,
  useRouter: () => ({
    replace: harness.replace,
    push: harness.push,
    setParams: harness.setParams,
  }),
  usePathname: () => '/cabinet',
  useLocalSearchParams: () => harness.params,
  Link: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
}));

vi.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: harness.launchImageLibraryAsync,
}));

vi.mock('../../../../src/providers/auth-provider', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isAdmin: false,
    logout: harness.logout,
    user: {
      email: 'author@example.com',
      emailVerifiedAt: '2026-09-27T00:00:00.000Z',
      role: 'user',
      slug: harness.authSlug,
    },
  }),
}));

vi.mock('../../../../src/providers/api-provider', () => ({
  useApiClient: () => ({
    sellers: {
      getMyProfile: harness.getMyProfile,
      updateProfile: harness.updateProfile,
      createProfile: harness.createProfile,
      withdrawProfile: harness.withdrawProfile,
    },
    images: { uploadAvatar: harness.uploadAvatar },
    portfolio: {
      submitAuthorApplication: harness.submitAuthorApplication,
    },
    categories: {
      list: vi.fn().mockResolvedValue({
        categories: [
          {
            id: '33333333-3333-4333-8333-333333333333',
            name: 'Керамика',
            slug: 'ceramics',
            description: null,
            active: true,
          },
        ],
      }),
    },
    countries: {
      list: vi.fn().mockResolvedValue({
        countries: [{ code: 'BY', name: 'Беларусь' }],
      }),
    },
  }),
}));

vi.mock('../../../../src/components/layout', () => ({
  AppShell: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  FormPageShell: ({
    children,
    bottomAction,
  }: {
    children?: ReactNode;
    bottomAction?: ReactNode;
  }) => createElement('div', null, children, bottomAction),
  FormPageColumns: ({
    children,
    sidebar,
  }: {
    children?: ReactNode;
    sidebar?: ReactNode;
  }) => createElement('div', null, sidebar, children),
}));

vi.mock('../../../../src/components/shared/InfrastructurePageStatus', () => ({
  InfrastructurePageStatus: ({ status }: { status: string }) =>
    createElement('div', null, status),
}));

vi.mock('../../../../src/lib/media/use-private-image', () => ({
  usePrivateImage: (id: string | undefined) => ({
    uri: id && !harness.privateImageFailed ? 'blob:synthetic-avatar' : null,
    failed: harness.privateImageFailed,
    retry: vi.fn(),
    fail: vi.fn(),
  }),
}));
vi.mock('../../../../src/features/sellers/photo-editor', () => ({
  PhotoEditor: ({
    onConfirm,
  }: {
    onConfirm: (edit: {
      rotate: number;
      flipHorizontal: boolean;
      flipVertical: boolean;
      crop: null;
    }) => void;
  }) =>
    createElement(
      'button',
      {
        onClick: () =>
          onConfirm({
            rotate: 0,
            flipHorizontal: false,
            flipVertical: false,
            crop: null,
          }),
      },
      'Установить фото',
    ),
}));
vi.mock('../../../../src/lib/media/photo-edit', async (load) => ({
  ...(await load<typeof import('../../../../src/lib/media/photo-edit')>()),
  localPhotoBlob: async () => ({
    uri: 'blob:prepared-avatar',
    dispose: () => undefined,
  }),
}));
vi.mock('../../../../src/features/sellers/AuthorIntroDialog', () => ({
  AuthorIntroDialog: () => null,
}));

vi.mock(
  '../../../../src/features/sellers/author-application-basics-step',
  () => ({
    AuthorApplicationBasicsStep: ({
      closeDisabled,
      onClose,
      photo,
      fields,
      formAlert,
      action,
      footer,
    }: {
      closeDisabled: boolean;
      onClose: () => void;
      photo: {
        uri: string | null;
        failed: boolean;
        disabled: boolean;
        onChoose: () => void;
      };
      fields: ReactNode;
      formAlert: ReactNode;
      action: ReactNode;
      footer: ReactNode;
    }) =>
      createElement(
        'div',
        null,
        createElement('button', {
          type: 'button',
          'aria-label': 'Закрыть',
          disabled: closeDisabled,
          onClick: () => {
            if (!closeDisabled) onClose();
          },
        }),
        createElement(
          'button',
          {
            type: 'button',
            disabled: photo.disabled,
            onClick: () => {
              if (!photo.disabled) photo.onChoose();
            },
          },
          photo.uri && !photo.failed ? 'Изменить фото' : 'Загрузить фото',
        ),
        fields,
        formAlert,
        action,
        footer,
      ),
  }),
);

vi.mock('../../../../src/features/sellers/country-picker-sheet', () => ({
  CountryPickerSheet: ({
    open,
    onSelect,
  }: {
    open: boolean;
    onSelect: (code: string) => void;
  }) =>
    open
      ? createElement(
          'button',
          { type: 'button', onClick: () => onSelect('BY') },
          'Беларусь',
        )
      : null,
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
      title: string;
      children?: ReactNode;
    }) =>
      open
        ? createElement(
            'div',
            { role: 'dialog', 'aria-label': title },
            children,
          )
        : null,
    AppText: ({ children }: { children?: ReactNode }) =>
      createElement('span', null, children),
    FormSection: ({
      children,
      title,
    }: {
      children?: ReactNode;
      title?: string;
    }) => createElement('section', null, title, children),
    ImagePlaceholder: ({ label }: { label: string }) =>
      createElement('div', { role: 'img', 'aria-label': label }),
    PageHeader: ({ title }: { title: string }) =>
      createElement('h1', null, title),
    PrimaryButton: PressButton,
    SecondaryButton: PressButton,
    TextButton: PressButton,
    ResilientRemoteImage: () => null,
    TextField: ({
      label,
      value,
      editable = true,
      onChangeText,
      onBlur,
      error,
    }: {
      label: string;
      value?: string;
      editable?: boolean;
      onChangeText?: (value: string) => void;
      onBlur?: () => void;
      error?: string;
    }) =>
      createElement(
        'span',
        null,
        createElement('input', {
          'aria-label': label,
          value: value ?? '',
          disabled: editable === false,
          onChange: (event: { target: { value: string } }) =>
            onChangeText?.(event.target.value),
          onBlur: () => onBlur?.(),
        }),
        error
          ? createElement('span', { 'data-error-for': label }, error)
          : null,
      ),
  };
});

import {
  replaceAuthenticatedSession,
  authKeys,
  sellerKeys,
} from '../../../../src/lib/query-cache';
import { SellerProfileScreen } from '../../../../src/features/sellers/seller-profile-screen';

vi.mock(
  '../../../../src/features/sellers/author-application-step-shell',
  () => ({
    AuthorApplicationStepShell: ({
      children,
      title,
      onClose,
      closeDisabled,
      footer,
    }: {
      children?: ReactNode;
      title: string;
      onClose: () => void;
      closeDisabled: boolean;
      footer?: ReactNode;
    }) =>
      createElement(
        'section',
        null,
        title,
        createElement('button', {
          'aria-label': 'Закрыть',
          disabled: closeDisabled,
          onClick: onClose,
        }),
        children,
        footer,
      ),
  }),
);
const id = '11111111-1111-4111-8111-111111111111',
  date = '2026-09-27T00:00:00.000Z';
function profile(overrides: Partial<SellerProfile> = {}): SellerProfile {
  return {
    id,
    userId: '22222222-2222-4222-8222-222222222222',
    slug: 'author',
    fullName: 'Author Name',
    discipline: 'Painting',
    country: 'BY',
    city: 'Minsk',
    telegramUrl: null,
    instagramUrl: null,
    websiteUrl: null,
    publicEmail: null,
    showContactsToBuyer: false,
    biography: 'Biography',
    status: 'DRAFT',
    contentVersion: 0,
    avatar: {
      id: '33333333-3333-4333-8333-333333333333',
      kind: 'AVATAR',
      state: 'READY',
      position: null,
      previewUrl: '/api/images/33333333-3333-4333-8333-333333333333',
      fullUrl: null,
      width: 120,
      height: 120,
    },
    profilePhotoUrl: '/api/images/33333333-3333-4333-8333-333333333333',
    lastModerationReason: null,
    publicationReady: false,
    createdAt: date,
    updatedAt: date,
    ...overrides,
  };
}
function response(overrides: Partial<SellerProfile> = {}) {
  return { sellerProfile: profile(overrides) };
}
const cleanups: Array<() => void> = [];
function mount(sessionId = 'user-a', slug = 'author') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  queryClient.setQueryData(authKeys.session, { id: sessionId, slug });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const render = () =>
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(SellerProfileScreen),
        ),
      ),
    );
  render();
  cleanups.push(() => {
    act(() => root.unmount());
    container.remove();
    queryClient.clear();
  });
  return { container, queryClient, render };
}
function findButton(container: ParentNode, label: string) {
  return [...container.querySelectorAll('button')].find(
    (button) =>
      button.textContent === label ||
      button.getAttribute('aria-label') === label,
  );
}
function click(container: ParentNode, label: string) {
  const target = findButton(container, label);
  if (!target)
    throw new Error(`Missing button ${label}: ${container.textContent}`);
  act(() => target.click());
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}
function field(container: ParentNode, label: string) {
  return container.querySelector<HTMLInputElement>(`[aria-label="${label}"]`);
}
const dialog = (container: ParentNode, title: string) =>
  container.querySelector<HTMLElement>(
    `[role="dialog"][aria-label="${title}"]`,
  )!;
beforeEach(() => {
  vi.resetAllMocks();
  harness.params = { step: '3' };
  harness.focused = true;
  harness.privateImageFailed = false;
  harness.authSlug = 'stale-context-slug';
  harness.logout.mockResolvedValue(undefined);
  harness.getMyProfile.mockResolvedValue(response());
  harness.updateProfile.mockResolvedValue(response({ contentVersion: 1 }));
  harness.submitAuthorApplication.mockResolvedValue(
    response({ status: 'PENDING_REVIEW', contentVersion: 2 }),
  );
  harness.launchImageLibraryAsync.mockResolvedValue({
    canceled: true,
    assets: [],
  });
});
afterEach(() => {
  cleanups.splice(0).forEach((fn) => fn());
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe('Author current draft and moderation', () => {
  it('waits for the cold profile and does not render editing when review is pending', async () => {
    const pending = deferred<ReturnType<typeof response>>();
    harness.getMyProfile.mockReturnValue(pending.promise);
    const view = mount();
    expect(view.container.textContent).toContain('loading');
    expect(findButton(view.container, 'Сохранить и завершить')).toBeUndefined();
    await act(async () =>
      pending.resolve(response({ status: 'PENDING_REVIEW' })),
    );
    await waitFor(() =>
      expect(view.container.textContent).toContain('На модерации'),
    );
    for (const label of [
      'Имя или название',
      'Никнейм',
      'Город',
      'Telegram',
      'Коротко о себе',
    ]) {
      expect(field(view.container, label)?.disabled).toBe(true);
    }
    expect(findButton(view.container, 'Страна')?.disabled).toBe(true);
    expect(findButton(view.container, 'Изменить фото')?.disabled).toBe(true);
    for (const label of [
      'Сохранить',
      'Сохранить черновик',
      'Сохранить и завершить',
      'Отправить на проверку',
      'Создать предмет',
    ]) {
      expect(findButton(view.container, label)).toBeUndefined();
    }
    expect(
      findButton(
        view.container,
        'Снять с публикации или проверки и редактировать',
      ),
    ).toBeTruthy();
  });
  it('keeps the photo unavailable and non-interactive when a reviewed private avatar fails', async () => {
    harness.privateImageFailed = true;
    harness.getMyProfile.mockResolvedValue(response({ status: 'APPROVED' }));
    const view = mount();
    await waitFor(() =>
      expect(view.container.textContent).toContain('Одобрен'),
    );
    expect(
      view.container.querySelector(
        '[role="img"][aria-label="Фото профиля недоступно или не выбрано"]',
      ),
    ).toBeTruthy();
    expect(findButton(view.container, 'Добавить фото')?.disabled).toBe(true);
    click(view.container, 'Добавить фото');
    expect(harness.launchImageLibraryAsync).not.toHaveBeenCalled();
  });
  it('passes through a missing draft but not a network error', async () => {
    harness.getMyProfile.mockRejectedValue(new Error('offline'));
    const view = mount();
    await waitFor(() => expect(view.container.textContent).toContain('error'));
    expect(harness.createProfile).not.toHaveBeenCalled();
    expect(findButton(view.container, 'Сохранить и завершить')).toBeUndefined();
  });
  it('saves before submit once, retains failed input, then sends the saved version', async () => {
    const view = mount();
    await waitFor(() =>
      expect(inputValue(view.container, 'Коротко о себе')).toBe('Biography'),
    );
    setInput(view.container, 'Коротко о себе', 'Changed biography');
    harness.updateProfile.mockRejectedValueOnce(new Error('offline'));
    click(view.container, 'Сохранить и завершить');
    await waitFor(() =>
      expect(
        findButton(view.container, 'Сохранить и завершить')?.disabled,
      ).toBe(false),
    );
    expect(harness.submitAuthorApplication).not.toHaveBeenCalled();
    expect(inputValue(view.container, 'Коротко о себе')).toBe(
      'Changed biography',
    );
    const pending = deferred<ReturnType<typeof response>>();
    harness.updateProfile.mockReturnValueOnce(pending.promise);
    const button = findButton(view.container, 'Сохранить и завершить')!;
    act(() => {
      button.click();
      button.click();
    });
    await waitFor(() => expect(harness.updateProfile).toHaveBeenCalledTimes(2));
    expect(harness.updateProfile).toHaveBeenLastCalledWith(
      expect.objectContaining({
        biography: 'Changed biography',
        expectedVersion: 0,
      }),
    );
    await act(async () =>
      pending.resolve(
        response({ biography: 'Changed biography', contentVersion: 1 }),
      ),
    );
    await waitFor(() =>
      expect(harness.submitAuthorApplication).toHaveBeenCalledWith(1),
    );
    expect(harness.submitAuthorApplication).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(view.container.textContent).toContain('На модерации'),
    );
  });
  it('allows an incomplete draft save but does not submit without bio and discipline', async () => {
    harness.getMyProfile.mockResolvedValue(
      response({ biography: null, discipline: null }),
    );
    const view = mount();
    await waitFor(() =>
      expect(findButton(view.container, 'Сохранить и завершить')).toBeTruthy(),
    );
    setInput(view.container, 'Коротко о себе', '');
    click(view.container, 'Сохранить и завершить');
    await waitFor(() =>
      expect(view.container.textContent).toContain('Добавьте фото'),
    );
    expect(harness.submitAuthorApplication).not.toHaveBeenCalled();
    expect(findButton(view.container, 'Сохранить черновик')).toBeTruthy();
  });
  it('requires explicit withdrawal of approved content before editing', async () => {
    harness.getMyProfile.mockResolvedValue(
      response({ status: 'APPROVED', contentVersion: 5 }),
    );
    harness.withdrawProfile.mockResolvedValue(
      response({ status: 'DRAFT', contentVersion: 6 }),
    );
    const view = mount();
    await waitFor(() =>
      expect(
        findButton(
          view.container,
          'Снять с публикации или проверки и редактировать',
        ),
      ).toBeTruthy(),
    );
    expect(field(view.container, 'Имя или название')?.disabled).toBe(true);
    expect(findButton(view.container, 'Создать предмет')?.disabled).toBe(false);
    click(view.container, 'Снять с публикации или проверки и редактировать');
    click(dialog(view.container, 'Снять профиль с публикации?'), 'Отмена');
    expect(harness.withdrawProfile).not.toHaveBeenCalled();
    expect(field(view.container, 'Имя или название')?.disabled).toBe(true);
    expect(findButton(view.container, 'Создать предмет')?.disabled).toBe(false);
    click(view.container, 'Снять с публикации или проверки и редактировать');
    expect(harness.withdrawProfile).not.toHaveBeenCalled();
    click(
      dialog(view.container, 'Снять профиль с публикации?'),
      'Снять и редактировать',
    );
    await waitFor(() =>
      expect(harness.withdrawProfile).toHaveBeenCalledWith(5),
    );
    expect(harness.updateProfile).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(view.queryClient.getQueryData(sellerKeys.profile)).toMatchObject({
        sellerProfile: { status: 'DRAFT', contentVersion: 6 },
      }),
    );
    await waitFor(() =>
      expect(harness.setParams).toHaveBeenCalledWith({ step: '1' }),
    );
    harness.params = { step: '1' };
    view.render();
    await waitFor(() =>
      expect(field(view.container, 'Имя или название')?.disabled).toBe(false),
    );
    expect(field(view.container, 'Никнейм')?.disabled).toBe(true);
    expect(findButton(view.container, 'Создать предмет')).toBeUndefined();
  });
  it('prompts before leaving a dirty profile and does not logout when the save fails', async () => {
    const view = mount();
    await waitFor(() =>
      expect(inputValue(view.container, 'Коротко о себе')).toBe('Biography'),
    );
    setInput(view.container, 'Коротко о себе', 'Private text');
    click(view.container, 'Выйти');
    expect(harness.logout).not.toHaveBeenCalled();
    harness.updateProfile.mockRejectedValueOnce(new Error('offline'));
    click(dialog(view.container, 'Прервать заполнение?'), 'Сохранить и выйти');
    await waitFor(() => expect(harness.updateProfile).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(
        findButton(
          dialog(view.container, 'Прервать заполнение?'),
          'Сохранить и выйти',
        )?.disabled,
      ).toBe(false),
    );
    expect(harness.logout).not.toHaveBeenCalled();
    expect(inputValue(view.container, 'Коротко о себе')).toBe('Private text');
    harness.updateProfile.mockResolvedValueOnce(
      response({ biography: 'Private text', contentVersion: 1 }),
    );
    click(dialog(view.container, 'Прервать заполнение?'), 'Сохранить и выйти');
    await waitFor(() => expect(harness.logout).toHaveBeenCalledTimes(1));
  });
  it('replaces private editor state on session change instead of accepting a late save', async () => {
    const view = mount();
    await waitFor(() =>
      expect(inputValue(view.container, 'Коротко о себе')).toBe('Biography'),
    );
    setInput(view.container, 'Коротко о себе', 'Prior account text');
    const pending = deferred<ReturnType<typeof response>>();
    harness.updateProfile.mockReturnValueOnce(pending.promise);
    click(view.container, 'Сохранить и завершить');
    await waitFor(() => expect(harness.updateProfile).toHaveBeenCalledTimes(1));
    harness.getMyProfile.mockResolvedValue(
      response({
        slug: 'new-author',
        biography: 'New account',
        contentVersion: 3,
      }),
    );
    await act(
      async () =>
        await replaceAuthenticatedSession(view.queryClient, {
          id: 'user-b',
          slug: 'new-author',
        }),
    );
    await waitFor(() =>
      expect(inputValue(view.container, 'Коротко о себе')).toBe('New account'),
    );
    await act(async () =>
      pending.resolve(
        response({ biography: 'Prior account text', contentVersion: 1 }),
      ),
    );
    await flush();
    expect(inputValue(view.container, 'Коротко о себе')).toBe('New account');
    expect(harness.submitAuthorApplication).not.toHaveBeenCalled();
    expect(view.queryClient.getQueryData(sellerKeys.profile)).toMatchObject({
      sellerProfile: { biography: 'New account' },
    });
  });
  it('never applies a mismatched existing Author returned by replayed create', async () => {
    harness.params = { step: '1' };
    harness.getMyProfile.mockRejectedValue(
      new ApiClientError('missing', { kind: 'not_found', status: 404 }),
    );
    const view = mount();
    await waitFor(() =>
      expect(inputValue(view.container, 'Никнейм')).toBe('author'),
    );
    setInput(view.container, 'Имя или название', 'My draft');
    const country =
      field(view.container, 'Страна') ??
      view.container.querySelector('[aria-label="Страна"]');
    act(() => (country as HTMLElement).click());
    click(view.container, 'Беларусь');
    harness.createProfile.mockResolvedValue(
      response({ fullName: 'Other tab', contentVersion: 2 }),
    );
    click(view.container, 'Продолжить');
    await waitFor(() => expect(harness.createProfile).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(dialog(view.container, 'Обновить профиль?')).toBeTruthy(),
    );
    expect(inputValue(view.container, 'Имя или название')).toBe('My draft');
    expect(harness.updateProfile).not.toHaveBeenCalled();
  });
  it('rejects invalid contacts before a save and normalizes a corrected contact only in the payload', async () => {
    harness.params = { step: '2' };
    const view = mount();
    await waitFor(() => expect(field(view.container, 'Telegram')).toBeTruthy());
    setInput(view.container, 'Telegram', 'https://foreign.example/bad');
    click(view.container, 'Продолжить');
    await flush();
    expect(harness.updateProfile).not.toHaveBeenCalled();
    expect(inputValue(view.container, 'Telegram')).toBe(
      'https://foreign.example/bad',
    );
    setInput(view.container, 'Telegram', '@valid_author');
    harness.updateProfile.mockResolvedValueOnce(
      response({ telegramUrl: 'https://t.me/valid_author', contentVersion: 1 }),
    );
    click(view.container, 'Продолжить');
    await waitFor(() =>
      expect(harness.updateProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          telegramUrl: 'https://t.me/valid_author',
          expectedVersion: 0,
        }),
      ),
    );
    await waitFor(() =>
      expect(harness.setParams).toHaveBeenCalledWith({ step: '3' }),
    );
  });
  it('drops a photo chooser response from the previous authenticated session', async () => {
    harness.params = { step: 'photo' };
    const selection = deferred<{
      canceled: false;
      assets: Array<{ uri: string; width: number; height: number }>;
    }>();
    harness.launchImageLibraryAsync.mockReturnValueOnce(selection.promise);
    const view = mount();
    await waitFor(() =>
      expect(findButton(view.container, 'Изменить фото')).toBeTruthy(),
    );
    click(view.container, 'Изменить фото');
    harness.getMyProfile.mockResolvedValue(
      response({ slug: 'next-author', fullName: 'New profile' }),
    );
    await act(
      async () =>
        await replaceAuthenticatedSession(view.queryClient, {
          id: 'user-b',
          slug: 'next-author',
        }),
    );
    await act(async () =>
      selection.resolve({
        canceled: false,
        assets: [{ uri: 'file://synthetic.png', width: 120, height: 120 }],
      }),
    );
    await flush();
    expect(findButton(view.container, 'Установить фото')).toBeUndefined();
    expect(harness.uploadAvatar).not.toHaveBeenCalled();
  });
});

it('autosaves author text to the server without submitting or uploading and waits after a failed attempt', async () => {
  const view = mount();
  await waitFor(() =>
    expect(inputValue(view.container, 'Коротко о себе')).toBe('Biography'),
  );
  vi.useFakeTimers();
  try {
    harness.updateProfile.mockRejectedValueOnce(new Error('offline'));
    setInput(view.container, 'Коротко о себе', 'New text');
    await act(async () => vi.advanceTimersByTimeAsync(1100));
    expect(harness.updateProfile).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ biography: 'New text', expectedVersion: 0 }),
    );
    expect(inputValue(view.container, 'Коротко о себе')).toBe('New text');
    await act(async () => vi.advanceTimersByTimeAsync(2500));
    expect(harness.updateProfile).toHaveBeenCalledTimes(1);
    harness.updateProfile.mockResolvedValueOnce(
      response({ biography: 'Corrected text', contentVersion: 1 }),
    );
    setInput(view.container, 'Коротко о себе', 'Corrected text');
    await act(async () => vi.advanceTimersByTimeAsync(1100));
    expect(harness.updateProfile).toHaveBeenCalledTimes(2);
    expect(harness.updateProfile).toHaveBeenLastCalledWith(
      expect.objectContaining({
        biography: 'Corrected text',
        expectedVersion: 0,
      }),
    );
    expect(harness.submitAuthorApplication).not.toHaveBeenCalled();
    expect(inputValue(view.container, 'Коротко о себе')).toBe('Corrected text');
  } finally {
    vi.useRealTimers();
  }
});

it('does not advance an author CAS in the background while an uncertain avatar upload is awaiting retry', async () => {
  harness.params = { step: 'photo' };
  harness.getMyProfile.mockRejectedValue(
    new ApiClientError('missing', { kind: 'not_found', status: 404 }),
  );
  harness.launchImageLibraryAsync.mockResolvedValue({
    canceled: false,
    assets: [
      {
        uri: 'blob:picker',
        width: 100,
        height: 100,
        file: new File(['avatar'], 'avatar.png', { type: 'image/png' }),
      },
    ],
  });
  const view = mount();
  await waitFor(() =>
    expect(findButton(view.container, 'Загрузить фото')).toBeTruthy(),
  );
  click(view.container, 'Загрузить фото');
  await waitFor(() =>
    expect(findButton(view.container, 'Установить фото')).toBeTruthy(),
  );
  click(view.container, 'Установить фото');
  await waitFor(() =>
    expect(findButton(view.container, 'Продолжить')?.disabled).toBe(false),
  );
  click(view.container, 'Продолжить');
  expect(harness.setParams).toHaveBeenLastCalledWith({ step: '1' });
  harness.params = { step: '1' };
  view.render();
  setInput(view.container, 'Имя или название', 'My draft');
  act(() =>
    (
      field(view.container, 'Страна') ??
      (view.container.querySelector('[aria-label="Страна"]') as HTMLElement)
    ).click(),
  );
  click(view.container, 'Беларусь');
  harness.createProfile.mockResolvedValue(
    response({
      fullName: 'My draft',
      country: 'BY',
      city: null,
      discipline: null,
      biography: null,
      avatar: null,
      profilePhotoUrl: null,
    }),
  );
  harness.uploadAvatar.mockRejectedValueOnce(new Error('unknown outcome'));
  click(view.container, 'Продолжить');
  await waitFor(() => expect(harness.uploadAvatar).toHaveBeenCalledTimes(1));
  await waitFor(() =>
    expect(findButton(view.container, 'Продолжить')?.disabled).toBe(false),
  );
  vi.useFakeTimers();
  try {
    setInput(view.container, 'Имя или название', 'Edited while pending');
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(harness.updateProfile).not.toHaveBeenCalled();
    expect(harness.uploadAvatar).toHaveBeenCalledTimes(1);
    expect(inputValue(view.container, 'Имя или название')).toBe(
      'Edited while pending',
    );
  } finally {
    vi.useRealTimers();
  }
  const firstIntent = harness.uploadAvatar.mock.calls[0]?.[1];
  const avatar = profile().avatar!;
  const afterUpload = response({
    fullName: 'My draft',
    country: 'BY',
    city: null,
    discipline: null,
    biography: null,
    avatar,
    contentVersion: 1,
  });
  harness.uploadAvatar.mockResolvedValueOnce({
    asset: avatar,
    contentVersion: 1,
  });
  harness.getMyProfile.mockResolvedValueOnce(afterUpload);
  harness.updateProfile.mockResolvedValueOnce(
    response({
      ...afterUpload.sellerProfile,
      fullName: 'Edited while pending',
      contentVersion: 2,
    }),
  );
  click(view.container, 'Продолжить');
  await waitFor(() => expect(harness.updateProfile).toHaveBeenCalledTimes(1));
  expect(harness.uploadAvatar).toHaveBeenCalledTimes(2);
  expect(harness.uploadAvatar.mock.calls[1]?.[1]).toEqual(firstIntent);
  expect(harness.uploadAvatar.mock.invocationCallOrder[1]).toBeLessThan(
    harness.updateProfile.mock.invocationCallOrder[0]!,
  );
  expect(harness.updateProfile).toHaveBeenLastCalledWith(
    expect.objectContaining({
      fullName: 'Edited while pending',
      expectedVersion: 1,
    }),
  );
  expect(inputValue(view.container, 'Имя или название')).toBe(
    'Edited while pending',
  );
});
