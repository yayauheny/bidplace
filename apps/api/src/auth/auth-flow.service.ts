import { createHash } from 'node:crypto';
import type {
  AuthProvider,
  EmailLoginRequest,
  EmailOtpRequest,
  OnboardingRequest,
} from '@bidplace/contracts';
import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import * as oidc from 'openid-client';
import { AuthAbuseService, type ChallengeState } from '../antifraud';
import { PrismaService, isPrismaUniqueConstraintError } from '../core/database';
import {
  AuthService,
  normalizeAuthEmail,
  type AuthSessionResult,
} from './auth.service';
import {
  newFlowContext,
  type AuthFlowState,
  type ProviderFlow,
  type OnboardingFlow,
  type LoginCodeFlow,
  type ProviderIdentity,
  type ReadyFlow,
} from './auth-flow-state';
import { requireRegistrationVersion } from './legal-acceptance';
import { OidcProvidersService } from './oidc-providers.service';
import { SessionService, type SessionRequest } from './session.service';

const LINK_FRESHNESS_MS = 5 * 60_000;
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const purpose = (intent: ProviderFlow['intent']) =>
  intent === 'link' ? ('OAUTH_LINK' as const) : ('OAUTH_SIGN_IN' as const);

export function safeAuthReturnPath(value: string): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    throw new ConflictException('Invalid return path');
  }
  if (
    !value.startsWith('/') ||
    [value, decoded].some(
      (path) =>
        path.startsWith('//') ||
        path.includes('\\') ||
        Array.from(path).some((char) => {
          const code = char.charCodeAt(0);
          return code < 32 || code === 127;
        }),
    )
  )
    throw new ConflictException('Invalid return path');
  return value;
}

export function authFailureRedirect(
  returnPath: string | undefined,
  reason: 'failed' | 'cancelled' | 'link_required',
): string {
  const query = new URLSearchParams({ authError: reason });
  if (returnPath) query.set('redirectTo', safeAuthReturnPath(returnPath));
  return '/login?' + query.toString();
}

function flowOf<K extends AuthFlowState['kind']>(
  request: SessionRequest,
  kind: K,
): Extract<AuthFlowState, { kind: K }> {
  const flow = request.session.authFlow;
  if (!flow || flow.kind !== kind || flow.expiresAt <= Date.now())
    throw new UnauthorizedException('Попытка входа завершена. Начните снова');
  return flow as Extract<AuthFlowState, { kind: K }>;
}

function toDelivery(
  state: ChallengeState,
): 'accepted' | 'unknown' | 'already_verified' {
  return state.delivery === 'accepted' || state.delivery === 'already_verified'
    ? state.delivery
    : 'unknown';
}

@Injectable()
export class AuthFlowService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly providers: OidcProvidersService,
    private readonly sessions: SessionService,
    private readonly auth: AuthService,
    private readonly abuse: AuthAbuseService,
  ) {}

  private async linkPrincipal(
    request: SessionRequest,
    expected?: ProviderFlow['linkUser'],
  ) {
    await this.sessions.authenticate(request, expected ? 'discover' : 'required');
    const principal = request.auth!;
    if (
      !request.session.principal ||
      Date.now() - request.session.principal.authenticatedAt >
        LINK_FRESHNESS_MS ||
      (expected &&
        (expected.userId !== principal.sub ||
          expected.version !== principal.sessionVersion ||
          expected.binding !== request.session.principal.binding))
    )
      throw new UnauthorizedException('Войдите снова для привязки аккаунта');
    const user = await this.prisma.user.findUnique({
      where: { id: principal.sub },
      select: { emailVerifiedAt: true },
    });
    if (!user?.emailVerifiedAt)
      throw new ConflictException('Сначала подтвердите почту аккаунта');
    return { userId: principal.sub, version: principal.sessionVersion, binding: request.session.principal.binding };
  }

  async start(
    request: SessionRequest,
    provider: AuthProvider,
    intent: ProviderFlow['intent'],
    returnPath: string,
  ) {
    this.providers.settings(provider);
    const target = safeAuthReturnPath(returnPath);
    const state = oidc.randomState(),
      nonce = oidc.randomNonce(),
      verifier = oidc.randomPKCECodeVerifier();
    const url = await this.providers.authorization(
      provider,
      state,
      nonce,
      verifier,
    );
    await this.sessions.withLease(request, async () => {
      const linkUser =
        intent === 'link' ? await this.linkPrincipal(request) : undefined;
      if (intent === 'login' && request.session.principal)
        throw new ConflictException('Сначала выйдите из аккаунта');
      const context = newFlowContext();
      const challenge = await this.prisma.authChallenge.create({
        data: {
          purpose: purpose(intent),
          userId: linkUser?.userId ?? null,
          flowBindingHash: context.bindingHash,
          proofHash: digest(state),
          provider,
          nonce,
          pkceVerifier: verifier,
          expiresAt: new Date(context.expiresAt),
        },
        select: { id: true },
      });
      request.session.authFlow = {
        kind: 'provider',
        ...context,
        provider,
        intent,
        returnPath: target,
        challengeId: challenge.id,
        ...(linkUser ? { linkUser } : {}),
      };
    });
    return { url };
  }

  async callback(
    request: SessionRequest,
    provider: AuthProvider,
  ): Promise<string> {
    const query = new URL(request.originalUrl, 'http://localhost').searchParams;
    const state = query.get('state');
    if (!state || query.getAll('state').length !== 1)
      throw new UnauthorizedException('Попытка входа завершена');
    const claimed = await this.sessions.withLease(request, async () => {
      const flow = flowOf(request, 'provider');
      request.authReturnPath = flow.returnPath;
      if (flow.provider !== provider)
        throw new UnauthorizedException('Неверный провайдер');
      if (flow.intent === 'link')
        await this.linkPrincipal(request, flow.linkUser);
      else if (request.session.principal)
        throw new UnauthorizedException('Authentication context changed');
      const challenge = await this.prisma.$transaction(async (tx) => {
        const where = {
          id: flow.challengeId,
          purpose: purpose(flow.intent),
          provider,
          userId: flow.linkUser?.userId ?? null,
          flowBindingHash: flow.bindingHash,
          proofHash: digest(state),
          consumedAt: null,
          expiresAt: { gt: new Date() },
        };
        const found = await tx.authChallenge.findFirst({
          where,
          select: { nonce: true, pkceVerifier: true },
        });
        if (
          !found?.nonce ||
          !found.pkceVerifier ||
          (
            await tx.authChallenge.updateMany({
              where,
              data: { consumedAt: new Date() },
            })
          ).count !== 1
        )
          throw new UnauthorizedException('Попытка уже использована');
        return { nonce: found.nonce, verifier: found.pkceVerifier };
      });
      return { flow, challenge };
    });
    const { flow, challenge } = claimed;
    if (query.has('error')) {
      await this.prisma.authChallenge.deleteMany({
        where: { id: flow.challengeId, consumedAt: { not: null } },
      });
      await this.clearMatchingFlow(request, flow.bindingHash);
      return authFailureRedirect(flow.returnPath, 'cancelled');
    }
    let identity: ProviderIdentity;
    try {
      const proof = await this.providers.exchange(
        provider,
        query.toString(),
        state,
        challenge.nonce,
        challenge.verifier,
      );
      if (
        !proof.issuer ||
        !proof.subject ||
        (proof.emailProof && proof.emailProof !== proof.email)
      )
        throw new UnauthorizedException('Invalid provider identity');
      identity = { provider, ...proof };
    } finally {
      // A consumed OAuth state cannot authorize another callback; remove the ephemeral verifier.
      await this.prisma.authChallenge.deleteMany({
        where: { id: flow.challengeId, consumedAt: { not: null } },
      });
    }
    const next = await this.sessions.withLease(request, async () => {
      const current = flowOf(request, 'provider');
      if (
        current.bindingHash !== flow.bindingHash ||
        current.challengeId !== flow.challengeId
      )
        throw new UnauthorizedException('Authentication context changed');
      if (flow.intent === 'link') {
        const principal = await this.linkPrincipal(request, flow.linkUser);
        await this.linkIdentity(principal, identity);
        delete request.session.authFlow;
        return { path: flow.returnPath, ready: null };
      }
      if (request.session.principal)
        throw new UnauthorizedException('Authentication context changed');
      const existing = await this.prisma.externalIdentity.findUnique({
        where: {
          issuer_subject: {
            issuer: identity.issuer,
            subject: identity.subject,
          },
        },
        select: {
          provider: true,
          user: {
            select: {
              id: true,
              status: true,
              sessionVersion: true,
              emailVerifiedAt: true,
            },
          },
        },
      });
      if (existing) {
        if (
          existing.provider !== provider ||
          existing.user.status !== 'ACTIVE' ||
          !existing.user.emailVerifiedAt
        )
          throw new UnauthorizedException('Вход недоступен');
        const ready: ReadyFlow = {
          kind: 'ready',
          source: 'provider',
          bindingHash: flow.bindingHash,
          expiresAt: flow.expiresAt,
          userId: existing.user.id,
          version: existing.user.sessionVersion,
          provider,
          returnPath: flow.returnPath,
        };
        request.session.authFlow = ready;
        return { path: flow.returnPath, ready };
      }
      if (
        identity.emailProof &&
        (await this.prisma.user.findUnique({
          where: { email: identity.emailProof },
          select: { id: true },
        }))
      ) {
        delete request.session.authFlow;
        return {
          path: authFailureRedirect(flow.returnPath, 'link_required'),
          ready: null,
        };
      }
      request.session.authFlow = {
        kind: 'onboarding',
        bindingHash: flow.bindingHash,
        expiresAt: flow.expiresAt,
        identity,
        returnPath: flow.returnPath,
      };
      return { path: '/auth/complete', ready: null };
    });
    if (next.ready) await this.finishReady(request, next.ready);
    return next.path;
  }

  private async linkIdentity(
    principal: { userId: string; version: number },
    identity: ProviderIdentity,
  ): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${principal.userId}::uuid FOR UPDATE`;
        const user = await tx.user.findUnique({
          where: { id: principal.userId },
          select: { status: true, sessionVersion: true, emailVerifiedAt: true },
        });
        if (
          !user ||
          user.status !== 'ACTIVE' ||
          user.sessionVersion !== principal.version ||
          !user.emailVerifiedAt
        )
          throw new UnauthorizedException('Session revoked');
        const existing = await tx.externalIdentity.findUnique({
          where: {
            issuer_subject: {
              issuer: identity.issuer,
              subject: identity.subject,
            },
          },
          select: { userId: true, provider: true },
        });
        if (existing) {
          if (
            existing.userId !== principal.userId ||
            existing.provider !== identity.provider
          )
            throw new ConflictException(
              'Провайдер уже связан с другим аккаунтом',
            );
          return;
        }
        await tx.externalIdentity.create({
          data: {
            userId: principal.userId,
            provider: identity.provider,
            issuer: identity.issuer,
            subject: identity.subject,
          },
        });
      });
    } catch (error) {
      if (isPrismaUniqueConstraintError(error))
        throw new ConflictException('Провайдер уже связан с аккаунтом');
      throw error;
    }
  }

  private async clearMatchingFlow(
    request: SessionRequest,
    bindingHash: string,
  ) {
    await this.sessions.withLease(request, async () => {
      if (request.session.authFlow?.bindingHash === bindingHash) {
        delete request.session.authFlow;
      }
    });
  }

  async state(request: SessionRequest) {
    return this.sessions.withLease(request, async () => {
      const flow = request.session.authFlow;
      if (
        flow?.kind === 'ready' &&
        flow.provider &&
        flow.expiresAt > Date.now()
      ) {
        const session = await this.auth.currentSession(
          flow.userId,
          flow.version,
        );
        return {
          stage: 'ready' as const,
          email: session.user.email,
          provider: flow.provider,
          returnPath: flow.returnPath,
        };
      }
      const onboarding = flowOf(request, 'onboarding');
      return {
        stage: onboarding.draft ? ('email' as const) : ('profile' as const),
        email: onboarding.draft?.email ?? onboarding.identity.email,
        provider: onboarding.identity.provider,
        returnPath: onboarding.returnPath,
      };
    });
  }

  async resume(request: SessionRequest) {
    const ready = await this.sessions.withLease(request, async () =>
      flowOf(request, 'ready'),
    );
    if (!ready.provider)
      throw new UnauthorizedException('Authentication flow expired');
    return this.finishReady(request, ready);
  }

  async complete(request: SessionRequest, input: OnboardingRequest) {
    requireRegistrationVersion(input.legal);
    const email = normalizeAuthEmail(input.email);
    this.abuse.assertRegistrationEmail(email);
    const ready = await this.sessions.withLease(request, async () => {
      const flow = flowOf(request, 'onboarding');
      if (request.session.principal)
        throw new UnauthorizedException('Authentication context changed');
      const draft = { ...input, email };
      if (flow.identity.emailProof === email) {
        const result = await this.auth.registerFromProvider(
          draft,
          flow.identity,
        );
        return this.setReady(request, flow, result);
      }
      if (flow.draft?.email === email) {
        const context = this.onboardingProof(flow);
        const state = await this.abuse.readChallengeState(context);
        if (state.verifiedAt && state.challengeId) {
          const result = await this.auth.registerFromProvider(
            draft,
            flow.identity,
            { ...context, challengeId: state.challengeId },
          );
          return this.setReady(request, flow, result);
        }
      }
      // Changing address invalidates the association with any old proof, without resetting quotas.
      const bindingHash =
        flow.draft && flow.draft.email !== email
          ? newFlowContext().bindingHash
          : flow.bindingHash;
      request.session.authFlow = { ...flow, bindingHash, draft };
      return null;
    });
    return ready
      ? this.finishReady(request, ready)
      : { next: 'email' as const };
  }

  private onboardingProof(flow: OnboardingFlow) {
    if (!flow.draft) throw new UnauthorizedException('Email proof required');
    return {
      purpose: 'REGISTER_EMAIL' as const,
      email: flow.draft.email,
      flowBindingHash: flow.bindingHash,
    };
  }

  async requestVerification(
    request: SessionRequest,
    input: EmailOtpRequest,
    ip: string,
  ) {
    const context = await this.sessions.withLease(request, async () =>
      this.onboardingProof(flowOf(request, 'onboarding')),
    );
    this.sessions.finishLeasedMailResponse(request);
    return {
      delivery: toDelivery(
        await this.abuse.issueChallenge({
          ...context,
          ...input,
          ip,
          turnstileAction: 'email_verification',
        }),
      ),
    };
  }

  async verificationState(request: SessionRequest) {
    const context = await this.sessions.withLease(request, async () =>
      this.onboardingProof(flowOf(request, 'onboarding')),
    );
    const state = await this.abuse.readChallengeState(context);
    return {
      serverNow: state.serverNow.toISOString(),
      email: context.email,
      verified: Boolean(state.verifiedAt),
      sendStatus:
        state.delivery === 'already_verified'
          ? ('none' as const)
          : state.delivery,
      codeExpiresAt: state.codeExpiresAt?.toISOString() ?? null,
      resendAvailableAt: state.resendAvailableAt?.toISOString() ?? null,
      pausedUntil: state.pausedUntil?.toISOString() ?? null,
      quotaResetsAt: state.quotaResetsAt?.toISOString() ?? null,
    };
  }

  async verifyOnboarding(request: SessionRequest, code: string) {
    const ready = await this.sessions.withLease(request, async () => {
      const flow = flowOf(request, 'onboarding');
      const context = this.onboardingProof(flow);
      const proof = await this.abuse.verifyChallenge({ ...context, code });
      const result = await this.auth.registerFromProvider(
        flow.draft!,
        flow.identity,
        { ...context, challengeId: proof.challengeId },
      );
      return this.setReady(request, flow, result);
    });
    return this.finishReady(request, ready);
  }

  async requestLoginCode(
    request: SessionRequest,
    input: EmailLoginRequest,
    ip: string,
  ) {
    const email = normalizeAuthEmail(input.email);
    const flow = await this.sessions.withLease(request, async () => {
      if (request.session.principal)
        throw new ConflictException('Сначала выйдите из аккаунта');
      const previous = request.session.authFlow;
      if (
        previous?.kind !== 'email-login' ||
        previous.email !== email ||
        previous.expiresAt <= Date.now()
      ) {
        request.session.authFlow = {
          kind: 'email-login',
          email,
          ...newFlowContext(),
        };
      }
      return flowOf(request, 'email-login');
    });
    this.sessions.finishLeasedMailResponse(request);
    const state = await this.abuse.issueChallenge({
      ...this.loginProof(flow),
      idempotencyKey: input.idempotencyKey,
      turnstileToken: input.turnstileToken,
      ip,
    });
    return {
      ok: true as const,
      serverNow: state.serverNow.toISOString(),
      resendAvailableAt: (
        state.resendAvailableAt ?? state.serverNow
      ).toISOString(),
    };
  }

  private loginProof(flow: LoginCodeFlow) {
    return {
      purpose: 'LOGIN_EMAIL' as const,
      email: flow.email,
      flowBindingHash: flow.bindingHash,
    };
  }

  async loginCodeState(request: SessionRequest) {
    const flow = await this.sessions.withLease(request, async () =>
      flowOf(request, 'email-login'),
    );
    const state = await this.abuse.readChallengeState(this.loginProof(flow));
    return {
      email: flow.email,
      serverNow: state.serverNow.toISOString(),
      resendAvailableAt: state.resendAvailableAt?.toISOString() ?? null,
      codeExpiresAt: state.codeExpiresAt?.toISOString() ?? null,
      pausedUntil: state.pausedUntil?.toISOString() ?? null,
    };
  }

  async verifyLogin(request: SessionRequest, code: string) {
    const ready = await this.sessions.withLease(request, async () => {
      if (request.session.principal)
        throw new UnauthorizedException('Authentication context changed');
      const current = request.session.authFlow;
      if (current?.kind === 'ready' && current.source === 'email-login') {
        // A prior proof was consumed and its ready state was durably stored.
        // Only this browser's session may finish that login; the raw code is not replayed.
        return flowOf(request, 'ready');
      }
      const flow = flowOf(request, 'email-login');
      const context = this.loginProof(flow);
      const proof = await this.abuse.verifyChallenge({ ...context, code });
      const user = await this.prisma.$transaction(async (tx) => {
        const consumed = await this.abuse.consumeVerifiedChallenge(tx, {
          ...context,
          challengeId: proof.challengeId,
        });
        if (!consumed.userId || consumed.email !== flow.email)
          throw new UnauthorizedException('Invalid credentials');
        const row = await tx.user.findUnique({
          where: { id: consumed.userId },
          select: {
            id: true,
            status: true,
            sessionVersion: true,
            emailVerifiedAt: true,
            email: true,
          },
        });
        if (
          !row ||
          row.status !== 'ACTIVE' ||
          !row.emailVerifiedAt ||
          row.email !== flow.email
        )
          throw new UnauthorizedException('Invalid credentials');
        return row;
      });
      const result: ReadyFlow = {
        kind: 'ready',
        source: 'email-login',
        bindingHash: flow.bindingHash,
        expiresAt: flow.expiresAt,
        userId: user.id,
        version: user.sessionVersion,
        returnPath: '/',
      };
      request.session.authFlow = result;
      return result;
    });
    const authenticated = await this.finishReady(request, ready);
    return { user: authenticated.user };
  }

  private async setReady(
    request: SessionRequest,
    flow: OnboardingFlow,
    result: AuthSessionResult,
  ): Promise<ReadyFlow> {
    const ready: ReadyFlow = {
      kind: 'ready',
      source: 'provider',
      bindingHash: flow.bindingHash,
      expiresAt: flow.expiresAt,
      userId: result.user.id,
      version: result.sessionVersion,
      provider: flow.identity.provider,
      returnPath: flow.returnPath,
    };
    request.session.authFlow = ready;
    return ready;
  }

  private async finishReady(request: SessionRequest, ready: ReadyFlow) {
    const result = await this.auth.currentSession(ready.userId, ready.version);
    await this.sessions.login(
      request,
      ready.userId,
      ready.version,
      ready.bindingHash,
    );
    return {
      next: 'authenticated' as const,
      user: result.user,
      returnPath: ready.returnPath,
    };
  }

  async connections(request: SessionRequest) {
    await this.sessions.authenticate(request);
    return {
      connections: await this.prisma.externalIdentity.findMany({
        where: { userId: request.auth!.sub },
        select: { provider: true },
      }),
    };
  }

  async cancel(request: SessionRequest): Promise<void> {
    await this.sessions.withLease(request, async () => {
      if (request.session.principal) await this.sessions.authenticate(request);
      const flow = request.session.authFlow;
      if (flow?.kind === 'provider')
        await this.prisma.authChallenge.deleteMany({
          where: { id: flow.challengeId, flowBindingHash: flow.bindingHash },
        });
      delete request.session.authFlow;
    });
  }
}
