import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ApiClientError } from '@bidplace/api-client';
import { designTokens } from '@bidplace/design-tokens';
import {
  ApiErrorCode,
  onboardingRequestSchema,
  type LegalDocumentId,
  type User,
} from '@bidplace/contracts';
import {
  AppText,
  PrimaryButton,
  TextButton,
  TextField,
} from '../../components/ui';
import { authKeys, installedSessionBinding } from '../../lib/query-cache';
import { useApiClient } from '../../providers/api-provider';
import { useAuth } from '../../providers/auth-provider';
import { AuthCodeField } from './auth-code-field';
import { AuthConsentCheckbox } from './auth-consent-checkbox';
import {
  RegistrationLegalText,
  registrationConsentLabel,
} from './auth-legal-text';
import { LegalDocumentViewer } from './legal-document-viewer';
import { createOperationKey } from './recovery-operation';
import { registrationLegalConfirmation } from './auth-dismissal';
import { legalVersionStale, retainMailRequestKey, uncertainAuthOutcome, useAuthCooldown } from './auth-cooldown';
import { useAuthFlowAction } from './use-auth-flow-action';
import { useAuthSheetComplete, useAuthSheetGuard } from './auth-sheet-context';
import { useInvisibleTurnstile } from './turnstile-widget';
import { useAuthFlowCompletion } from './use-auth-flow-completion';
import { getSafeRedirect } from './auth-redirect';

export function OnboardingForm() {
  const api = useApiClient();
  const queryClient = useQueryClient();
  const { getToken } = useInvisibleTurnstile('email_verification');
  const auth = useAuth();
  const router = useRouter();
  const complete = useAuthSheetComplete();
  const action = useAuthFlowAction();
  const queueCompletion = useAuthFlowCompletion(action.busy);
  const [email, setEmail] = useState('');
  const [slug, setSlug] = useState('');
  const [consentedVersion, setConsentedVersion] = useState<string | null>(null);
  const [rejectedLegalVersion, setRejectedLegalVersion] = useState<string | null>(null);
  const [retryKnownReservation, setRetryKnownReservation] = useState(false);
  const [code, setCode] = useState('');

  const [now, setNow] = useState(Date.now());
  const [legalOpen, setLegalOpen] = useState<LegalDocumentId | null>(null);
  const sendCooldown = useAuthCooldown(email.trim().toLowerCase());
  const verifyCooldown = useAuthCooldown(email.trim().toLowerCase());
  const emailEdited = useRef(false);
  const sendKey = useRef<string | null>(null);
  const verifyKey = useRef<string | null>(null);
  const state = useQuery({
    queryKey: authKeys.onboarding,
    queryFn: async ({ signal }) => {
      try {
        return await api.auth.onboarding({ signal });
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 401)
          return null;
        throw error;
      }
    },
    enabled: auth.ready,
    retry: false,
    gcTime: 0,
  });
  const legal = useQuery({
    queryKey: [...authKeys.onboarding, 'legal'],
    queryFn: ({ signal }) => api.auth.getLegalDocuments({ signal }),
    enabled: state.data?.stage === 'profile',
    retry: false,
    gcTime: 0,
  });
  const documents = !legal.isError && legal.data?.version !== rejectedLegalVersion ? legal.data ?? null : null;
  const legalConfirmation = registrationLegalConfirmation(documents);
  const consent = documents !== null && consentedVersion === documents.version;
  const verification = useQuery({
    queryKey: authKeys.onboardingEmail,
    queryFn: ({ signal }) => api.auth.onboardingEmailState({ signal }),
    enabled: state.data?.stage === 'email',
    retry: false,
    gcTime: 0,
  });
  useEffect(() => {
    if (state.data?.email && !emailEdited.current) setEmail(state.data.email);
  }, [state.data?.email]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useAuthSheetGuard({
    busy: action.busy,
    dirty: Boolean(email || slug || consent || code),
  });
  const finish = async (
    result: Awaited<ReturnType<typeof api.auth.completeOnboarding>>,
    isCurrent: () => boolean,
    signal: AbortSignal,
  ) => {
    if (result.next === 'email') {
      await state.refetch();
      return;
    }
    const current = queryClient.getQueryData<User | null>(authKeys.session);
    const installed = current?.id === result.user.id && installedSessionBinding(queryClient) === result.sessionBinding ? current :
      await auth.refreshSession({ signal, expectedEmail: result.user.email, expectedBinding: result.sessionBinding });
    if (!isCurrent() || installed?.id !== result.user.id || installedSessionBinding(queryClient) !== result.sessionBinding) return;
    const destination = getSafeRedirect(result.returnPath);
    queueCompletion(result.user.id, destination);
  };
  const submit = () => {
    if (!consent || !legalConfirmation || legal.isFetching) {
      action.setError('Подтвердите документы и возраст 18+.');
      return;
    }
    const parsed = onboardingRequestSchema.safeParse({
      email,
      slug,
      legal: legalConfirmation,
    });
    if (!parsed.success) {
      action.setError(
        parsed.error.issues[0]?.message ?? 'Проверьте поля формы.',
      );
      return;
    }
    void action.run(
      (signal) => api.auth.completeOnboarding(parsed.data, { signal }),
      finish,
      (error) => {
        if (legalVersionStale(error)) {
          setConsentedVersion(null);
          setRejectedLegalVersion(documents?.version ?? null);
          void legal.refetch();
          return 'Условия обновились. Ознакомьтесь с новой редакцией и подтвердите её.';
        }
      },
    );
  };
  const send = (newIntent = false) => {
    const replay = retryKnownReservation && !newIntent && sendKey.current !== null;
    if (action.busy || sendCooldown.pending() || (!replay && resendSeconds > 0)) return;
    if (newIntent && retryKnownReservation) {
      if (!server || verification.isError || verification.isFetching) return;
      sendKey.current = null;
      setRetryKnownReservation(false);
    }
    sendKey.current ??= createOperationKey();
    void action.run(
      async (signal, isCurrent) => {
        const token = await getToken(signal);
        if (!isCurrent()) return null;
        if (!token) {
          action.setError('Попробуйте ещё раз');
          return null;
        }
        try {
          return await api.auth.requestOnboardingEmail(
            { turnstileToken: token, idempotencyKey: sendKey.current! },
            { signal },
          );
        } catch (failure) {
          if (
            !signal.aborted &&
            failure instanceof ApiClientError &&
            failure.code === ApiErrorCode.MAIL_REJECTED
          ) {
            sendKey.current = null;
            setRetryKnownReservation(false);
            await verification.refetch();
          }
          if (isCurrent() && !retainMailRequestKey(failure)) {
            sendKey.current = null;
            setRetryKnownReservation(false);
          }
          throw failure;
        }
      },
      async (result) => {
        if (!result) return;
        if (result.delivery === 'unknown') {
          setRetryKnownReservation(true);
        } else {
          sendKey.current = null;
          setRetryKnownReservation(false);
        }
        if (!replay) {
          verifyKey.current = null;
          setCode('');
        }
        await verification.refetch();
      },
      (error) => { sendCooldown.apply(error, offset); },
    );
  };
  const verify = () => {
    if (verifyCooldown.pending() || paused || code.length !== 6) return;
    verifyKey.current ??= createOperationKey();
    void action.run(async (signal, isCurrent) => {
      try {
        return await api.auth.verifyOnboardingEmail(
          { code, idempotencyKey: verifyKey.current! },
          { signal },
        );
      } catch (failure) {
        if (isCurrent()) {
          verifyKey.current = null;
          if (uncertainAuthOutcome(failure)) {
            const recovered = await auth.refreshSession({ signal, expectedEmail: email }).catch(() => null);
            const sessionBinding = installedSessionBinding(queryClient);
            if (recovered && sessionBinding && !signal.aborted) {
              return { next: 'authenticated' as const, user: recovered, sessionBinding, returnPath: state.data?.returnPath ?? '/' };
            }
            if (isCurrent()) void state.refetch();
          }
          if (isCurrent()) void verification.refetch();
        }
        throw failure;
      }
    }, finish, (error) => { verifyCooldown.apply(error, offset); });
  };
  const openLegal = (id: LegalDocumentId) => {
    setLegalOpen(id);
    if (!documents && !legal.isFetching) void legal.refetch();
  };
  const server = verification.data;
  const offset = useMemo(
    () => (server ? Date.now() - Date.parse(server.serverNow) : 0),
    [server],
  );
  const resendAt = Math.max(
    Date.parse(server?.resendAvailableAt ?? '') || 0,
    Date.parse(server?.quotaResetsAt ?? '') || 0,
  );
  const resendSeconds = Math.max(
    0, sendCooldown.seconds,
    Math.ceil((resendAt + offset - now) / 1000),
  );
  const pauseSeconds = Math.max(
    verifyCooldown.seconds,
    Math.ceil(((Date.parse(server?.pausedUntil ?? '') || 0) + offset - now) / 1000),
  );
  const paused = pauseSeconds > 0;
  if (state.isPending)
    return <AppText role="bodySmall">Загружаем регистрацию…</AppText>;
  if (state.isError || state.data === null)
    return (
      <View style={{ gap: designTokens.auth.formGap }}>
        <AppText role="bodySmall" tone="danger">
          Не удалось открыть попытку входа. Она могла завершиться или истечь.
        </AppText>
        <TextButton label="Повторить" onPress={() => void state.refetch()} />
        <TextButton label="Начать вход заново" href="/login" />
      </View>
    );
  const stage = state.data?.stage;
  return (
    <View style={{ gap: designTokens.auth.formGap }}>
      {stage === 'profile' ? (
        <>
          <TextField
            label="Электронная почта"
            value={email}
            autoComplete="email"
            keyboardType="email-address"
            editable={!action.busy}
            onChangeText={(value) => {
              action.cancel();
              emailEdited.current = true;
              setEmail(value);
            }}
          />
          <TextField
            label="Никнейм"
            value={slug}
            autoComplete="username"
            autoCapitalize="none"
            editable={!action.busy}
            onChangeText={(value) => {
              action.cancel();
              setSlug(value.replace(/^@+/, ''));
            }}
          />
          <AuthConsentCheckbox
            checked={consent}
            disabled={!legalConfirmation || legal.isFetching}
            label={registrationConsentLabel}
            onChange={(checked) => setConsentedVersion(checked ? documents?.version ?? null : null)}
          >
            <RegistrationLegalText onOpenDocument={openLegal} />
          </AuthConsentCheckbox>
          {!legalConfirmation && !legal.isFetching ? (
            <TextButton label="Загрузить условия ещё раз" onPress={() => void legal.refetch()} />
          ) : null}
          <PrimaryButton
            label="Завершить регистрацию"
            size="auth"
            width="full"
            loading={action.busy}
            disabled={!consent || !legalConfirmation || legal.isFetching || action.busy}
            onPress={submit}
          />
        </>
      ) : stage === 'ready' ? (
        <PrimaryButton
          label="Завершить вход"
          onPress={() =>
            void action.run(
              (signal) => api.auth.resumeOnboarding({ signal }),
              finish,
            )
          }
          loading={action.busy}
        />
      ) : (
        <>
          <AppText role="bodySmall">
            Подтвердите почту {email}, чтобы завершить вход.
          </AppText>
          {verification.isPending ? (
            <AppText role="bodySmall">Проверяем состояние кода…</AppText>
          ) : null}
          {verification.isError ? (
            <TextButton
              label="Повторить загрузку состояния кода"
              onPress={() => void verification.refetch()}
            />
          ) : null}
          <AuthCodeField
            value={code}
            onChangeText={(value) => {
              action.cancel();
              setCode(value);
              verifyKey.current = null;
            }}
          />
          <PrimaryButton
            label={paused ? `Повторить через ${pauseSeconds} с` : 'Подтвердить и войти'}
            size="auth"
            width="full"
            loading={action.busy}
            disabled={code.length !== 6 || paused || action.busy}
            onPress={verify}
          />
          {retryKnownReservation ? (
            <TextButton
              label="Повторить тот же запрос"
              disabled={action.busy || sendCooldown.seconds > 0}
              onPress={() => send()}
            />
          ) : null}
          <TextButton
            label={
              resendSeconds > 0
                ? `Запросить ${retryKnownReservation ? 'новый ' : ''}код через ${resendSeconds} с`
                : retryKnownReservation ? 'Запросить новый код' : 'Запросить код'
            }
            disabled={
              action.busy ||
              resendSeconds > 0 ||
              !server ||
              (retryKnownReservation && (verification.isError || verification.isFetching))
            }
            onPress={() => send(retryKnownReservation)}
          />
          <AppText role="bodySmall" tone="secondary">
            {server?.sendStatus === 'accepted'
              ? 'Почтовый сервер принял письмо. Проверьте почту и «Спам».'
              : server?.sendStatus === 'unknown'
                ? 'Результат отправки неизвестен. Повтор того же запроса не отправит ещё одно письмо. Проверьте почту.'
                : server?.sendStatus === 'rejected'
                  ? 'Запрос отклонён. Код не отправлялся.'
                  : 'Нажмите «Запросить код», чтобы получить письмо.'}
          </AppText>
        </>
      )}
      {action.error ? (
        <AppText
          role="bodySmall"
          tone={paused || resendSeconds > 0 ? "secondary" : "danger"}
          accessibilityLiveRegion="polite"
        >
          {action.error}
        </AppText>
      ) : null}
      <TextButton
        label="Отменить и вернуться ко входу"
        disabled={action.busy}
        onPress={() =>
          void action.run(
            (signal) => api.auth.cancelOnboarding({ signal }),
            () => {
              if (complete) complete('/login');
              else router.replace('/login');
            },
          )
        }
      />
      <LegalDocumentViewer
        selected={legalOpen}
        documents={documents}
        loading={legal.isFetching && legalOpen !== null}
        onClose={() => setLegalOpen(null)}
      />
    </View>
  );
}
