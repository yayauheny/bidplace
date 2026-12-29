/**
 * @vitest-environment jsdom
 */
import { act, createElement, useEffect, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError, type ApiClient } from '@bidplace/api-client';
import {
  ApiErrorCode,
  type EmailVerificationState,
  type User,
} from '@bidplace/contracts';

import { flush, inputValue, setInput } from '../../../support/dom';
import {
  account,
  OWNER_ID,
  verificationState,
} from '../../../support/email-verification-fixtures';
import { AUTH_RATE_LIMIT_COPY } from '../../../../src/errors';
import { authKeys } from '../../../../src/lib/query-cache';
import { VerifyEmailForm } from '../../../../src/features/auth/verify-email-form';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const harness = vi.hoisted(() => ({
  user: null as User | null,
  focused: true,
  pathname: '/verify-email',
  proof: null as string | null,
  replace: vi.fn(),
  emailVerificationState:
    vi.fn<(...args: unknown[]) => Promise<EmailVerificationState>>(),
  requestEmailVerification:
    vi.fn<ApiClient['auth']['requestEmailVerification']>(),
  verifyEmailVerification:
    vi.fn<ApiClient['auth']['verifyEmailVerification']>(),
  changeUnverifiedEmail:
    vi.fn<(...args: unknown[]) => Promise<{ user: User }>>(),
  me: vi.fn<(...args: unknown[]) => Promise<{ user: User }>>(),
  redraw: () => undefined as void,
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
  View: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  Text: ({ children }: { children?: ReactNode }) =>
    createElement('span', null, children),
  TextInput: ({
    accessibilityLabel,
    value,
    onChangeText,
  }: {
    accessibilityLabel?: string;
    value?: string;
    onChangeText?: (value: string) => void;
  }) =>
    createElement('input', {
      'aria-label': accessibilityLabel,
      value: value ?? '',
      onChange: (event: { target: { value: string } }) =>
        onChangeText?.(event.target.value),
    }),
}));

vi.mock('expo-router', () => ({
  useRouter: () => ({ replace: harness.replace }),
  useIsFocused: () => harness.focused,
  usePathname: () => harness.pathname,
}));

vi.mock('../../../../src/providers/auth-provider', () => ({
  useAuth: () => ({ user: harness.user }),
}));

vi.mock('../../../../src/providers/api-provider', () => ({
  useApiClient: () => ({
    auth: {
      emailVerificationState: harness.emailVerificationState,
      requestEmailVerification: harness.requestEmailVerification,
      verifyEmailVerification: harness.verifyEmailVerification,
      changeUnverifiedEmail: harness.changeUnverifiedEmail,
      me: harness.me,
    },
  }),
}));

vi.mock('../../../../src/components/ui', () => {
  const Button = ({
    label,
    onPress,
    disabled,
  }: {
    label: string;
    onPress?: () => void;
    disabled?: boolean;
  }) =>
    createElement(
      'button',
      { type: 'button', disabled, onClick: onPress },
      label,
    );
  return {
    PrimaryButton: Button,
    SecondaryButton: Button,
    TextButton: Button,
    AppText: ({ children }: { children?: ReactNode }) =>
      createElement('span', null, children),
    TextField: ({
      label,
      value,
      onChangeText,
      error,
    }: {
      label: string;
      value?: string;
      onChangeText?: (value: string) => void;
      error?: string;
    }) =>
      createElement(
        'label',
        null,
        label,
        createElement('input', {
          'aria-label': label,
          value: value ?? '',
          onChange: (event: { target: { value: string } }) =>
            onChangeText?.(event.target.value),
        }),
        error ? createElement('span', null, error) : null,
      ),
  };
});

vi.mock('../../../../src/features/auth/turnstile-widget', () => ({
  useInvisibleTurnstile: () => ({ getToken: async () => harness.proof }),
}));
function Host() {
  const [, setTick] = useState(0);
  useEffect(() => {
    harness.redraw = () => setTick((value) => value + 1);
  }, []);
  return createElement(VerifyEmailForm, { redirectTo: '/profile' });
}

function mount() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(authKeys.session, harness.user);
  const container = document.createElement('div');
  document.body.append(container);
  const root: Root = createRoot(container);
  act(() => {
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(Host),
      ),
    );
  });
  return {
    container,
    client: queryClient,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function findButton(container: ParentNode, label: string) {
  return [...container.querySelectorAll('button')].find(
    (item) => item.textContent === label,
  );
}

function button(container: ParentNode, label: string) {
  const match = findButton(container, label);
  if (!match) throw new Error(`Missing button: ${label}`);
  return match;
}

function click(container: ParentNode, label: string) {
  act(() => button(container, label).click());
}

afterEach(() => {
  document.body.replaceChildren();
  harness.user = null;
  harness.focused = true;
  harness.pathname = '/verify-email';
  harness.proof = null;
  harness.replace.mockReset();
  vi.useRealTimers();
  harness.emailVerificationState.mockReset();
  harness.requestEmailVerification.mockReset();
  harness.verifyEmailVerification.mockReset();
  harness.changeUnverifiedEmail.mockReset();
  harness.me.mockReset();
});

describe('verify email form', () => {
  it('requires a fresh proof and distinguishes server acceptance from confirmed delivery', async () => {
    harness.user = account();
    harness.emailVerificationState.mockResolvedValue(verificationState());
    const view = mount();
    await flush();
    expect(view.container.textContent).toContain('Код ещё не отправлен.');
    expect(view.container.querySelector('[data-turnstile]')).toBeNull();
    expect(button(view.container, 'Отправить код').disabled).toBe(false);
    expect(harness.requestEmailVerification).not.toHaveBeenCalled();

    click(view.container, 'Отправить код');
    await flush();
    expect(view.container.textContent).toContain('Попробуйте ещё раз');
    expect(harness.requestEmailVerification).not.toHaveBeenCalled();

    harness.proof = 'widget-token';
    harness.emailVerificationState.mockResolvedValue(
      verificationState({ sendStatus: 'accepted' }),
    );
    harness.requestEmailVerification.mockResolvedValue({
      ok: true,
      delivery: 'accepted',
    });
    click(view.container, 'Отправить код');
    await flush();
    expect(harness.requestEmailVerification).toHaveBeenCalledOnce();
    expect(
      harness.requestEmailVerification.mock.calls[0]?.[0].turnstileToken,
    ).toBe('widget-token');
    expect(view.container.textContent).toContain(
      'Почтовый сервер принял письмо с кодом',
    );
    expect(view.container.textContent).toContain(
      'Доставка в почтовый ящик не подтверждена',
    );
    expect(view.container.textContent).not.toMatch(
      /попытаемся|Код отправлен|Письмо отправлено/,
    );
    view.unmount();
  });

  it('offers a replay during cooldown and a new code only after the deadline', async () => {
    vi.useFakeTimers();
    harness.user = account();
    harness.proof = 'widget-token';
    let state = verificationState();
    harness.emailVerificationState.mockImplementation(async () => state);

    // From the user's perspective, replaying the lost reply must never send a second letter.
    let uncertainRequest: string | undefined;
    harness.requestEmailVerification.mockImplementation(
      async ({ idempotencyKey }) => {
        if (!uncertainRequest) {
          uncertainRequest = idempotencyKey;
          throw new ApiClientError('offline', { kind: 'network', status: 0 });
        }
        const delivery =
          idempotencyKey === uncertainRequest ? 'unknown' : 'accepted';
        state = verificationState({
          sendStatus: delivery,
          resendAvailableAt: '2026-10-10T08:01:15.000Z',
        });
        return { ok: true, delivery };
      },
    );
    const view = mount();
    const press = async (label: string) => {
      await act(async () => button(view.container, label).click());
    };
    await act(async () => {});
    await press('Отправить код');
    expect(view.container.textContent).toContain('Исход отправки');
    expect(view.container.textContent).toContain('не отправит ещё одно письмо');
    expect(button(view.container, 'Отправить новый код').disabled).toBe(false);

    await press('Повторить тот же запрос');
    expect(button(view.container, 'Новый код через 75 сек').disabled).toBe(
      true,
    );
    expect(button(view.container, 'Повторить тот же запрос').disabled).toBe(
      false,
    );
    await press('Повторить тот же запрос');
    expect(harness.requestEmailVerification).toHaveBeenCalledTimes(3);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(75_000);
    });
    await press('Отправить новый код');
    expect(view.container.textContent).toContain(
      'Почтовый сервер принял письмо с кодом',
    );
    expect(
      findButton(view.container, 'Повторить тот же запрос'),
    ).toBeUndefined();
    view.unmount();
  });

  it('shows a cheap rate limit without a same-request retry or an address conflict', async () => {
    harness.user = account();
    harness.proof = 'widget-token';
    harness.emailVerificationState.mockResolvedValue(verificationState());
    const view = mount();
    await flush();
    harness.requestEmailVerification.mockRejectedValueOnce(
      new ApiClientError('too many requests', {
        kind: 'rate_limited',
        status: 429,
        code: ApiErrorCode.RATE_LIMITED,
      }),
    );
    click(view.container, 'Отправить код');
    await flush();
    expect(view.container.textContent).toContain(AUTH_RATE_LIMIT_COPY);
    expect(view.container.textContent).not.toContain('уже занят');
    expect(view.container.textContent).not.toContain('приостановлена');
    expect(view.container.textContent).not.toContain(
      'Новый код можно запросить',
    );
    expect(
      findButton(view.container, 'Повторить тот же запрос'),
    ).toBeUndefined();
    view.unmount();
  });

  it('shows state-read retry after saving an address and clears the read error when retry succeeds', async () => {
    harness.user = account();
    harness.emailVerificationState.mockResolvedValueOnce(verificationState());
    const view = mount();
    await flush();
    let rejectRead: (failure: unknown) => void = () => {};
    harness.emailVerificationState.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectRead = reject;
        }),
    );
    harness.changeUnverifiedEmail.mockResolvedValueOnce({
      user: account({ email: 'next@example.com' }),
    });
    click(view.container, 'Изменить адрес');
    setInput(view.container, 'Электронная почта', 'next@example.com');
    click(view.container, 'Сохранить адрес');
    await flush();
    expect(view.client.getQueryData<User>(authKeys.session)?.email).toBe(
      'next@example.com',
    );
    harness.user = account({ email: 'next@example.com' });
    act(() => harness.redraw());
    await flush();
    expect(view.container.textContent).toContain(
      'Проверяем статус подтверждения…',
    );
    await act(async () => {
      rejectRead(
        new ApiClientError('synthetic-network', {
          kind: 'network',
          status: 0,
          code: null,
        }),
      );
    });
    await flush();
    expect(view.container.textContent).toContain(
      'Не удалось прочитать статус подтверждения.',
    );
    expect(harness.requestEmailVerification).not.toHaveBeenCalled();
    expect(harness.verifyEmailVerification).not.toHaveBeenCalled();
    harness.emailVerificationState.mockResolvedValue(
      verificationState({ email: 'next@example.com' }),
    );
    click(view.container, 'Повторить чтение');
    await flush();
    expect(view.container.textContent).toContain('Код ещё не отправлен.');
    expect(view.container.textContent).not.toContain('Не удалось прочитать');
    expect(findButton(view.container, 'Повторить чтение')).toBeUndefined();
    expect(harness.emailVerificationState).toHaveBeenCalledTimes(3);
    expect(harness.changeUnverifiedEmail).toHaveBeenCalledTimes(1);
    expect(harness.requestEmailVerification).not.toHaveBeenCalled();
    expect(view.client.getQueryData<User>(authKeys.session)?.email).toBe(
      'next@example.com',
    );
    view.unmount();
  });

  it('keeps a rejected code until it is edited', async () => {
    harness.user = account();
    harness.emailVerificationState.mockResolvedValue(
      verificationState({
        sendStatus: 'accepted',
        codeExpiresAt: '2026-10-10T08:10:00.000Z',
      }),
    );
    const view = mount();
    await flush();
    setInput(view.container, 'Код из письма', '123456');
    harness.verifyEmailVerification.mockRejectedValueOnce(
      new ApiClientError('invalid', {
        kind: 'forbidden',
        status: 403,
        code: ApiErrorCode.OTP_INVALID,
      }),
    );
    click(view.container, 'Завершить');
    await flush();
    expect(view.container.textContent).toContain(
      'Измените его, затем повторите проверку.',
    );
    expect(inputValue(view.container, 'Код из письма')).toBe('123456');
    click(view.container, 'Завершить');
    expect(harness.verifyEmailVerification).toHaveBeenCalledTimes(1);
    setInput(view.container, 'Код из письма', '654321');
    harness.verifyEmailVerification.mockResolvedValueOnce({ ok: true });
    harness.me.mockResolvedValue({
      user: account({ emailVerifiedAt: '2026-10-10T08:06:00.000Z' }),
    });
    click(view.container, 'Завершить');
    await flush();
    expect(harness.verifyEmailVerification).toHaveBeenCalledTimes(2);
    expect(harness.replace).toHaveBeenCalledWith('/profile');
    view.unmount();
  });

  it('changes the unverified address without sending mail and keeps the account', async () => {
    harness.user = account();
    harness.emailVerificationState.mockResolvedValue(verificationState());
    const view = mount();
    await flush();
    click(view.container, 'Изменить адрес');
    setInput(view.container, 'Электронная почта', 'next@example.com');
    harness.changeUnverifiedEmail.mockResolvedValue({
      user: account({ email: 'next@example.com' }),
    });
    harness.emailVerificationState.mockResolvedValue(
      verificationState({
        email: 'next@example.com',
        sendStatus: 'none',
      }),
    );
    click(view.container, 'Сохранить адрес');
    await flush();
    expect(harness.changeUnverifiedEmail).toHaveBeenCalledWith(
      { email: 'next@example.com' },
      expect.any(Object),
    );
    expect(harness.requestEmailVerification).not.toHaveBeenCalled();
    expect(view.container.textContent).toContain(
      'Прежний код больше не действует. Письмо не отправлено.',
    );
    expect(view.client.getQueryData<User>(authKeys.session)).toMatchObject({
      id: OWNER_ID,
      email: 'next@example.com',
      slug: 'author',
      acceptedRulesVersion: 'synthetic-commerce-legal-fixture',
    });
    view.unmount();
  });

  it('does not leave the screen for a stale verification', async () => {
    harness.user = account();
    harness.emailVerificationState.mockResolvedValue(
      verificationState({
        sendStatus: 'accepted',
        codeExpiresAt: '2026-10-10T08:10:00.000Z',
      }),
    );
    const view = mount();
    await flush();
    setInput(view.container, 'Код из письма', '123456');
    let finishMe: (value: { user: User }) => void = () => undefined;
    harness.verifyEmailVerification.mockResolvedValue({ ok: true });
    harness.me.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishMe = resolve;
        }),
    );
    click(view.container, 'Завершить');
    await flush();
    harness.focused = false;
    act(() => harness.redraw());
    await act(async () => {
      finishMe({
        user: account({ emailVerifiedAt: '2026-10-10T08:06:00.000Z' }),
      });
    });
    await flush();
    expect(harness.replace).not.toHaveBeenCalled();
    view.unmount();
  });
});
