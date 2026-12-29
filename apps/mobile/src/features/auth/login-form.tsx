import {
  Link,
  useIsFocused,
  useNavigation,
  useRouter,
  type Href,
} from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useWindowDimensions, View } from 'react-native';
import { designTokens } from '@bidplace/design-tokens';
import { isAuthDialog } from '../../components/layout/auth-viewport-layout';
import {
  ApiErrorCode,
  type User,
  type LegalDocumentId,
} from '@bidplace/contracts';
import { AppText, PrimaryButton, TextField } from '../../components/ui';
import { FigmaButton } from '../../components/figma/FigmaButton';
import { MotionPressable } from '../../components/ui/MotionPressable';
import { AuthPasswordField } from './auth-password-field';
import { useAuthCooldown } from './auth-cooldown';
import { useAuthSheetComplete, useAuthSheetGuard } from './auth-sheet-context';
import { ProviderButtons } from './provider-buttons';
import { AuthLegalText } from './auth-legal-text';
import {
  legalDialogHostStyle,
  LegalDocumentViewer,
} from './legal-document-viewer';
import { useAppTheme } from '../../providers/theme-provider';
import { useAuthLegalDocuments } from './use-auth-legal-documents';
import { useAuth } from '../../providers/auth-provider';
import { ApiClientError } from '@bidplace/api-client';
import {
  isAbortError,
  applyFormFailure,
  authRequestMessage,
  getUserFacingErrorMessage,
  readFormFailure,
} from '../../errors';
import {
  authKeys,
  currentAuthEpoch,
  readAuthEpoch,
} from '../../lib/query-cache';
import { usePrivateCacheEpoch } from '../../lib/use-private-cache-epoch';
import { loginFormSchema, type LoginFormValues } from './schemas';
import type { SafeRedirect } from './auth-redirect';
import { useInvisibleTurnstile } from './turnstile-widget';

type LoginSuccessReceipt = {
  userId: string;
  epochId: number;
  controller: AbortController;
};

function loginValuesMatch(
  held: { email: string; password: string } | null,
  email: string,
  password: string,
): boolean {
  return held !== null && held.email === email && held.password === password;
}

export function LoginForm({ redirectTo = '/' }: { redirectTo?: SafeRedirect }) {
  const { width } = useWindowDimensions();
  const desktop = isAuthDialog(width);
  const actionSize = desktop ? 'authDialog' : 'auth';
  const palette = useAppTheme();
  const auth = useAuth();
  const legal = useAuthLegalDocuments();
  const router = useRouter();
  const queryClient = useQueryClient();
  const focused = useIsFocused();
  const navigation = useNavigation();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const { getToken } = useInvisibleTurnstile('login');
  const [challengeEmail, setChallengeEmail] = useState<string | null>(null);

  const transport = useRef<AbortController | null>(null);
  const loginReceipt = useRef<LoginSuccessReceipt | null>(null);
  const submitting = useRef(false);
  const mounted = useRef(true);
  const focusedRef = useRef(focused);
  const privateCacheEpoch = usePrivateCacheEpoch(queryClient);
  const [legalOpen, setLegalOpen] = useState<LegalDocumentId | null>(null);
  const form = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: { email: '', password: '' },
  });
  const emailValue = form.watch('email');
  const passwordValue = form.watch('password');
  const normalizedEmail = emailValue.trim().toLowerCase();
  const cooldown = useAuthCooldown(normalizedEmail);
  const challenge =
    challengeEmail !== null && challengeEmail === normalizedEmail;
  const submittedValues = useRef<{ email: string; password: string } | null>(
    null,
  );
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      transport.current?.abort();
    };
  }, []);
  useEffect(() => {
    focusedRef.current = focused;
    if (!focused) transport.current?.abort();
  }, [focused]);
  useEffect(() => {
    return navigation.addListener('blur', () => {
      focusedRef.current = false;
      transport.current?.abort();
    });
  }, [navigation]);
  useEffect(() => {
    const current = submittedValues.current;
    if (!current || !transport.current) return;
    if (current.email !== emailValue || current.password !== passwordValue)
      transport.current.abort();
  }, [emailValue, passwordValue]);
  useEffect(() => {
    if (challengeEmail === null || normalizedEmail === challengeEmail) return;
    setChallengeEmail(null);
    setSubmitError(null);
  }, [challengeEmail, normalizedEmail]);
  const complete = useAuthSheetComplete();
  useAuthSheetGuard({
    dirty: Boolean(emailValue || passwordValue),
    busy: form.formState.isSubmitting,
  });
  const dropLoginReceipt = useCallback((controller?: AbortController) => {
    const receipt = loginReceipt.current;
    if (controller && receipt?.controller !== controller) return;
    loginReceipt.current = null;
    if (transport.current === receipt?.controller) {
      transport.current = null;
      submittedValues.current = null;
    }
  }, []);
  // The provider may install a session before React renders it. Validate the
  // same receipt both when it arrives and immediately before navigating.
  const ownsLoginReceipt = useCallback(
    ({ controller, epochId, userId }: LoginSuccessReceipt): boolean => {
      if (
        controller.signal.aborted ||
        !mounted.current ||
        !focusedRef.current ||
        transport.current !== controller ||
        !loginValuesMatch(submittedValues.current, emailValue, passwordValue)
      )
        return false;
      const epoch = readAuthEpoch(queryClient);
      return (
        epoch.id === epochId &&
        epoch.writesOpen &&
        queryClient.getQueryData<User | null>(authKeys.session)?.id === userId
      );
    },
    [emailValue, passwordValue, queryClient],
  );
  useEffect(() => {
    const receipt = loginReceipt.current;
    if (!receipt) return;
    if (!ownsLoginReceipt(receipt)) {
      dropLoginReceipt(receipt.controller);
      return;
    }
    if (!auth.isAuthenticated || auth.user?.id !== receipt.userId) return;
    if (form.formState.isSubmitting) return;
    loginReceipt.current = null;
    transport.current = null;
    submittedValues.current = null;
    if (complete) complete(redirectTo);
    else router.replace(redirectTo as Href);
  }, [
    auth.isAuthenticated,
    auth.user?.id,
    complete,
    dropLoginReceipt,
    ownsLoginReceipt,
    form.formState.isSubmitting,
    privateCacheEpoch,
    redirectTo,
    router,
  ]);
  const openLoginLegal = (id: LegalDocumentId) => {
    setLegalOpen(id);
    if (!legal.documents) void legal.reload();
  };
  const submitLogin = form.handleSubmit(async (values) => {
    if (cooldown.pending()) return;
    setSubmitError(null);
    dropLoginReceipt();
    transport.current?.abort();
    const controller = new AbortController();
    transport.current = controller;
    submittedValues.current = {
      email: values.email,
      password: values.password,
    };
    const startedEpoch = currentAuthEpoch(queryClient);
    try {
      const token = challenge ? await getToken(controller.signal) : null;
      if (
        controller.signal.aborted ||
        !mounted.current ||
        !focusedRef.current ||
        transport.current !== controller ||
        currentAuthEpoch(queryClient) !== startedEpoch ||
        form.getValues('email') !== values.email ||
        form.getValues('password') !== values.password
      )
        return;
      if (challenge && !token) {
        setSubmitError('Попробуйте ещё раз');
        return;
      }
      const response = await auth.login(
        {
          email: values.email,
          password: values.password,
          ...(token ? { turnstileToken: token } : {}),
        },
        { signal: controller.signal },
      );
      const receipt = {
        userId: response.user.id,
        epochId: currentAuthEpoch(queryClient),
        controller,
      };
      if (ownsLoginReceipt(receipt)) loginReceipt.current = receipt;
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) {
        dropLoginReceipt(controller);
        return;
      }
      if (
        !mounted.current ||
        !focusedRef.current ||
        transport.current !== controller ||
        currentAuthEpoch(queryClient) !== startedEpoch ||
        form.getValues('email') !== values.email ||
        form.getValues('password') !== values.password
      )
        return;
      cooldown.apply(error);
      const message = authRequestMessage(error);
      if (
        error instanceof ApiClientError &&
        error.code === ApiErrorCode.TURNSTILE_REQUIRED &&
        mounted.current &&
        focusedRef.current &&
        transport.current === controller
      ) {
        setChallengeEmail(values.email.trim().toLowerCase());
      }
      if (message) {
        setSubmitError(message);
        return;
      }
      const failure = readFormFailure(error, ['email', 'password']);
      if (failure.disposition === 'passthrough') {
        setSubmitError(getUserFacingErrorMessage(error, 'Не удалось войти'));
        return;
      }
      applyFormFailure(form, failure, ['email', 'password']);
      setSubmitError(failure.formMessage);
    } finally {
      if (
        transport.current === controller &&
        loginReceipt.current?.controller !== controller
      ) {
        transport.current = null;
        submittedValues.current = null;
      }
    }
  });
  const submit = () => {
    if (submitting.current || cooldown.pending()) return;
    submitting.current = true;
    void Promise.resolve(submitLogin()).finally(() => {
      submitting.current = false;
    });
  };
  if (!auth.ready)
    return (
      <AppText role="bodySmall" tone="secondary">
        Подготавливаем форму…
      </AppText>
    );
  if (auth.isAuthenticated)
    return (
      <View style={{ gap: designTokens.auth.formGap }}>
        <AppText role="bodySmall">Перейдите к следующему шагу.</AppText>
        <PrimaryButton
          label="Перейти дальше"
          size={actionSize}
          width="full"
          onPress={() => {
            if (complete) complete(redirectTo);
            else router.replace(redirectTo as Href);
          }}
        />
      </View>
    );
  return (
    <View
      style={{
        gap: desktop
          ? designTokens.auth.dialogSectionGap
          : designTokens.auth.loginGap,
      }}
    >
      <View style={{ gap: designTokens.auth.loginFormGap }}>
        <Controller
          control={form.control}
          name="email"
          render={({ field }) => (
            <TextField
              ref={field.ref}
              metrics="auth"
              label="Электронная почта"
              value={field.value ?? ''}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              placeholder="Электронная почта"
              autoComplete="email"
              keyboardType="email-address"
              error={form.formState.errors.email?.message}
            />
          )}
        />
        <View style={{ gap: designTokens.auth.titleGap }}>
          <Controller
            control={form.control}
            name="password"
            render={({ field }) => (
              <AuthPasswordField
                label="Пароль"
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                autoComplete="current-password"
                metrics="authPassword"
                error={form.formState.errors.password?.message}
                onSubmitEditing={() => void submit()}
              />
            )}
          />
          <Link
            href={{
              pathname: '/forgot-password',
              params: redirectTo !== '/' ? { redirectTo } : undefined,
            }}
            asChild
          >
            <MotionPressable
              accessibilityRole="link"
              accessibilityLabel="Забыли пароль?"
              onPress={() => undefined}
              style={{ alignSelf: 'flex-end' }}
            >
              <AppText
                role="fieldError"
                style={{ color: palette.textSubdued, fontSize: 12 }}
              >
                Забыли пароль?
              </AppText>
            </MotionPressable>
          </Link>
        </View>
        {submitError ? (
          <AppText
            role="bodySmall"
            tone="danger"
            accessibilityLiveRegion="polite"
          >
            {submitError}
          </AppText>
        ) : null}
        <PrimaryButton
          label={
            cooldown.seconds > 0
              ? `Повторить через ${cooldown.seconds} с`
              : 'Войти'
          }
          disabled={cooldown.seconds > 0}
          size={actionSize}
          width="full"
          loading={form.formState.isSubmitting}
          onPress={submit}
        />
        <FigmaButton
          label="Войти по коду из письма"
          variant="outline"
          size={actionSize}
          width="full"
          href={{ pathname: '/email-login', params: { redirectTo } }}
        />
        <FigmaButton
          label="Регистрация"
          variant="ghost"
          size={actionSize}
          width="full"
          href={{
            pathname: '/register',
            params: redirectTo !== '/' ? { redirectTo } : undefined,
          }}
        />
      </View>
      {!desktop ? (
        <AppText
          role="authOr"
          style={{ textAlign: 'center', color: palette.textSubdued }}
        >
          или
        </AppText>
      ) : null}
      <ProviderButtons returnPath={redirectTo} size={actionSize} />
      <AuthLegalText
        variant="login"
        textAlign="center"
        onOpenPolicy={() => openLoginLegal('privacy')}
        onOpenRules={() => openLoginLegal('agreement')}
      />
      {legal.status === 'failed' ? (
        <AppText
          role="bodySmall"
          tone="danger"
          accessibilityLiveRegion="polite"
        >
          Юридические документы пока не опубликованы.
        </AppText>
      ) : null}
      <View pointerEvents="box-none" style={legalDialogHostStyle}>
        <LegalDocumentViewer
          selected={legalOpen}
          documents={legal.documents}
          loading={legal.status === 'pending'}
          onClose={() => setLegalOpen(null)}
        />
      </View>
    </View>
  );
}
