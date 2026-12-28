import {
  emailLoginStateSchema,
  authOptionsSchema,
  authConnectionsSchema,
  authProviderSchema,
  providerStartSchema,
  providerStartResponseSchema,
  onboardingRequestSchema,
  onboardingStateSchema,
  onboardingResultSchema,
  emailLoginRequestSchema,
  emailLoginRequestResponseSchema,
  registrationEmailRequestSchema,
  registrationEmailResponseSchema,
  type AuthProvider,
  type OnboardingRequest,
  type EmailLoginRequest,
  type RegistrationEmailRequest,
  acceptRulesRequestSchema,
  acceptRulesResponseSchema,
  newAccountSlugSchema,
  claimSlugRequestSchema,
  claimSlugResponseSchema,
  slugAvailabilityResponseSchema,
  authResponseSchema,
  SESSION_BINDING_HEADER,
  uuidSchema,
  type AuthResponse,
  changeUnverifiedEmailRequestSchema,
  emailOtpRequestResponseSchema,
  emailOtpRequestSchema,
  emailOtpVerifyRequestSchema,
  emailVerificationStateSchema,
  forgotPasswordRequestSchema,
  loginRequestSchema,
  meResponseSchema,
  registerRequestSchema,
  resetPasswordRequestSchema,
  serviceRulesResponseSchema,
  legalDocumentsResponseSchema,
  type EmailOtpRequest,
  type EmailOtpVerifyRequest,
  type ForgotPasswordRequest,
  type LoginRequest,
  type RegisterRequest,
} from '@bidplace/contracts';
import { z } from 'zod';

import { createUnexpectedResponseError } from './errors';
import { parseRequest } from './errors/parse-request';
import {
  requestJson,
  requestJsonWithHeaders,
  type RequestOptions,
  signalRequestOptions,
  type ReadCallOptions,
  type RequestContext,
} from './request';

const logoutResponseSchema = z.object({
  ok: z.literal(true),
});
const okResponseSchema = z.object({ ok: z.literal(true) });

export type AuthSessionResponse = AuthResponse & { sessionBinding: string };
export type SessionCallOptions = ReadCallOptions & { sessionBinding?: string };

function sessionOptions(options?: SessionCallOptions): RequestOptions {
  return {
    ...signalRequestOptions(options),
    ...(options?.sessionBinding ? { headers: { [SESSION_BINDING_HEADER]: options.sessionBinding } } : {}),
  };
}

async function requestSession(
  context: RequestContext,
  path: string,
  schema: typeof authResponseSchema,
  options?: RequestOptions,
): Promise<AuthSessionResponse> {
  const { data, headers, status } = await requestJsonWithHeaders(context, path, schema, options);
  return { ...data, sessionBinding: responseBinding(headers, status) };
}

function responseBinding(headers: Headers, status: number): string {
  const binding = uuidSchema.safeParse(headers.get(SESSION_BINDING_HEADER));
  if (!binding.success) throw createUnexpectedResponseError(status);
  return binding.data;
}

async function requestOnboardingSession(context: RequestContext, path: string, options?: RequestOptions) {
  const { data, headers, status } = await requestJsonWithHeaders(context, path, onboardingResultSchema, options);
  return data.next === 'authenticated'
    ? { ...data, sessionBinding: responseBinding(headers, status) }
    : data;
}

export function createAuthClient(context: RequestContext) {
  return {
    options(options?: ReadCallOptions) {
      return requestJson(
        context,
        '/api/auth/options',
        authOptionsSchema,
        signalRequestOptions(options),
      );
    },
    connections(options?: ReadCallOptions) {
      return requestJson(
        context,
        '/api/auth/connections',
        authConnectionsSchema,
        signalRequestOptions(options),
      );
    },
    startProvider(
      provider: AuthProvider,
      input: { intent: 'login' | 'link'; returnPath: string },
      options?: ReadCallOptions,
    ) {
      return requestJson(
        context,
        `/api/auth/providers/${parseRequest(authProviderSchema, provider)}/start`,
        providerStartResponseSchema,
        {
          method: 'POST',
          body: parseRequest(providerStartSchema, input),
          ...signalRequestOptions(options),
        },
      );
    },
    onboarding(options?: ReadCallOptions) {
      return requestJson(
        context,
        '/api/auth/onboarding',
        onboardingStateSchema,
        signalRequestOptions(options),
      );
    },
    resumeOnboarding(options?: ReadCallOptions) {
      return requestOnboardingSession(
        context,
        '/api/auth/onboarding/resume',
        { method: 'POST', ...signalRequestOptions(options) },
      );
    },
    completeOnboarding(input: OnboardingRequest, options?: ReadCallOptions) {
      return requestOnboardingSession(
        context,
        '/api/auth/onboarding',
        {
          method: 'POST',
          body: parseRequest(onboardingRequestSchema, input),
          ...signalRequestOptions(options),
        },
      );
    },
    cancelOnboarding(options?: ReadCallOptions) {
      return requestJson(
        context,
        '/api/auth/onboarding/cancel',
        okResponseSchema,
        { method: 'POST', ...signalRequestOptions(options) },
      );
    },
    onboardingEmailState(options?: ReadCallOptions) {
      return requestJson(
        context,
        '/api/auth/onboarding/email/state',
        emailVerificationStateSchema,
        signalRequestOptions(options),
      );
    },
    requestOnboardingEmail(input: EmailOtpRequest, options?: ReadCallOptions) {
      return requestJson(
        context,
        '/api/auth/onboarding/email/request',
        emailOtpRequestResponseSchema,
        {
          method: 'POST',
          body: parseRequest(emailOtpRequestSchema, input),
          ...signalRequestOptions(options),
        },
      );
    },
    verifyOnboardingEmail(
      input: EmailOtpVerifyRequest,
      options?: ReadCallOptions,
    ) {
      return requestOnboardingSession(
        context,
        '/api/auth/onboarding/email/verify',
        {
          method: 'POST',
          body: parseRequest(emailOtpVerifyRequestSchema, input),
          ...signalRequestOptions(options),
        },
      );
    },
    loginCodeState(options?: ReadCallOptions) {
      return requestJson(
        context,
        '/api/auth/email-login/state',
        emailLoginStateSchema,
        signalRequestOptions(options),
      );
    },
    requestLoginCode(input: EmailLoginRequest, options?: ReadCallOptions) {
      return requestJson(
        context,
        '/api/auth/email-login/request',
        emailLoginRequestResponseSchema,
        {
          method: 'POST',
          body: parseRequest(emailLoginRequestSchema, input),
          ...signalRequestOptions(options),
        },
      );
    },
    verifyLoginCode(input: EmailOtpVerifyRequest, options?: ReadCallOptions) {
      return requestSession(
        context,
        '/api/auth/email-login/verify',
        authResponseSchema,
        {
          method: 'POST',
          body: parseRequest(emailOtpVerifyRequestSchema, input),
          ...signalRequestOptions(options),
        },
      );
    },
    register(input: RegisterRequest, options?: ReadCallOptions) {
      return requestSession(context, '/api/auth/register', authResponseSchema, {
        method: 'POST',
        body: parseRequest(registerRequestSchema, input),
        ...signalRequestOptions(options),
      });
    },
    requestRegistrationEmail(input: RegistrationEmailRequest, options?: ReadCallOptions) {
      return requestJson(context, '/api/auth/register/email/request', registrationEmailResponseSchema, {
        method: 'POST',
        body: parseRequest(registrationEmailRequestSchema, input),
        ...signalRequestOptions(options),
      });
    },
    verifyRegistrationEmail(input: EmailOtpVerifyRequest, options?: ReadCallOptions) {
      return requestJson(context, '/api/auth/register/email/verify', okResponseSchema, {
        method: 'POST',
        body: parseRequest(emailOtpVerifyRequestSchema, input),
        ...signalRequestOptions(options),
      });
    },
    login(input: LoginRequest, options?: SessionCallOptions) {
      return requestSession(context, '/api/auth/login', authResponseSchema, {
        method: 'POST',
        body: parseRequest(loginRequestSchema, input),
        ...sessionOptions(options),
      });
    },
    me(options?: SessionCallOptions) {
      return requestSession(
        context,
        '/api/auth/me',
        meResponseSchema,
        sessionOptions(options),
      );
    },
    async slugAvailability(slug: string) {
      const parsed = parseRequest(newAccountSlugSchema, slug);
      return requestJson(
        context,
        `/api/auth/slug-availability?slug=${encodeURIComponent(parsed)}`,
        slugAvailabilityResponseSchema,
      );
    },
    claimSlug(input: { slug: string }) {
      return requestJson(context, '/api/auth/slug', claimSlugResponseSchema, {
        method: 'POST',
        body: parseRequest(claimSlugRequestSchema, input),
      });
    },
    getLegalDocuments(options?: ReadCallOptions) {
      return requestJson(
        context,
        '/api/auth/legal',
        legalDocumentsResponseSchema,
        signalRequestOptions(options),
      );
    },
    getRules() {
      return requestJson(
        context,
        '/api/auth/rules',
        serviceRulesResponseSchema,
      );
    },
    acceptRules(input: { rulesVersion: string }) {
      return requestJson(
        context,
        '/api/auth/rules/accept',
        acceptRulesResponseSchema,
        {
          method: 'POST',
          body: acceptRulesRequestSchema.parse(input),
        },
      );
    },
    logout(options?: SessionCallOptions) {
      return requestJson(context, '/api/auth/logout', logoutResponseSchema, {
        method: 'POST',
        ...sessionOptions(options),
      });
    },
    requestEmailVerification(
      input: EmailOtpRequest,
      options?: ReadCallOptions,
    ) {
      return requestJson(
        context,
        '/api/auth/email/request',
        emailOtpRequestResponseSchema,
        {
          method: 'POST',
          body: parseRequest(emailOtpRequestSchema, input),
          ...signalRequestOptions(options),
        },
      );
    },
    emailVerificationState(options?: ReadCallOptions) {
      return requestJson(
        context,
        '/api/auth/email/state',
        emailVerificationStateSchema,
        signalRequestOptions(options),
      );
    },
    changeUnverifiedEmail(input: { email: string }, options?: ReadCallOptions) {
      return requestJson(context, '/api/auth/email/address', meResponseSchema, {
        method: 'POST',
        body: parseRequest(changeUnverifiedEmailRequestSchema, input),
        ...signalRequestOptions(options),
      });
    },
    verifyEmailVerification(
      input: EmailOtpVerifyRequest,
      options?: ReadCallOptions,
    ) {
      return requestJson(context, '/api/auth/email/verify', okResponseSchema, {
        method: 'POST',
        body: parseRequest(emailOtpVerifyRequestSchema, input),
        ...signalRequestOptions(options),
      });
    },
    forgotPassword(input: ForgotPasswordRequest, options?: ReadCallOptions) {
      return requestJson(
        context,
        '/api/auth/password/forgot',
        okResponseSchema,
        {
          method: 'POST',
          body: parseRequest(forgotPasswordRequestSchema, input),
          ...signalRequestOptions(options),
        },
      );
    },
    resetPassword(input: { token: string; password: string }) {
      return requestJson(
        context,
        '/api/auth/password/reset',
        okResponseSchema,
        {
          method: 'POST',
          body: parseRequest(resetPasswordRequestSchema, input),
        },
      );
    },
  };
}
