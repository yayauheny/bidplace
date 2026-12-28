import { createHash } from 'node:crypto';
import { ApiErrorCode, type AuthPrincipal } from '@bidplace/contracts';
import {
  ConflictException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import {
  AUTH_HTTP_GUARDS,
  AuthAbuseService,
  resolveClientIp,
  type ClientIpRequest,
  RateLimitService,
  lockAuthAbuse,
} from '../antifraud';

import { SERVER_ENV, type ServerEnv } from '../core/config';
import {
  PrismaService,
  isPrismaUniqueConstraintError,
  runTradeMutation,
} from '../core/database';
import { AppException } from '../core/errors';

export type OtpVerifyContext = ClientIpRequest & {
  sessionID: string;
  idempotencyKey: string;
};
export type OtpRequestContext = OtpVerifyContext & { turnstileToken: string };

@Injectable()
export class OtpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abuse: AuthAbuseService,
    private readonly rate: RateLimitService,
    @Inject(SERVER_ENV) private readonly env: ServerEnv,
  ) {}

  private async account(
    auth: AuthPrincipal,
    db: Pick<PrismaService, 'user'> = this.prisma,
  ) {
    const user = await db.user.findUnique({
      where: { id: auth.sub },
      select: {
        id: true,
        email: true,
        status: true,
        sessionVersion: true,
        emailVerifiedAt: true,
      },
    });
    if (
      !user ||
      user.status !== 'ACTIVE' ||
      user.sessionVersion !== auth.sessionVersion
    )
      throw new UnauthorizedException('Session revoked');
    return user;
  }
  private context(user: { id: string; email: string }, sessionID: string) {
    return {
      purpose: 'VERIFY_EMAIL' as const,
      userId: user.id,
      email: user.email,
      flowBindingHash: createHash('sha256').update(sessionID).digest('hex'),
    };
  }
  private async limit(
    scope: string,
    ip: string,
    cap: { limit: number; windowMs: number },
  ) {
    if (
      !(await this.rate.consume(
        scope,
        createHash('sha256').update(ip).digest('hex'),
        cap.limit,
        cap.windowMs,
      ))
    )
      throw new AppException({
        status: HttpStatus.TOO_MANY_REQUESTS,
        code: ApiErrorCode.RATE_LIMITED,
        message: 'Too many requests',
      });
  }
  async request(auth: AuthPrincipal, context: OtpRequestContext) {
    const user = await this.account(auth);
    if (user.emailVerifiedAt) return { delivery: 'already_verified' as const };
    const ip = resolveClientIp(context, this.env.TRUST_PROXY);
    await this.limit('email-otp:request:ip', ip, AUTH_HTTP_GUARDS.proofRequest);
    const state = await this.abuse.issueChallenge({
      ...this.context(user, context.sessionID),
      expectedSessionVersion: user.sessionVersion,
      idempotencyKey: context.idempotencyKey,
      turnstileToken: context.turnstileToken,
      ip,
    });
    if (state.delivery === 'none' || state.delivery === 'rejected')
      throw new AppException({
        status: HttpStatus.SERVICE_UNAVAILABLE,
        code: ApiErrorCode.MAIL_REJECTED,
        message: 'Email could not be sent',
      });
    return { delivery: state.delivery };
  }
  async verify(
    auth: AuthPrincipal,
    code: string,
    context: OtpVerifyContext,
  ): Promise<void> {
    const user = await this.account(auth);
    if (user.emailVerifiedAt) return;
    await this.limit(
      'email-otp:verify:ip',
      resolveClientIp(context, this.env.TRUST_PROXY),
      AUTH_HTTP_GUARDS.proofVerify,
    );
    const binding = this.context(user, context.sessionID);
    const proof = await this.abuse.verifyChallenge({ ...binding, code });
    await runTradeMutation(this.prisma, async (tx) => {
      const current = await this.account(auth, tx);
      if (current.email !== user.email)
        throw new UnauthorizedException('Email changed');
      if (current.emailVerifiedAt) return;
      await this.abuse.consumeVerifiedChallenge(tx, {
        ...binding,
        challengeId: proof.challengeId,
      });
      await tx.user.update({
        where: { id: user.id },
        data: { emailVerifiedAt: new Date() },
      });
    });
  }
  async state(auth: AuthPrincipal, sessionID: string) {
    const user = await this.account(auth);
    const state = await this.abuse.readChallengeState(
      this.context(user, sessionID),
    );
    const iso = (value: Date | null) => value?.toISOString() ?? null;
    return {
      serverNow: state.serverNow.toISOString(),
      email: user.email,
      verified: user.emailVerifiedAt !== null,
      sendStatus:
        state.delivery === 'already_verified' ? 'none' : state.delivery,
      codeExpiresAt: iso(state.codeExpiresAt),
      resendAvailableAt: iso(state.resendAvailableAt),
      pausedUntil: iso(state.pausedUntil),
      quotaResetsAt: iso(state.quotaResetsAt),
    };
  }
  async changeAddress(auth: AuthPrincipal, email: string): Promise<void> {
    const normalized = email.trim().toLowerCase();
    this.abuse.assertRegistrationEmail(normalized);
    try {
      await runTradeMutation(this.prisma, async (tx) => {
        await lockAuthAbuse(tx);
        const user = await this.account(auth, tx);
        if (user.emailVerifiedAt)
          throw new ConflictException('Verified email cannot be changed here');
        if (user.email === normalized) return;
        await tx.user.update({
          where: { id: user.id },
          data: { email: normalized },
        });
        await this.abuse.revokeAccountChallenges(tx, user.id);
      });
    } catch (error) {
      if (isPrismaUniqueConstraintError(error))
        throw new ConflictException('Email already in use');
      throw error;
    }
  }
}
