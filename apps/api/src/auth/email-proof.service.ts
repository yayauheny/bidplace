import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  RegisterRequest,
  RegistrationEmailRequest,
} from '@bidplace/contracts';
import { AuthAbuseService } from '../antifraud';
import { AuthService, normalizeAuthEmail } from './auth.service';
import { newFlowContext, type RegistrationFlow } from './auth-flow-state';
import { SessionService, type SessionRequest } from './session.service';

@Injectable()
export class EmailProofService {
  constructor(
    private readonly abuse: AuthAbuseService,
    private readonly sessions: SessionService,
    private readonly auth: AuthService,
  ) {}

  private registration(
    request: SessionRequest,
    email?: string,
  ): RegistrationFlow {
    const flow = request.session.authFlow;
    if (
      request.session.principal ||
      flow?.kind !== 'registration' ||
      flow.expiresAt <= Date.now() ||
      (email !== undefined && flow.email !== normalizeAuthEmail(email))
    )
      throw new UnauthorizedException('Email proof required');
    return flow;
  }

  async requestRegistration(
    request: SessionRequest,
    input: RegistrationEmailRequest,
    ip: string,
  ) {
    const email = normalizeAuthEmail(input.email);
    const flow = await this.sessions.withLease(request, async () => {
      if (request.session.principal)
        throw new ConflictException('Sign out before registration');
      const previous = request.session.authFlow;
      if (
        previous?.kind !== 'registration' ||
        previous.email !== email ||
        previous.expiresAt <= Date.now()
      ) {
        request.session.authFlow = {
          kind: 'registration',
          email,
          ...newFlowContext(),
        };
      }
      return this.registration(request, email);
    });
    this.sessions.finishLeasedMailResponse(request);
    const result = await this.abuse.issueChallenge({
      purpose: 'REGISTER_EMAIL',
      email,
      flowBindingHash: flow.bindingHash,
      idempotencyKey: input.idempotencyKey,
      turnstileToken: input.turnstileToken,
      ip,
    });
    return {
      ok: true as const,
      serverNow: result.serverNow.toISOString(),
      resendAvailableAt: (
        result.resendAvailableAt ?? result.serverNow
      ).toISOString(),
    };
  }

  async verify(request: SessionRequest, code: string): Promise<void> {
    await this.sessions.withLease(request, async () => {
      const flow = this.registration(request);
      await this.abuse.verifyChallenge({
        purpose: 'REGISTER_EMAIL',
        email: flow.email,
        flowBindingHash: flow.bindingHash,
        code,
      });
    });
  }

  async register(request: SessionRequest, input: RegisterRequest) {
    const { result, binding } = await this.sessions.withLease(
      request,
      async () => {
        const flow = this.registration(request, input.email);
        const context = {
          purpose: 'REGISTER_EMAIL' as const,
          email: flow.email,
          flowBindingHash: flow.bindingHash,
        };
        const state = await this.abuse.readChallengeState(context);
        if (!state.challengeId || !state.verifiedAt)
          throw new UnauthorizedException('Email proof required');
        const result = await this.auth.register(input, {
          ...context,
          challengeId: state.challengeId,
        });
        request.session.authFlow = {
          kind: 'ready',
          source: 'registration',
          bindingHash: flow.bindingHash,
          expiresAt: flow.expiresAt,
          userId: result.user.id,
          version: result.sessionVersion,
          returnPath: '/',
        };
        return { result, binding: flow.bindingHash };
      },
    );
    await this.sessions.login(
      request,
      result.user.id,
      result.sessionVersion,
      binding,
    );
    return result;
  }
}
