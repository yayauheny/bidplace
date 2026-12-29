import { useIsFocused, useNavigation, useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { View } from 'react-native';
import { designTokens } from '@bidplace/design-tokens';
import {
  newAccountSlugSchema,
  type User,
  type LegalDocumentId,
} from '@bidplace/contracts';
import {
  AppText,
  PrimaryButton,
  TextButton,
  TextField,
} from '../../components/ui';
import { AuthConsentCheckbox } from './auth-consent-checkbox';
import { AuthPasswordField } from './auth-password-field';
import { AuthCodeField } from './auth-code-field';
import { useAuthLegalDocuments } from './use-auth-legal-documents';
import {
  createOperationKey,
  createRecoveryOperation,
  recoveryAfter,
  recoveryKeyFor,
} from './recovery-operation';
import {
  legalVersionStale,
  retainMailRequestKey,
  useAuthCooldown,
} from './auth-cooldown';
import {
  registerSubmission,
  registrationLegalConfirmation,
} from './auth-dismissal';
import { useAuthSheetComplete, useAuthSheetGuard } from './auth-sheet-context';
import {
  RegistrationLegalText,
  registrationConsentLabel,
} from './auth-legal-text';
import {
  legalDialogHostStyle,
  LegalDocumentViewer,
} from './legal-document-viewer';
import { useAppTheme } from '../../providers/theme-provider';
import { useApiClient } from '../../providers/api-provider';
import {
  registerSessionChangeIsOwn,
  useAuth,
} from '../../providers/auth-provider';
import {
  useSlugAvailability,
  visibleSlugAvailability,
} from './use-slug-availability';
import type { NicknameSuggestions } from './nickname-suggestion-generator';
import { nicknameSuggestionGenerator } from './unique-names-generator-adapter';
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
import { registerFormSchema, type RegisterFormValues } from './schemas';
import type { SafeRedirect } from './auth-redirect';
import { useInvisibleTurnstile } from './turnstile-widget';
import {
  NicknameAvailabilityStatus,
  NicknameSuggestionList,
} from './registration-nickname';

const registrationConfirmationFields = [
  'agreementAccepted',
  'privacyAcknowledged',
  'dataConsentGiven',
  'age18Confirmed',
] as const;

type RegistrationStep = 'email' | 'nickname' | 'password' | 'proof';

const registrationCopy: Record<
  RegistrationStep,
  { title: string; caption: string }
> = {
  email: {
    title: 'Введите вашу почту',
    caption: 'Зарегистрируйтесь или войдите',
  },
  nickname: {
    title: 'Выберите имя пользователя',
    caption: 'Можете выбрать свой никнейм или предложенный',
  },
  password: {
    title: 'Создайте пароль',
    caption: 'Пусть он будет надежный',
  },
  proof: {
    title: 'Подтвердите почту',
    caption: 'Введите шестизначный код из письма',
  },
};

export function RegisterForm({
  redirectTo = '/',
}: {
  redirectTo?: SafeRedirect;
}) {
  const palette = useAppTheme();
  const auth = useAuth();
  const api = useApiClient();
  const { getToken } = useInvisibleTurnstile('register');
  const router = useRouter();
  const queryClient = useQueryClient();
  const authEpoch = usePrivateCacheEpoch(queryClient);
  const [step, setStep] = useState<RegistrationStep>('email');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const openedAuthenticated = useRef<boolean | null>(null);
  const sessionOperation = useRef(0);
  const nicknameAdvancePending = useRef(false);
  const nicknameAdvanceOperation = useRef(0);
  const seenAuthEpoch = useRef(authEpoch);
  const mounted = useRef(true);
  const completed = useRef(false);
  const registrationReceipt = useRef<{
    user: User;
    operation: number;
    epoch: number;
    controller: AbortController;
  } | null>(null);
  const registerTransport = useRef<AbortController | null>(null);
  const registerSnapshot = useRef<string | null>(null);
  const registerSubmitting = useRef(false);
  const emailProved = useRef(false);
  const [registrationCode, setRegistrationCode] = useState('');
  const [resendAvailableAt, setResendAvailableAt] = useState(0);
  const [proofNow, setProofNow] = useState(Date.now());
  const registrationSend = useRef(createRecoveryOperation());
  const [resendingCode, setResendingCode] = useState(false);

  const focused = useIsFocused();
  const navigation = useNavigation();
  const focusedRef = useRef(focused);
  const wasFocused = useRef(focused);
  const legal = useAuthLegalDocuments(
    auth.ready && !auth.isAuthenticated && focused,
  );
  const [registrationLegalOpen, setRegistrationLegalOpen] =
    useState<LegalDocumentId | null>(null);
  const [suggestions, setSuggestions] = useState<NicknameSuggestions>(() =>
    nicknameSuggestionGenerator.generate(),
  );
  const form = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: {
      email: '',
      slug: '',
      password: '',
      confirmPassword: '',
      agreementAccepted: false,
      privacyAcknowledged: false,
      dataConsentGiven: false,
      age18Confirmed: false,
    },
  });
  const watched = form.watch();
  const registrationEmail = watched.email.trim().toLowerCase();
  const sendCooldown = useAuthCooldown(registrationEmail);
  const verifyCooldown = useAuthCooldown(registrationEmail);
  useEffect(() => {
    if (step !== 'proof') return;
    const timer = setInterval(() => setProofNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [step]);
  const registrationValuesSnapshot = JSON.stringify(watched);
  const {
    check: checkSlugAvailability,
    invalidate: invalidateSlugAvailability,
    result: slugAvailabilityResult,
  } = useSlugAvailability();
  const slugAvailability = visibleSlugAvailability(
    watched.slug,
    slugAvailabilityResult,
  );
  const invalidateNicknameAdvance = useCallback(() => {
    nicknameAdvanceOperation.current += 1;
    nicknameAdvancePending.current = false;
    invalidateSlugAvailability();
  }, [invalidateSlugAvailability]);
  const complete = useAuthSheetComplete();
  const sessionUser = () =>
    queryClient.getQueryData<User | null>(authKeys.session) ?? null;
  const routeOwns = (operation: number) =>
    mounted.current &&
    focusedRef.current &&
    sessionOperation.current === operation;
  const anonymousOwns = (operation: number, epoch: number) =>
    routeOwns(operation) &&
    (sessionUser()?.id ?? null) === null &&
    currentAuthEpoch(queryClient) === epoch;
  const finishRegistration = useCallback(
    (user: User, operation?: number) => {
      if (!mounted.current || !focusedRef.current || completed.current) return;
      if (operation !== undefined && sessionOperation.current !== operation)
        return;
      completed.current = true;
      const next = user.emailVerifiedAt
        ? redirectTo
        : (`/verify-email?redirectTo=${encodeURIComponent(redirectTo)}` as SafeRedirect);
      if (complete) complete(next);
      else router.replace(next as Href);
    },
    [complete, redirectTo, router],
  );
  useEffect(() => {
    const receipt = registrationReceipt.current;
    if (!receipt) return;
    const epoch = readAuthEpoch(queryClient);
    if (
      receipt.controller.signal.aborted ||
      !mounted.current ||
      !focusedRef.current ||
      sessionOperation.current !== receipt.operation ||
      epoch.id !== receipt.epoch ||
      !epoch.writesOpen ||
      queryClient.getQueryData<User | null>(authKeys.session)?.id !==
        receipt.user.id
    ) {
      registrationReceipt.current = null;
      return;
    }
    if (
      !auth.isAuthenticated ||
      auth.user?.id !== receipt.user.id ||
      form.formState.isSubmitting
    )
      return;
    registrationReceipt.current = null;
    finishRegistration(receipt.user, receipt.operation);
  }, [
    auth.isAuthenticated,
    auth.user?.id,
    authEpoch,
    form.formState.isSubmitting,
    finishRegistration,
    queryClient,
  ]);

  useAuthSheetGuard({
    dirty: Boolean(
      watched.slug ||
      watched.email ||
      watched.password ||
      watched.confirmPassword ||
      watched.agreementAccepted ||
      watched.privacyAcknowledged ||
      watched.dataConsentGiven ||
      watched.age18Confirmed,
    ),
    busy: form.formState.isSubmitting,
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      registerTransport.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (
      registerSnapshot.current &&
      registerTransport.current &&
      registrationValuesSnapshot !== registerSnapshot.current
    ) {
      registerTransport.current.abort();
    }
  }, [registrationValuesSnapshot]);
  useEffect(() => {
    const markBlurred = () => {
      focusedRef.current = false;
      registerTransport.current?.abort();
      sessionOperation.current += 1;
      invalidateNicknameAdvance();
    };
    const markFocused = () => {
      focusedRef.current = true;
    };
    const unblur = navigation.addListener('blur', markBlurred);
    const unfocus = navigation.addListener('focus', markFocused);
    return () => {
      unblur();
      unfocus();
    };
  }, [invalidateNicknameAdvance, navigation]);
  useEffect(() => {
    if (wasFocused.current && !focused) {
      focusedRef.current = false;
      registerTransport.current?.abort();
      sessionOperation.current += 1;
      invalidateNicknameAdvance();
    }
    if (focused) focusedRef.current = true;
    wasFocused.current = focused;
  }, [focused, invalidateNicknameAdvance]);
  useEffect(() => {
    if (seenAuthEpoch.current === authEpoch) return;
    seenAuthEpoch.current = authEpoch;
    if (registerSessionChangeIsOwn(queryClient, authEpoch)) return;
    sessionOperation.current += 1;
    invalidateNicknameAdvance();
    setRegistrationLegalOpen(null);
    // Guest bootstrap can rotate the epoch before any registration attempt.
    if (mounted.current && Object.values(form.getValues()).some(Boolean)) {
      setSubmitError('Сессия изменилась. Повторите регистрацию.');
    }
  }, [authEpoch, form, invalidateNicknameAdvance, queryClient]);

  const openRegistrationLegal = (id: LegalDocumentId) => {
    setRegistrationLegalOpen(id);
    if (!legal.documents) void legal.reload();
  };

  const requestRegistrationCode = async (
    email: string,
    token: string,
    signal: AbortSignal,
  ) => {
    const issued = recoveryKeyFor(registrationSend.current, email);
    registrationSend.current = issued;
    try {
      const result = await api.auth.requestRegistrationEmail(
        { email, turnstileToken: token, idempotencyKey: issued.key },
        { signal },
      );
      if (!signal.aborted && registrationSend.current === issued)
        registrationSend.current = recoveryAfter(issued, 'new');
      return result;
    } catch (error) {
      if (!signal.aborted && registrationSend.current === issued)
        registrationSend.current = recoveryAfter(
          issued,
          retainMailRequestKey(error) ? 'uncertain' : 'refused',
        );
      throw error;
    }
  };
  const submitRegistration = form.handleSubmit(async (values) => {
    if (registerTransport.current && !registerTransport.current.signal.aborted)
      return;
    if (
      (step === 'password' && sendCooldown.pending()) ||
      (step === 'proof' && verifyCooldown.pending())
    )
      return;
    if (!legal.documents || !registrationLegalConfirmation(legal.documents))
      return;
    setSubmitError(null);
    const operation = sessionOperation.current;
    const epoch = currentAuthEpoch(queryClient);
    if (!anonymousOwns(operation, epoch)) return;
    registerTransport.current?.abort();
    const controller = new AbortController();
    registerTransport.current = controller;
    registerSnapshot.current = JSON.stringify(form.getValues());
    try {
      if (step === 'password' && !emailProved.current) {
        const token = await getToken(controller.signal);
        if (
          controller.signal.aborted ||
          !anonymousOwns(operation, epoch) ||
          registerTransport.current !== controller ||
          registerSnapshot.current !== JSON.stringify(form.getValues())
        )
          return;
        if (!token) {
          setSubmitError('Попробуйте ещё раз');
          return;
        }
        const result = await requestRegistrationCode(
          values.email,
          token,
          controller.signal,
        );
        if (controller.signal.aborted || !routeOwns(operation)) return;
        setResendAvailableAt(
          Date.now() +
            Date.parse(result.resendAvailableAt) -
            Date.parse(result.serverNow),
        );
        setStep('proof');
        return;
      }
      if (step === 'proof' && !emailProved.current) {
        await api.auth.verifyRegistrationEmail(
          { code: registrationCode, idempotencyKey: createOperationKey() },
          { signal: controller.signal },
        );
        if (controller.signal.aborted || !routeOwns(operation)) return;
        emailProved.current = true;
      }
      const response = await auth.register(
        registerSubmission(values, legal.documents),
        { signal: controller.signal },
      );
      if (controller.signal.aborted || !routeOwns(operation)) return;
      if ((sessionUser()?.id ?? null) !== response.user.id) {
        setSubmitError('Сессия изменилась. Повторите регистрацию.');
        return;
      }
      registrationReceipt.current = {
        user: response.user,
        operation,
        epoch: currentAuthEpoch(queryClient),
        controller,
      };
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) return;
      if (!anonymousOwns(operation, epoch)) return;
      if (step === 'password' && !emailProved.current)
        sendCooldown.apply(error);
      if (step === 'proof' && !emailProved.current) verifyCooldown.apply(error);
      if (legalVersionStale(error)) {
        for (const key of registrationConfirmationFields)
          form.setValue(key, false);
        setStep('email');
        void legal.reload();
        setSubmitError(
          'Условия обновились. Ознакомьтесь с новой редакцией и подтвердите её.',
        );
        return;
      }
      const message = authRequestMessage(error);
      if (message) {
        setSubmitError(message);
        return;
      }
      const failure = readFormFailure(error, ['email', 'slug', 'password']);
      if (failure.disposition === 'passthrough') {
        setSubmitError(
          getUserFacingErrorMessage(error, 'Не удалось зарегистрироваться'),
        );
        return;
      }
      applyFormFailure(form, failure, ['email', 'slug', 'password']);
      if (failure.fields.slug) {
        invalidateNicknameAdvance();
        setStep('nickname');
      }
      if (failure.fields.email) setStep('email');
      setSubmitError(failure.formMessage);
    } finally {
      if (registerTransport.current === controller) {
        registerTransport.current = null;
        registerSnapshot.current = null;
      }
    }
  });
  const resendRegistrationCode = async () => {
    if (
      registerTransport.current ||
      resendingCode ||
      proofNow < resendAvailableAt ||
      sendCooldown.pending()
    )
      return;
    setResendingCode(true);
    setSubmitError(null);
    const operation = sessionOperation.current;
    const epoch = currentAuthEpoch(queryClient);
    const snapshot = JSON.stringify(form.getValues());
    const controller = new AbortController();
    registerTransport.current = controller;
    registerSnapshot.current = snapshot;
    const owns = () =>
      !controller.signal.aborted &&
      anonymousOwns(operation, epoch) &&
      registerTransport.current === controller &&
      snapshot === JSON.stringify(form.getValues());
    try {
      const token = await getToken(controller.signal);
      if (!owns()) return;
      if (!token) {
        setSubmitError('Попробуйте ещё раз');
        return;
      }
      const result = await requestRegistrationCode(
        form.getValues('email'),
        token,
        controller.signal,
      );
      if (!owns()) return;
      setResendAvailableAt(
        Date.now() +
          Date.parse(result.resendAvailableAt) -
          Date.parse(result.serverNow),
      );
    } catch (error) {
      if (owns()) {
        sendCooldown.apply(error);
        setSubmitError(
          authRequestMessage(error) ??
            getUserFacingErrorMessage(error, 'Не удалось отправить код'),
        );
      }
    } finally {
      if (registerTransport.current === controller) {
        registerTransport.current = null;
        registerSnapshot.current = null;
      }
      if (mounted.current) setResendingCode(false);
    }
  };
  const submit = () => {
    if (registerSubmitting.current) return;
    registerSubmitting.current = true;
    void Promise.resolve(submitRegistration()).finally(() => {
      registerSubmitting.current = false;
    });
  };
  const legalReady = registrationLegalConfirmation(legal.documents) !== null;
  const registrationConsentsReady =
    legalReady && registrationConfirmationFields.every((key) => watched[key]);
  const goNext = async () => {
    if (!mounted.current || !focusedRef.current) return;
    setSubmitError(null);
    if (step === 'email') {
      if (!registrationConsentsReady) return;
      const emailOk = await form.trigger('email');
      if (!emailOk) return;
      setStep('nickname');
      return;
    }
    if (step === 'nickname') {
      if (nicknameAdvancePending.current) return;
      const advanceOperation = nicknameAdvanceOperation.current + 1;
      nicknameAdvanceOperation.current = advanceOperation;
      nicknameAdvancePending.current = true;
      try {
        const slugOk = await form.trigger('slug');
        if (nicknameAdvanceOperation.current !== advanceOperation) return;
        if (!slugOk) {
          invalidateSlugAvailability();
          return;
        }
        const parsed = newAccountSlugSchema.safeParse(form.getValues('slug'));
        if (!parsed.success) return;
        const requested = parsed.data;
        const routeOperation = sessionOperation.current;
        const epoch = currentAuthEpoch(queryClient);
        if (!anonymousOwns(routeOperation, epoch)) return;
        const availability = await checkSlugAvailability(requested);
        if (
          nicknameAdvanceOperation.current !== advanceOperation ||
          !availability ||
          !anonymousOwns(routeOperation, epoch)
        )
          return;
        const current = newAccountSlugSchema.safeParse(form.getValues('slug'));
        if (!current.success || current.data !== requested) return;
        if (availability.status === 'available') {
          form.clearErrors('slug');
          setStep('password');
          return;
        }
        if (availability.status === 'taken') {
          form.clearErrors('slug');
          setSuggestions((currentSuggestions) =>
            nicknameSuggestionGenerator.generate(currentSuggestions),
          );
        }
      } finally {
        if (nicknameAdvanceOperation.current === advanceOperation) {
          nicknameAdvancePending.current = false;
        }
      }
      return;
    }
    if (step === 'proof' && registrationCode.length !== 6) return;
    if (registerSubmitting.current) return;
    await submit();
  };
  if (auth.ready && openedAuthenticated.current === null) {
    openedAuthenticated.current = auth.isAuthenticated;
  }
  if (!auth.ready)
    return (
      <AppText role="bodySmall" tone="secondary">
        Подготавливаем форму…
      </AppText>
    );
  const visitor = auth.user;
  if (openedAuthenticated.current && auth.isAuthenticated && visitor)
    return (
      <View style={{ gap: designTokens.auth.screenGap }}>
        <AppText role="bodySmall">Перейдите к следующему шагу.</AppText>
        <PrimaryButton
          label="Дальше"
          size="auth"
          width="full"
          onPress={() => finishRegistration(visitor)}
        />
      </View>
    );
  const copy = registrationCopy[step];
  const stepWait =
    step === 'password'
      ? sendCooldown.seconds
      : step === 'proof'
        ? verifyCooldown.seconds
        : 0;
  const resendWait = Math.max(
    sendCooldown.seconds,
    Math.ceil((resendAvailableAt - proofNow) / 1000),
  );
  const nextAction = (
    <PrimaryButton
      label={
        stepWait > 0
          ? `Повторить через ${stepWait} с`
          : step === 'proof'
            ? 'Подтвердить и зарегистрироваться'
            : 'Дальше'
      }
      size="auth"
      width="full"
      loading={
        form.formState.isSubmitting || slugAvailability?.status === 'checking'
      }
      disabled={
        stepWait > 0 ||
        !legalReady ||
        (step === 'email' && !registrationConsentsReady) ||
        (step === 'proof' && registrationCode.length !== 6)
      }
      accessibilityHint={
        step === 'email' && !registrationConsentsReady
          ? 'Подтвердите документы и возраст 18+.'
          : undefined
      }
      onPress={() => void goNext()}
    />
  );
  const submitFeedback = submitError ? (
    <AppText role="bodySmall" tone="danger" accessibilityLiveRegion="polite">
      {submitError}
    </AppText>
  ) : null;
  return (
    <View style={{ gap: designTokens.auth.screenGap, width: '100%' }}>
      <View style={{ gap: designTokens.auth.titleGap }}>
        <AppText
          role="sectionTitle"
          style={{
            textAlign: 'center',
            color: palette.fieldValue,
            ...designTokens.typography.authScreenTitle,
          }}
        >
          {copy.title}
        </AppText>
        <AppText
          role="bodySmall"
          style={{
            textAlign: 'center',
            color: palette.textSubdued,
            ...designTokens.typography.authCaption,
            letterSpacing: 0,
          }}
        >
          {copy.caption}
        </AppText>
        {step === 'nickname' ? (
          <NicknameAvailabilityStatus result={slugAvailability} />
        ) : null}
      </View>
      {step === 'nickname' ? (
        <View style={{ gap: designTokens.space.x6, width: '100%' }}>
          <View style={{ gap: designTokens.auth.formGap, width: '100%' }}>
            <Controller
              control={form.control}
              name="slug"
              render={({ field }) => (
                <TextField
                  ref={field.ref}
                  label="Никнейм"
                  icon="at-sign"
                  iconColor={palette.fieldIcon}
                  value={field.value}
                  onChangeText={(value) => {
                    invalidateNicknameAdvance();
                    field.onChange(value.replace(/^@+/, ''));
                  }}
                  onBlur={field.onBlur}
                  placeholder="Никнейм"
                  autoCapitalize="none"
                  autoComplete="username"
                  error={form.formState.errors.slug?.message}
                />
              )}
            />
            {submitFeedback}
            {nextAction}
          </View>
          <NicknameSuggestionList
            suggestions={suggestions}
            onSelect={(suggestion) => {
              invalidateNicknameAdvance();
              form.clearErrors('slug');
              form.setValue('slug', suggestion, {
                shouldDirty: true,
                shouldTouch: true,
                shouldValidate: true,
              });
            }}
          />
        </View>
      ) : (
        <View style={{ gap: designTokens.auth.formGap, width: '100%' }}>
          {step === 'email' ? (
            <Controller
              control={form.control}
              name="email"
              render={({ field }) => (
                <TextField
                  ref={field.ref}
                  label="Электронная почта"
                  value={field.value}
                  onChangeText={(value) => {
                    emailProved.current = false;
                    setRegistrationCode('');
                    field.onChange(value);
                  }}
                  onBlur={field.onBlur}
                  placeholder="example@gmail.com"
                  autoComplete="email"
                  keyboardType="email-address"
                  error={form.formState.errors.email?.message}
                />
              )}
            />
          ) : null}
          {step === 'password' ? (
            <>
              <Controller
                control={form.control}
                name="password"
                render={({ field }) => (
                  <AuthPasswordField
                    label="Введите пароль"
                    value={field.value}
                    onChangeText={field.onChange}
                    onBlur={field.onBlur}
                    autoComplete="new-password"
                    metrics="authScreenPassword"
                    editable={!form.formState.isSubmitting}
                    error={form.formState.errors.password?.message}
                  />
                )}
              />
              <Controller
                control={form.control}
                name="confirmPassword"
                render={({ field }) => (
                  <AuthPasswordField
                    label="Подтвердите пароль"
                    value={field.value}
                    onChangeText={field.onChange}
                    onBlur={field.onBlur}
                    autoComplete="new-password"
                    metrics="authScreenPassword"
                    editable={!form.formState.isSubmitting}
                    error={form.formState.errors.confirmPassword?.message}
                  />
                )}
              />
            </>
          ) : null}
          {step === 'proof' ? (
            <>
              <AppText role="bodySmall">
                Запрос принят. Проверьте почту {watched.email}, в том числе
                папку «Спам».
              </AppText>
              <AuthCodeField
                value={registrationCode}
                onChangeText={setRegistrationCode}
                editable={!form.formState.isSubmitting}
              />
              <TextButton
                label={
                  resendWait > 0
                    ? `Отправить код снова через ${resendWait} с`
                    : 'Отправить код снова'
                }
                disabled={
                  resendingCode || form.formState.isSubmitting || resendWait > 0
                }
                onPress={() => void resendRegistrationCode()}
              />
              <TextButton
                label="Изменить почту"
                onPress={() => {
                  emailProved.current = false;
                  setRegistrationCode('');
                  registrationSend.current = createRecoveryOperation();
                  setStep('email');
                }}
              />
            </>
          ) : null}
          {submitFeedback}
          {nextAction}
          {step === 'email' ? (
            <View style={{ gap: designTokens.space.x3 }}>
              {!legalReady && legal.status !== 'pending' ? (
                <TextButton
                  label="Загрузить условия ещё раз"
                  onPress={legal.reload}
                />
              ) : null}
              <AuthConsentCheckbox
                disabled={!legalReady}
                checked={registrationConfirmationFields.every(
                  (key) => watched[key],
                )}
                label={registrationConsentLabel}
                onChange={(checked) => {
                  for (const key of registrationConfirmationFields) {
                    form.setValue(key, checked, {
                      shouldDirty: true,
                      shouldValidate: true,
                    });
                  }
                }}
                error={
                  registrationConfirmationFields.some(
                    (key) => form.formState.errors[key],
                  )
                    ? 'Подтвердите документы и возраст 18+.'
                    : undefined
                }
              >
                <RegistrationLegalText onOpenDocument={openRegistrationLegal} />
              </AuthConsentCheckbox>
            </View>
          ) : null}
          <View pointerEvents="box-none" style={legalDialogHostStyle}>
            <LegalDocumentViewer
              selected={registrationLegalOpen}
              documents={legal.documents}
              loading={legal.status === 'pending'}
              onClose={() => setRegistrationLegalOpen(null)}
            />
          </View>
        </View>
      )}
    </View>
  );
}
