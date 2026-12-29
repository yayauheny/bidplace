/**
 * @vitest-environment jsdom
 */
import {
  act,
  createElement,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiErrorCode } from '@bidplace/contracts';
import { ApiClientError } from '@bidplace/api-client';

import { flush, waitFor } from '../../../support/dom';
import {
  AUTH_CREDENTIALS_COPY,
  AUTH_RATE_LIMIT_COPY,
  AUTH_RECOVERY_ACCEPTED_COPY,
  AUTH_TURNSTILE_REQUIRED_COPY,
} from '../../../../src/errors';
import {
  advanceAuthEpoch,
  authKeys,
  replaceAuthenticatedSession,
} from '../../../../src/lib/query-cache';
import { ForgotPasswordForm } from '../../../../src/features/auth/forgot-password-form';
import { EmailLoginForm } from '../../../../src/features/auth/email-login-form';
import { LoginForm } from '../../../../src/features/auth/login-form';
import { useAuthFlowAction } from '../../../../src/features/auth/use-auth-flow-action';
import { OnboardingForm } from '../../../../src/features/auth/onboarding-form';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const authBridge = vi.hoisted(() => {
  let revision = 0;
  const listeners = new Set<() => void>();
  return {
    revision: () => revision,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    bump() {
      revision += 1;
      listeners.forEach((listener) => listener());
    },
  };
});

const harness = vi.hoisted(() => ({
  focused: true,
  emitBlur: () => undefined as void,
  proof: null as string | null,
  proofRequest: null as (() => Promise<string | null>) | null,
  user: null as {
    id: string;
    email: string;
    slug: string;
    acceptedRulesVersion: null;
  } | null,
  bump: () => authBridge.bump(),
  login: vi.fn(),
  forgot: vi.fn(),
  replace: vi.fn(),
  onboarding: vi.fn(),
  onboardingEmailState: vi.fn(),
  requestOnboardingEmail: vi.fn(),
  requestLoginCode: vi.fn(),
  loginCodeState: vi.fn(),
  verifyLoginCode: vi.fn(),
  refreshSession: vi.fn(),
  verifyOnboardingEmail: vi.fn(),
  completeOnboarding: vi.fn(),
  getLegalDocuments: vi.fn(),
  navigation: {
    addListener(event: string, listener: () => void) {
      if (event === 'blur') harness.emitBlur = listener;
      return () => undefined;
    },
  },
}));

vi.mock('react-native-svg', () => ({
  Svg: ({ children }: { children?: ReactNode }) =>
    createElement('svg', null, children),
  Path: () => null,
  Circle: () => null,
  Ellipse: () => null,
}));

vi.mock('expo-linear-gradient', () => ({
  LinearGradient: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
}));

vi.mock('react-native', () => ({
  useWindowDimensions: () => ({
    width: 390,
    height: 874,
    scale: 1,
    fontScale: 1,
  }),
  Platform: { OS: 'web' },
  View: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
  Text: ({ children }: { children?: ReactNode }) =>
    createElement('span', null, children),
  Pressable: ({
    children,
    onPress,
  }: {
    children?: ReactNode;
    onPress?: () => void;
  }) =>
    createElement(
      'button',
      { type: 'button', onClick: () => onPress?.() },
      children,
    ),
  TextInput: () => createElement('input'),
  StyleSheet: { create: (styles: unknown) => styles },
}));

vi.mock('expo-router', () => ({
  useRouter: () => ({ replace: harness.replace, push: vi.fn() }),
  useIsFocused: () => harness.focused,
  useNavigation: () => harness.navigation,
  Link: ({ children }: { children?: ReactNode }) =>
    createElement('a', null, children),
}));

vi.mock('../../../../src/providers/auth-provider', () => ({
  useAuth: () => {
    useSyncExternalStore(
      authBridge.subscribe,
      authBridge.revision,
      authBridge.revision,
    );
    return {
      ready: true,
      isAuthenticated: harness.user !== null,
      login: harness.login,
      register: vi.fn(),
      logout: vi.fn(),
      refreshSession: harness.refreshSession,
      verifyLoginCode: harness.verifyLoginCode,
      user: harness.user,
    };
  },
  registerSessionChangeIsOwn: () => false,
}));

vi.mock('../../../../src/providers/api-provider', () => ({
  useApiClient: () => ({
    auth: {
      getRules: async () => ({ rules: { text: 'Published rules text' } }),
      forgotPassword: harness.forgot,
      onboarding: harness.onboarding,
      onboardingEmailState: harness.onboardingEmailState,
      requestOnboardingEmail: harness.requestOnboardingEmail,
      requestLoginCode: harness.requestLoginCode,
      loginCodeState: harness.loginCodeState,
      verifyOnboardingEmail: harness.verifyOnboardingEmail,
      completeOnboarding: harness.completeOnboarding,
      getLegalDocuments: harness.getLegalDocuments,
    },
  }),
}));

vi.mock('../../../../src/features/auth/auth-password-field', () => ({
  AuthPasswordField: ({
    label,
    value,
    onChangeText,
  }: {
    label: string;
    value: string;
    onChangeText: (value: string) => void;
  }) =>
    createElement('input', {
      'aria-label': label,
      value,
      onChange: (event: { target: { value: string } }) =>
        onChangeText(event.target.value),
    }),
}));

vi.mock('../../../../src/features/auth/auth-google-icon', () => ({ AuthGoogleIcon: () => null }));
vi.mock('../../../../src/features/auth/auth-code-field', () => ({
  AuthCodeField: ({
    value,
    onChangeText,
  }: {
    value: string;
    onChangeText: (value: string) => void;
  }) =>
    createElement('input', {
      'aria-label': 'Код из письма',
      value,
      onChange: (event: { target: { value: string } }) =>
        onChangeText(event.target.value),
    }),
}));
vi.mock('../../../../src/features/auth/auth-consent-checkbox', () => ({
  AuthConsentCheckbox: ({
    checked,
    disabled,
    onChange,
  }: {
    checked: boolean;
    disabled?: boolean;
    onChange: (value: boolean) => void;
  }) =>
    createElement(
      'button',
      {
        type: 'button',
        role: 'checkbox',
        disabled,
        'aria-checked': checked,
        onClick: () => onChange(!checked),
      },
      'Согласие',
    ),
}));
vi.mock('../../../../src/features/auth/auth-telegram-icon', () => ({ AuthTelegramIcon: () => null }));
vi.mock('../../../../src/features/auth/auth-legal-text', () => ({
  AUTH_POLICY_STUB_TITLE: 'policy',
  AUTH_POLICY_STUB_BODY: 'policy-body',
  AuthLegalText: () => null,
  RegistrationLegalText: () => null,
  registrationConsentLabel: 'Согласие',
}));
vi.mock('../../../../src/components/ui/MotionPressable', () => ({
  MotionPressable: ({ children }: { children?: ReactNode }) =>
    createElement('span', null, children),
}));
vi.mock('../../../../src/components/figma/FigmaButton', () => ({
  FigmaButton: ({ label }: { label: string }) =>
    createElement('button', { type: 'button' }, label),
}));
vi.mock('../../../../src/components/ui', () => ({
  AppDialog: () => null,
  AppText: ({ children }: { children?: ReactNode }) =>
    createElement('span', null, children),
  PrimaryButton: ({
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
      { type: 'button', disabled, onClick: () => onPress?.() },
      label,
    ),
  TextButton: ({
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
      { type: 'button', disabled, onClick: () => onPress?.() },
      label,
    ),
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
}));

vi.mock('../../../../src/features/auth/turnstile-widget', () => ({
  useInvisibleTurnstile: () => ({
    getToken: () => harness.proofRequest?.() ?? Promise.resolve(harness.proof),
  }),
}));
function SessionHost({ children }: { children?: ReactNode }) {
  return children;
}

function mount(node: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(authKeys.session, null);
  const container = document.createElement('div');
  document.body.append(container);
  const root: Root = createRoot(container);
  act(() => {
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(SessionHost, null, node),
      ),
    );
  });
  return {
    container,
    client: queryClient,
    unmount() {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function fill(container: ParentNode, label: string, value: string) {
  const node = container.querySelector(`[aria-label="${label}"]`);
  if (!(node instanceof HTMLInputElement)) throw new Error(`Missing ${label}`);
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )?.set;
  act(() => {
    setter?.call(node, value);
    node.dispatchEvent(new Event('input', { bubbles: true }));
    node.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

function click(container: ParentNode, label: string) {
  const target = [...container.querySelectorAll('button')].find(
    (button) => button.textContent === label,
  );
  if (!target) throw new Error(`Missing ${label}`);
  act(() => {
    target.click();
  });
}

function defer<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function installed(id: string) {
  return {
    id,
    email: `${id}@example.com`,
    slug: id,
    acceptedRulesVersion: null,
  };
}

afterEach(() => {
  document.body.replaceChildren();
  harness.focused = true;
  harness.user = null;
  harness.proof = null;
  harness.proofRequest = null;
  harness.login.mockReset();
  harness.forgot.mockReset();
  harness.replace.mockReset();
  harness.onboarding.mockReset();
  harness.onboardingEmailState.mockReset();
  harness.requestOnboardingEmail.mockReset();
  harness.requestLoginCode.mockReset();
  harness.loginCodeState.mockReset();
  harness.verifyLoginCode.mockReset();
  harness.refreshSession.mockReset();
  harness.verifyOnboardingEmail.mockReset();
  harness.completeOnboarding.mockReset();
  harness.getLegalDocuments.mockReset();
});

describe('anonymous email login', () => {
  it('keeps the send key on ambiguity and uses neutral delivery copy after a replay', async () => {
    harness.proof = 'synthetic-proof';
    harness.loginCodeState.mockResolvedValue(null);
    harness.requestLoginCode.mockRejectedValueOnce(
      new ApiClientError('Response lost', {
        kind: 'unexpected_response',
        status: 502,
      }),
    );
    const view = mount(createElement(EmailLoginForm, { redirectTo: '/' }));
    try {
      fill(view.container, 'Электронная почта', 'a@example.com');
      click(view.container, 'Получить код');
      await waitFor(() =>
        expect(harness.requestLoginCode).toHaveBeenCalledTimes(1),
      );
      await flush();
      const firstKey =
        harness.requestLoginCode.mock.calls[0]![0].idempotencyKey;
      harness.requestLoginCode.mockRejectedValueOnce(
        new ApiClientError('admission delayed', {
          kind: 'rate_limited',
          status: 429,
          code: ApiErrorCode.RATE_LIMITED,
        }),
      );
      click(view.container, 'Получить код');
      await waitFor(() =>
        expect(harness.requestLoginCode).toHaveBeenCalledTimes(2),
      );
      await flush();
      expect(harness.requestLoginCode.mock.calls[1]![0].idempotencyKey).toBe(
        firstKey,
      );
      harness.requestLoginCode.mockResolvedValueOnce({
        serverNow: new Date().toISOString(),
        resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
      });
      click(view.container, 'Получить код');
      await waitFor(() =>
        expect(view.container.textContent).toContain(
          'мы попытаемся отправить код',
        ),
      );
      expect(harness.requestLoginCode.mock.calls[2]![0].idempotencyKey).toBe(
        firstKey,
      );
      expect(view.container.textContent).not.toContain('мы отправили код');
      expect(
        [...view.container.querySelectorAll('button')].find((node) =>
          /Повторить запрос через/.test(node.textContent ?? ''),
        )?.disabled,
      ).toBe(true);
    } finally {
      view.unmount();
    }
  });

  it('honors a 429 send deadline without blocking other sign-in options', async () => {
    harness.proof = 'synthetic-proof';
    harness.loginCodeState.mockResolvedValue(null);
    harness.requestLoginCode.mockRejectedValueOnce(
      new ApiClientError('slow', {
        kind: 'rate_limited',
        status: 429,
        code: ApiErrorCode.MAIL_COOLDOWN,
        details: { retryAt: new Date(Date.now() + 30_000).toISOString() },
      }),
    );
    const view = mount(createElement(EmailLoginForm, { redirectTo: '/' }));
    try {
      fill(view.container, 'Электронная почта', 'a@example.com');
      click(view.container, 'Получить код');
      await waitFor(() =>
        expect(view.container.textContent).toContain('Повторить запрос через'),
      );
      const retry = [...view.container.querySelectorAll('button')].find(
        (node) => /Повторить запрос через/.test(node.textContent ?? ''),
      );
      expect(retry?.disabled).toBe(true);
      act(() => retry?.click());
      expect(harness.requestLoginCode).toHaveBeenCalledTimes(1);
      expect(
        [...view.container.querySelectorAll('button')].find(
          (node) => node.textContent === 'Войти с паролем',
        )?.disabled,
      ).toBe(false);
    } finally {
      view.unmount();
    }
  });
});

describe('ambiguous auth verification', () => {
  it('restores a server-side OTP pause before a reloaded email login can verify', async () => {
    const now = Date.now();
    harness.loginCodeState.mockResolvedValue({
      email: 'reload@example.test',
      serverNow: new Date(now).toISOString(),
      resendAvailableAt: null,
      codeExpiresAt: new Date(now + 600_000).toISOString(),
      pausedUntil: new Date(now + 30_000).toISOString(),
    });
    const view = mount(createElement(EmailLoginForm, { redirectTo: '/' }));
    try {
      await waitFor(() =>
        expect(
          view.container.querySelector('[aria-label="Код из письма"]'),
        ).not.toBeNull(),
      );
      fill(view.container, 'Код из письма', '123456');
      const blocked = [...view.container.querySelectorAll('button')].find(
        (node) => /^Повторить через/.test(node.textContent ?? ''),
      );
      expect(blocked?.disabled).toBe(true);
      act(() => blocked?.click());
      expect(harness.verifyLoginCode).not.toHaveBeenCalled();
    } finally {
      view.unmount();
    }
  });
  it('does not complete a stale login result after a foreign same-user session installs', async () => {
    const email = 'same-session@example.test';
    const user = {
      id: '11111111-1111-4111-8111-111111111111',
      email,
      slug: 'same-session',
      acceptedRulesVersion: null,
    };
    const now = new Date().toISOString();
    harness.loginCodeState.mockResolvedValue({
      email,
      serverNow: now,
      resendAvailableAt: null,
      codeExpiresAt: new Date(Date.now() + 600_000).toISOString(),
      pausedUntil: null,
    });
    let complete!: (result: unknown) => void;
    harness.verifyLoginCode.mockReturnValue(
      new Promise((resolve) => {
        complete = resolve;
      }),
    );
    const view = mount(createElement(EmailLoginForm, { redirectTo: '/works' }));
    try {
      await waitFor(() =>
        expect(
          view.container.querySelector('[aria-label="Код из письма"]'),
        ).not.toBeNull(),
      );
      fill(view.container, 'Код из письма', '123456');
      click(view.container, 'Войти');
      await waitFor(() =>
        expect(harness.verifyLoginCode).toHaveBeenCalledOnce(),
      );
      await act(async () => {
        await replaceAuthenticatedSession(view.client, {
          ...user,
          sessionBinding: '22222222-2222-4222-8222-222222222222',
        });
        harness.user = user;
        harness.bump();
        complete({
          user,
          sessionBinding: '11111111-1111-4111-8111-111111111111',
        });
      });
      await waitFor(() =>
        expect(view.client.getQueryData(authKeys.session)).toMatchObject({
          sessionBinding: '22222222-2222-4222-8222-222222222222',
        }),
      );
      expect(harness.replace).not.toHaveBeenCalled();
    } finally {
      view.unmount();
    }
  });
  it.each(['email-login', 'onboarding'] as const)(
    'recovers the committed %s session without a second verification POST',
    async (flow) => {
      const email = 'proof@example.test';
      const user = { ...installed('proof-user'), email };
      const server = {
        email,
        serverNow: new Date().toISOString(),
        resendAvailableAt: null,
        codeExpiresAt: null,
        sendStatus: 'accepted',
        quotaResetsAt: null,
        pausedUntil: null,
        verified: false,
      };
      harness.loginCodeState.mockResolvedValue(server);
      harness.onboarding.mockResolvedValue({
        stage: 'email',
        email,
        returnPath: '/works',
      });
      harness.onboardingEmailState.mockResolvedValue(server);
      const verify =
        flow === 'email-login'
          ? harness.verifyLoginCode
          : harness.verifyOnboardingEmail;
      verify.mockRejectedValueOnce(
        new ApiClientError('Response lost', { kind: 'network', status: 0 }),
      );
      const view = mount(
        flow === 'email-login'
          ? createElement(EmailLoginForm, { redirectTo: '/works' })
          : createElement(OnboardingForm),
      );
      try {
        harness.refreshSession.mockImplementation(async () => {
          await replaceAuthenticatedSession(view.client, {
            ...user,
            sessionBinding: '11111111-1111-4111-8111-111111111111',
          });
          harness.user = user;
          await act(async () => {
            harness.bump();
          });
          return user;
        });
        const label = flow === 'email-login' ? 'Войти' : 'Подтвердить и войти';
        await waitFor(() =>
          expect(
            view.container.querySelector('[aria-label="Код из письма"]'),
          ).not.toBeNull(),
        );
        fill(view.container, 'Код из письма', '123456');
        click(view.container, label);
        await waitFor(() =>
          expect(harness.replace).toHaveBeenCalledWith('/works'),
        );
        expect(verify).toHaveBeenCalledTimes(1);
        expect(harness.refreshSession).toHaveBeenCalledTimes(1);
        expect(harness.refreshSession).toHaveBeenCalledWith(
          expect.objectContaining({
            expectedEmail: email,
            signal: expect.any(AbortSignal),
          }),
        );
      } finally {
        view.unmount();
      }
    },
  );
});

describe('onboarding legal versions', () => {
  it('blocks the rejected version after a failed reload and allows consent only to a new version', async () => {
    harness.onboarding.mockResolvedValue({
      stage: 'profile',
      email: 'proof@example.test',
      returnPath: '/',
    });
    const documents = (version: string) => ({
      version,
      documents: ['agreement', 'privacy', 'data-consent'].map((id) => ({
        id,
        version,
        title: id,
        markdown: 'Text',
      })),
    });
    harness.getLegalDocuments
      .mockResolvedValueOnce(documents('old'))
      .mockRejectedValueOnce(new Error('offline'));
    harness.completeOnboarding.mockRejectedValueOnce(
      new ApiClientError('stale', {
        kind: 'conflict',
        status: 409,
        code: ApiErrorCode.CONFLICT,
        details: { reason: 'legal_version_stale' },
      }),
    );
    const view = mount(createElement(OnboardingForm));
    try {
      await waitFor(() =>
        expect(
          view.container.querySelector('[role="checkbox"]'),
        ).toHaveProperty('disabled', false),
      );
      fill(view.container, 'Никнейм', 'proof-user');
      click(view.container, 'Согласие');
      click(view.container, 'Завершить регистрацию');
      await waitFor(() =>
        expect(harness.getLegalDocuments).toHaveBeenCalledTimes(2),
      );
      await waitFor(() =>
        expect(
          view.container.querySelector('[role="checkbox"]'),
        ).toHaveProperty('disabled', true),
      );
      expect(harness.completeOnboarding).toHaveBeenCalledTimes(1);
      harness.getLegalDocuments.mockResolvedValueOnce(documents('new'));
      click(view.container, 'Загрузить условия ещё раз');
      await waitFor(() =>
        expect(
          view.container.querySelector('[role="checkbox"]'),
        ).toHaveProperty('disabled', false),
      );
      expect(
        view.container
          .querySelector('[role="checkbox"]')
          ?.getAttribute('aria-checked'),
      ).toBe('false');
      harness.completeOnboarding.mockResolvedValueOnce({ next: 'email' });
      click(view.container, 'Согласие');
      click(view.container, 'Завершить регистрацию');
      await waitFor(() =>
        expect(harness.completeOnboarding).toHaveBeenCalledTimes(2),
      );
      expect(
        harness.completeOnboarding.mock.calls[1]![0].legal.agreement.version,
      ).toBe('new');
    } finally {
      view.unmount();
    }
  });
});

describe('onboarding email send outcomes', () => {
  it('replays an HTTP-acknowledged unknown delivery during cooldown and issues a new key only for a new code', async () => {
    harness.proof = 'synthetic-proof';
    const email = 'proof@example.test';
    const state = {
      serverNow: new Date().toISOString(),
      email,
      verified: false,
      sendStatus: 'none',
      codeExpiresAt: null,
      resendAvailableAt: null,
      pausedUntil: null,
      quotaResetsAt: null,
    };
    harness.onboarding.mockResolvedValue({ stage: 'email', email });
    harness.onboardingEmailState.mockResolvedValue(state);
    const view = mount(createElement(OnboardingForm));
    try {
      await waitFor(() =>
        expect(
          [...view.container.querySelectorAll('button')].find(
            (node) => node.textContent === 'Запросить код',
          )?.disabled,
        ).toBe(false),
      );
      harness.requestOnboardingEmail.mockResolvedValueOnce({
        ok: true,
        delivery: 'unknown',
      });
      harness.onboardingEmailState.mockResolvedValue({
        ...state,
        sendStatus: 'unknown',
        resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
      });
      click(view.container, 'Запросить код');
      await waitFor(() =>
        expect(view.container.textContent).toContain('Повторить тот же запрос'),
      );
      const key =
        harness.requestOnboardingEmail.mock.calls[0]![0].idempotencyKey;
      fill(view.container, 'Код из письма', '123456');
      harness.requestOnboardingEmail.mockResolvedValueOnce({
        ok: true,
        delivery: 'unknown',
      });
      harness.onboardingEmailState.mockResolvedValue({
        ...state,
        sendStatus: 'unknown',
      });
      click(view.container, 'Повторить тот же запрос');
      await waitFor(() =>
        expect(harness.requestOnboardingEmail).toHaveBeenCalledTimes(2),
      );
      expect(
        harness.requestOnboardingEmail.mock.calls[1]![0].idempotencyKey,
      ).toBe(key);
      expect(
        view.container.querySelector('[aria-label="Код из письма"]'),
      ).toHaveProperty('value', '123456');
      await waitFor(() =>
        expect(
          [...view.container.querySelectorAll('button')].find(
            (node) => node.textContent === 'Запросить новый код',
          )?.disabled,
        ).toBe(false),
      );
      harness.requestOnboardingEmail.mockResolvedValueOnce({
        ok: true,
        delivery: 'accepted',
      });
      click(view.container, 'Запросить новый код');
      await waitFor(() =>
        expect(harness.requestOnboardingEmail).toHaveBeenCalledTimes(3),
      );
      expect(
        harness.requestOnboardingEmail.mock.calls[2]![0].idempotencyKey,
      ).not.toBe(key);
    } finally {
      view.unmount();
    }
  });

  it.each(['rejected', 'network', 'server'] as const)(
    'uses a fresh operation only after confirmed %s mail failure and recovers without reload',
    async (outcome) => {
      harness.proof = 'synthetic-proof';
      harness.onboarding.mockResolvedValue({
        stage: 'email',
        email: 'proof@example.test',
      });
      const state = {
        serverNow: new Date().toISOString(),
        email: 'proof@example.test',
        verified: false,
        sendStatus: 'none',
        codeExpiresAt: null,
        resendAvailableAt: null,
        pausedUntil: null,
        quotaResetsAt: null,
      };
      harness.onboardingEmailState.mockResolvedValue(state);
      harness.requestOnboardingEmail.mockRejectedValueOnce(
        new ApiClientError('Synthetic mail failure', {
          kind: outcome === 'network' ? 'network' : 'server',
          status: outcome === 'network' ? 0 : 503,
          code: outcome === 'rejected' ? ApiErrorCode.MAIL_REJECTED : null,
        }),
      );
      const view = mount(createElement(OnboardingForm));
      try {
        await waitFor(() => {
          const send = [...view.container.querySelectorAll('button')].find(
            (node) => node.textContent === 'Запросить код',
          );
          expect(send?.disabled).toBe(false);
        });
        harness.onboardingEmailState.mockResolvedValue({
          ...state,
          sendStatus: 'rejected',
        });
        click(view.container, 'Запросить код');
        await waitFor(() =>
          expect(harness.requestOnboardingEmail).toHaveBeenCalledTimes(1),
        );
        await flush();
        const firstKey =
          harness.requestOnboardingEmail.mock.calls[0]![0].idempotencyKey;
        if (outcome === 'rejected') {
          await waitFor(() =>
            expect(view.container.textContent).toContain(
              'Запрос отклонён. Код не отправлялся.',
            ),
          );
          expect(harness.onboardingEmailState).toHaveBeenCalledTimes(2);
        } else {
          expect(harness.onboardingEmailState).toHaveBeenCalledTimes(1);
        }
        const button = [...view.container.querySelectorAll('button')].find(
          (node) => node.textContent === 'Запросить код',
        );
        expect(button?.disabled).toBe(false);
        harness.requestOnboardingEmail.mockResolvedValueOnce({
          ok: true,
          delivery: 'accepted',
        });
        harness.onboardingEmailState.mockResolvedValue({
          ...state,
          sendStatus: 'accepted',
          resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
        });
        click(view.container, 'Запросить код');
        await waitFor(() =>
          expect(harness.requestOnboardingEmail).toHaveBeenCalledTimes(2),
        );
        const nextKey =
          harness.requestOnboardingEmail.mock.calls[1]![0].idempotencyKey;
        if (outcome === 'rejected') expect(nextKey).not.toBe(firstKey);
        else expect(nextKey).toBe(firstKey);
        await waitFor(() =>
          expect(view.container.textContent).toContain(
            'Почтовый сервер принял письмо.',
          ),
        );
      } finally {
        view.unmount();
      }
    },
  );
});

describe('submit-time proof ownership', () => {
  it.each(['value', 'epoch', 'blur', 'unmount'] as const)(
    'does not send recovery after %s retires its pending proof',
    async (retirement) => {
      const pending = defer<string | null>();
      harness.proofRequest = () => pending.promise;
      const view = mount(createElement(ForgotPasswordForm));
      fill(view.container, 'Электронная почта', 'a@example.com');
      click(view.container, 'Отправить ссылку');
      await flush();
      if (retirement === 'value')
        fill(view.container, 'Электронная почта', 'b@example.com');
      if (retirement === 'epoch')
        act(() => {
          advanceAuthEpoch(view.client);
        });
      if (retirement === 'blur') act(() => harness.emitBlur());
      if (retirement === 'unmount') view.unmount();
      await act(async () => pending.resolve('late-proof'));
      await flush();
      expect(harness.forgot).not.toHaveBeenCalled();
      if (retirement !== 'unmount') view.unmount();
    },
  );

  it('does not send challenged login after the account changes during proof acquisition', async () => {
    const view = mount(createElement(LoginForm));
    harness.login.mockRejectedValueOnce(
      new ApiClientError('challenge', {
        kind: 'forbidden',
        status: 403,
        code: ApiErrorCode.TURNSTILE_REQUIRED,
      }),
    );
    fill(view.container, 'Электронная почта', 'a@example.com');
    fill(view.container, 'Пароль', 'secret');
    click(view.container, 'Войти');
    await flush();
    const pending = defer<string | null>();
    harness.proofRequest = () => pending.promise;
    click(view.container, 'Войти');
    await flush();
    act(() => {
      advanceAuthEpoch(view.client);
      view.client.setQueryData(authKeys.session, installed('user-b'));
    });
    await act(async () => pending.resolve('late-proof'));
    await flush();
    expect(harness.login).toHaveBeenCalledTimes(1);
    expect(harness.replace).not.toHaveBeenCalled();
    view.unmount();
  });
});

describe('login submit ownership', () => {
  it('navigates only after this login installs the same user', async () => {
    const view = mount(createElement(LoginForm));
    harness.login.mockImplementation(async () => {
      const user = installed('user-1');
      view.client.setQueryData(authKeys.session, user);
      harness.user = user;
      await act(async () => {
        harness.bump();
      });
      return { user: { id: user.id } };
    });
    fill(view.container, 'Электронная почта', 'a@example.com');
    fill(view.container, 'Пароль', 'secret');
    click(view.container, 'Войти');
    await flush();
    expect(harness.login).toHaveBeenCalledTimes(1);
    expect(harness.replace).toHaveBeenCalledTimes(1);
    expect(harness.replace).toHaveBeenCalledWith('/');
    view.unmount();
  });

  it('completes exactly once after auth context catches up to an owned receipt', async () => {
    const view = mount(createElement(LoginForm));
    const user = installed('user-1');
    harness.login.mockImplementation(async () => {
      view.client.setQueryData(authKeys.session, user);
      return { user: { id: user.id } };
    });
    fill(view.container, 'Электронная почта', 'a@example.com');
    fill(view.container, 'Пароль', 'secret');
    click(view.container, 'Войти');
    await flush();
    expect(harness.replace).not.toHaveBeenCalled();
    harness.user = user;
    await act(async () => {
      harness.bump();
    });
    await flush();
    expect(harness.replace).toHaveBeenCalledTimes(1);
    expect(harness.replace).toHaveBeenCalledWith('/');
    view.unmount();
  });

  it('does not complete when the private cache epoch advances after the receipt is admitted', async () => {
    const view = mount(createElement(LoginForm));
    const user = installed('user-1');
    harness.login.mockImplementation(async () => {
      view.client.setQueryData(authKeys.session, user);
      return { user: { id: user.id } };
    });
    fill(view.container, 'Электронная почта', 'a@example.com');
    fill(view.container, 'Пароль', 'secret');
    click(view.container, 'Войти');
    await flush();
    act(() => {
      advanceAuthEpoch(view.client);
    });
    harness.user = user;
    await act(async () => {
      harness.bump();
    });
    await flush();
    expect(harness.replace).not.toHaveBeenCalled();
    view.unmount();
  });

  it('does not navigate when another user is installed', async () => {
    const view = mount(createElement(LoginForm));
    harness.login.mockImplementation(async () => {
      view.client.setQueryData(authKeys.session, installed('user-2'));
      return { user: { id: 'user-1' } };
    });
    fill(view.container, 'Электронная почта', 'a@example.com');
    fill(view.container, 'Пароль', 'secret');
    click(view.container, 'Войти');
    await flush();
    expect(harness.replace).not.toHaveBeenCalled();
    view.unmount();
  });

  it('does not navigate after blur and does not reject the submit', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    const pending = defer<{ user: { id: string } }>();
    harness.login.mockReturnValue(pending.promise);
    const view = mount(createElement(LoginForm));
    fill(view.container, 'Электронная почта', 'a@example.com');
    fill(view.container, 'Пароль', 'secret');
    click(view.container, 'Войти');
    await flush();
    act(() => harness.emitBlur());
    view.client.setQueryData(authKeys.session, installed('user-1'));
    await act(async () => {
      pending.resolve({ user: { id: 'user-1' } });
    });
    await flush();
    expect(harness.replace).not.toHaveBeenCalled();
    expect(unhandled).toEqual([]);
    process.off('unhandledRejection', onUnhandled);
    view.unmount();
  });

  it('ignores a second press and an edited password', async () => {
    const pending = defer<{ user: { id: string } }>();
    harness.login.mockReturnValue(pending.promise);
    const view = mount(createElement(LoginForm));
    fill(view.container, 'Электронная почта', 'a@example.com');
    fill(view.container, 'Пароль', 'secret');
    click(view.container, 'Войти');
    await flush();
    click(view.container, 'Войти');
    fill(view.container, 'Пароль', 'secret-2');
    view.client.setQueryData(authKeys.session, installed('user-1'));
    await act(async () => {
      pending.resolve({ user: { id: 'user-1' } });
    });
    await flush();
    expect(harness.login).toHaveBeenCalledTimes(1);
    expect(harness.replace).not.toHaveBeenCalled();
    view.unmount();
  });

  it('asks for a fresh proof after the server requires one and sends that proof', async () => {
    const view = mount(createElement(LoginForm));
    harness.login.mockRejectedValueOnce(
      new ApiClientError('challenge', {
        kind: 'bad_request',
        status: 400,
        code: ApiErrorCode.TURNSTILE_REQUIRED,
      }),
    );
    fill(view.container, 'Электронная почта', 'a@example.com');
    fill(view.container, 'Пароль', 'secret');
    click(view.container, 'Войти');
    await flush();
    expect(view.container.querySelector('[data-turnstile]')).toBeNull();
    expect(view.container.textContent).toContain(AUTH_TURNSTILE_REQUIRED_COPY);
    click(view.container, 'Войти');
    await flush();
    expect(harness.login).toHaveBeenCalledTimes(1);
    harness.proof = 'proof-a';
    fill(view.container, 'Пароль', 'secret-2');
    expect(view.container.querySelector('[data-turnstile]')).toBeNull();
    expect(view.container.textContent).toContain('Попробуйте ещё раз');
    harness.login.mockImplementationOnce(async () => {
      view.client.setQueryData(authKeys.session, installed('user-1'));
      return { user: { id: 'user-1' } };
    });
    fill(view.container, 'Электронная почта', 'b@example.com');
    expect(
      view.container.querySelector('[data-turnstile="challenge"]'),
    ).toBeNull();
    expect(view.container.textContent).not.toContain(
      AUTH_TURNSTILE_REQUIRED_COPY,
    );
    click(view.container, 'Войти');
    await flush();
    expect(harness.login).toHaveBeenLastCalledWith(
      { email: 'b@example.com', password: 'secret-2' },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    harness.proof = 'widget-token';
    view.unmount();
    const again = mount(createElement(LoginForm));
    harness.login
      .mockRejectedValueOnce(
        new ApiClientError('challenge', {
          kind: 'bad_request',
          status: 400,
          code: ApiErrorCode.TURNSTILE_REQUIRED,
        }),
      )
      .mockImplementationOnce(async () => {
        const sessionUser = installed('user-1');
        again.client.setQueryData(authKeys.session, sessionUser);
        harness.user = sessionUser;
        await act(async () => {
          harness.bump();
        });
        return { user: { id: 'user-1' } };
      });
    fill(again.container, 'Электронная почта', 'a@example.com');
    fill(again.container, 'Пароль', 'secret');
    click(again.container, 'Войти');
    await flush();
    click(again.container, 'Войти');
    await flush();
    expect(harness.login).toHaveBeenLastCalledWith(
      expect.objectContaining({ turnstileToken: 'widget-token' }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(harness.replace).toHaveBeenCalledWith('/');
    again.unmount();
  });

  it('blocks another password submission until a server retry deadline', async () => {
    const view = mount(createElement(LoginForm));
    harness.login.mockRejectedValueOnce(
      new ApiClientError('slow', {
        kind: 'rate_limited',
        status: 429,
        code: ApiErrorCode.LOGIN_PAUSED,
        details: { pausedUntil: new Date(Date.now() + 30_000).toISOString() },
      }),
    );
    fill(view.container, 'Электронная почта', 'a@example.com');
    fill(view.container, 'Пароль', 'secret');
    click(view.container, 'Войти');
    await flush();
    const next = [...view.container.querySelectorAll('button')].find((button) =>
      /через .* с/.test(button.textContent ?? ''),
    );
    expect(next?.disabled).toBe(true);
    act(() => next?.click());
    await flush();
    expect(harness.login).toHaveBeenCalledTimes(1);
    fill(view.container, 'Пароль', 'another-password');
    await flush();
    expect(next?.disabled).toBe(true);
    view.unmount();
  });

  it('keeps the credential and rate-limit copies distinct', async () => {
    const view = mount(createElement(LoginForm));
    harness.login.mockRejectedValueOnce(
      new ApiClientError('no', { kind: 'unauthorized', status: 401 }),
    );
    fill(view.container, 'Электронная почта', 'a@example.com');
    fill(view.container, 'Пароль', 'secret');
    click(view.container, 'Войти');
    await flush();
    expect(view.container.textContent).toContain(AUTH_CREDENTIALS_COPY);
    expect(
      view.container.querySelector('[data-turnstile="challenge"]'),
    ).toBeNull();
    harness.login.mockRejectedValueOnce(
      new ApiClientError('slow', {
        kind: 'rate_limited',
        status: 429,
        code: ApiErrorCode.RATE_LIMITED,
      }),
    );
    click(view.container, 'Войти');
    await flush();
    expect(view.container.textContent).toContain(AUTH_RATE_LIMIT_COPY);
    expect(view.container.textContent).not.toContain(AUTH_CREDENTIALS_COPY);
    view.unmount();
  });
});

describe('recovery submit ownership', () => {
  it('shows a neutral result and rotates the key only for a definite outcome or a new email', async () => {
    harness.proof = 'widget-token';
    const view = mount(createElement(ForgotPasswordForm));
    fill(view.container, 'Электронная почта', 'A@Example.com');
    const offline = new ApiClientError('offline', {
      kind: 'network',
      status: 0,
    });
    harness.forgot
      .mockRejectedValueOnce(offline)
      .mockRejectedValueOnce(offline);
    click(view.container, 'Отправить ссылку');
    await flush();
    await flush();
    const first = harness.forgot.mock.calls[0]?.[0] as {
      idempotencyKey: string;
      email: string;
    };
    click(view.container, 'Отправить ссылку');
    await flush();
    const second = harness.forgot.mock.calls[1]?.[0] as {
      idempotencyKey: string;
    };
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(first.email).toBe('A@Example.com');
    fill(view.container, 'Электронная почта', 'b@example.com');
    harness.forgot.mockResolvedValueOnce({ accepted: true });
    click(view.container, 'Отправить ссылку');
    await flush();
    const third = harness.forgot.mock.calls[2]?.[0] as {
      idempotencyKey: string;
      email: string;
    };
    expect(third.idempotencyKey).not.toBe(first.idempotencyKey);
    expect(third.email).toBe('b@example.com');
    expect(view.container.textContent).toContain(AUTH_RECOVERY_ACCEPTED_COPY);
    expect(view.container.textContent).not.toContain('Письмо отправлено');
    view.unmount();
  });

  it('does not complete a recovery after the session changes or the request aborts', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    harness.proof = 'widget-token';
    const pending = defer<void>();
    harness.forgot.mockReturnValue(pending.promise);
    const view = mount(createElement(ForgotPasswordForm));
    fill(view.container, 'Электронная почта', 'a@example.com');
    click(view.container, 'Отправить ссылку');
    await flush();
    const firstKey = (
      harness.forgot.mock.calls[0]?.[0] as { idempotencyKey: string }
    ).idempotencyKey;
    act(() => {
      advanceAuthEpoch(view.client);
    });
    await act(async () => pending.resolve());
    await flush();
    expect(view.container.textContent).not.toContain(
      AUTH_RECOVERY_ACCEPTED_COPY,
    );
    const held = defer<void>();
    harness.forgot.mockReturnValueOnce(held.promise);
    click(view.container, 'Отправить ссылку');
    await flush();
    const heldCall = harness.forgot.mock.calls[1];
    const heldKey = (heldCall?.[0] as { idempotencyKey: string })
      .idempotencyKey;
    const heldSignal = (heldCall?.[1] as { signal: AbortSignal }).signal;
    expect(heldKey).toBe(firstKey);
    act(() => {
      advanceAuthEpoch(view.client);
      view.client.setQueryData(authKeys.session, installed('user-b'));
    });
    expect(heldSignal.aborted).toBe(true);
    await act(async () => {
      held.reject(
        new ApiClientError('slow', {
          kind: 'rate_limited',
          status: 429,
          code: ApiErrorCode.RATE_LIMITED,
        }),
      );
    });
    await flush();
    expect(view.container.textContent).not.toContain(
      AUTH_RECOVERY_ACCEPTED_COPY,
    );
    expect(view.container.textContent).not.toContain(AUTH_RATE_LIMIT_COPY);
    expect(view.client.getQueryData(authKeys.session)).toEqual(
      installed('user-b'),
    );
    expect(harness.replace).not.toHaveBeenCalled();
    harness.forgot.mockRejectedValueOnce(
      new ApiClientError('slow', {
        kind: 'rate_limited',
        status: 429,
        code: ApiErrorCode.RATE_LIMITED,
      }),
    );
    click(view.container, 'Отправить ссылку');
    await flush();
    const currentKey = (
      harness.forgot.mock.calls[2]?.[0] as { idempotencyKey: string }
    ).idempotencyKey;
    expect(currentKey).toBe(heldKey);
    expect(view.container.textContent).toContain(AUTH_RATE_LIMIT_COPY);
    expect(view.container.textContent).not.toContain(
      AUTH_RECOVERY_ACCEPTED_COPY,
    );
    expect(view.client.getQueryData(authKeys.session)).toEqual(
      installed('user-b'),
    );
    harness.forgot.mockRejectedValueOnce(
      new DOMException('The operation was aborted', 'AbortError'),
    );
    click(view.container, 'Отправить ссылку');
    await flush();
    expect(view.container.textContent).not.toContain(
      AUTH_RECOVERY_ACCEPTED_COPY,
    );
    expect(unhandled).toEqual([]);
    process.off('unhandledRejection', onUnhandled);
    view.unmount();
  });

  it('does not crash the form when a recovery key cannot be created', async () => {
    harness.proof = 'widget-token';
    const randomUUID = vi
      .spyOn(globalThis.crypto, 'randomUUID')
      .mockImplementation(() => {
        throw new Error('unavailable');
      });
    const getRandomValues = vi
      .spyOn(globalThis.crypto, 'getRandomValues')
      .mockImplementation(() => {
        throw new Error('unavailable');
      });
    const view = mount(createElement(ForgotPasswordForm));
    fill(view.container, 'Электронная почта', 'a@example.com');
    click(view.container, 'Отправить ссылку');
    await flush();
    expect(harness.forgot).not.toHaveBeenCalled();
    expect(view.container.textContent).toContain(
      'Не удалось подготовить запрос. Повторите попытку.',
    );
    expect(view.container.isConnected).toBe(true);
    randomUUID.mockRestore();
    getRandomValues.mockRestore();
    view.unmount();
  });
});

describe('provider action ownership', () => {
  it('allows a new action after an aborted request settles while the route is blurred', async () => {
    const pending = defer<void>();
    const work = vi.fn(() => pending.promise);
    function Probe() {
      useSyncExternalStore(
        authBridge.subscribe,
        authBridge.revision,
        authBridge.revision,
      );
      const action = useAuthFlowAction();
      return createElement(
        'button',
        {
          disabled: action.busy,
          onClick: () => void action.run(work, () => undefined),
        },
        'Start provider',
      );
    }
    const view = mount(createElement(Probe));
    click(view.container, 'Start provider');
    expect(view.container.querySelector('button')?.disabled).toBe(true);
    act(() => {
      harness.focused = false;
      harness.emitBlur();
      harness.bump();
    });
    pending.reject(new DOMException('Aborted', 'AbortError'));
    await flush();
    act(() => {
      harness.focused = true;
      harness.bump();
    });
    await flush();
    expect(view.container.querySelector('button')?.disabled).toBe(false);
    click(view.container, 'Start provider');
    expect(work).toHaveBeenCalledTimes(2);
    await flush();
    view.unmount();
  });
});
