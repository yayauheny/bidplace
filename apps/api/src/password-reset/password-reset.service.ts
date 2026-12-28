import { createHash } from 'node:crypto';
import { ApiErrorCode } from '@bidplace/contracts';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  AUTH_HTTP_GUARDS,
  AuthAbuseService,
  resolveClientIp,
  type ClientIpRequest,
  RateLimitService,
} from '../antifraud';

import { PasswordHasherService } from '../auth/password-hasher.service';
import { SERVER_ENV, type ServerEnv } from '../core/config';
import { PrismaService, runTradeMutation } from '../core/database';
import { AppException } from '../core/errors';
export type PasswordResetRequestContext = ClientIpRequest & {
  turnstileToken: string;
  idempotencyKey: string;
};
const invalid = () =>
  new AppException({
    status: HttpStatus.BAD_REQUEST,
    code: ApiErrorCode.PASSWORD_RESET_INVALID,
    message: 'Password reset link is invalid or expired',
  });
@Injectable()
export class PasswordResetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwordHasher: PasswordHasherService,
    @Inject(SERVER_ENV) private readonly env: ServerEnv,
    private readonly abuse: AuthAbuseService,
    private readonly rate: RateLimitService,
  ) {}
  async requestReset(
    email: string,
    context: PasswordResetRequestContext,
  ): Promise<void> {
    const ip = resolveClientIp(context, this.env.TRUST_PROXY);
    if (
      !(await this.rate.consume(
        'password-reset:request:ip',
        createHash('sha256').update(ip).digest('hex'),
        AUTH_HTTP_GUARDS.proofRequest.limit,
        AUTH_HTTP_GUARDS.proofRequest.windowMs,
      ))
    )
      return;
    await this.abuse.issueChallenge({
      purpose: 'RESET_PASSWORD',
      email: email.trim().toLowerCase(),
      turnstileToken: context.turnstileToken,
      idempotencyKey: context.idempotencyKey,
      ip,
    });
  }
  async resetPassword(
    token: string,
    password: string,
    context?: ClientIpRequest,
  ): Promise<void> {
    const ip = resolveClientIp(context, this.env.TRUST_PROXY);
    if (
      !(await this.rate.consume(
        'password-reset:reset:ip',
        createHash('sha256').update(ip).digest('hex'),
        AUTH_HTTP_GUARDS.passwordLogin.limit,
        AUTH_HTTP_GUARDS.passwordLogin.windowMs,
      ))
    )
      throw new AppException({
        status: HttpStatus.TOO_MANY_REQUESTS,
        code: ApiErrorCode.RATE_LIMITED,
        message: 'Too many requests',
      });
    const raw = token.trim();
    if (!/^[a-f0-9]{64}$/.test(raw)) throw invalid();
    await this.abuse.assertPasswordResetToken(raw);
    const passwordHash = await this.passwordHasher.hash(password);
    await runTradeMutation(this.prisma, async (tx) => {
      const proof = await this.abuse.consumePasswordReset(tx, raw);
      const user = await tx.user.findUnique({
        where: { id: proof.userId },
        select: { id: true, status: true, email: true },
      });
      if (!user || user.status !== 'ACTIVE' || user.email !== proof.email)
        throw invalid();
      await this.abuse.revokeAccountChallenges(tx, user.id);
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, sessionVersion: { increment: 1 } },
      });
    });
  }
}
