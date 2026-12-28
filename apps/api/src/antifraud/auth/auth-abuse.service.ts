import { createHash } from 'node:crypto';
import { ApiErrorCode } from '@bidplace/contracts';
import type { Prisma } from '@bidplace/database';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { SERVER_ENV, type ServerEnv, resolveCorsOrigin } from '../../core/config';
import { AppException } from '../../core/errors';
import { MailTransport, type MailMessage } from '../../core/mail';
import { safeFailureLocation } from '../../core/request-context/safe-request-log';
import { buildPasswordResetLink } from '../../password-reset/password-reset-link';
import { AuthAbuseStore, type ChallengeContext, type ChallengeState, type LoginDecision, type LoginTurnstile, type ReserveResult, neutralMail, normalizedChallenge } from './auth-abuse.store';
import { DisposableEmailList } from './disposable-email';
import { classifyMailFailure } from './mail-outcome';
import { TurnstileVerifier, turnstileValidationId } from './turnstile-verifier';

export type { MailDelivery } from './auth-abuse.store';
const IDEMPOTENCY_KEY = /^[A-Za-z0-9:_-]{8,80}$/;

type IssueInput = ChallengeContext & {
  idempotencyKey: string;
  turnstileToken: string;
  ip: string;
  /** Required for authenticated VERIFY_EMAIL issuance, captured from the current server session. */
  expectedSessionVersion?: number;
  /** Server-selected onboarding action; never accept it from the request body. */
  turnstileAction?: 'register' | 'email_verification';
};

function abuseError(status: number, code: (typeof ApiErrorCode)[keyof typeof ApiErrorCode], message: string, details?: Record<string, string>): AppException {
  return new AppException({ status, code, message, details });
}

@Injectable()
export class AuthAbuseService {
  private readonly logger = new Logger(AuthAbuseService.name);

  constructor(
    private readonly store: AuthAbuseStore,
    @Inject(MailTransport) private readonly mail: Pick<MailTransport, 'send'>,
    @Inject(TurnstileVerifier) private readonly turnstile: Pick<TurnstileVerifier, 'verify'>,
    private readonly disposable: DisposableEmailList,
    @Inject(SERVER_ENV) private readonly env: ServerEnv,
  ) {}

  isDisposable(email: string): boolean { return this.disposable.contains(email); }

  assertRegistrationEmail(email: string): void {
    if (this.isDisposable(email)) throw abuseError(HttpStatus.BAD_REQUEST, ApiErrorCode.DISPOSABLE_EMAIL, 'Disposable email domains cannot be registered');
  }

  async assertRegistration(input: { email: string; turnstileToken: string; ip: string }): Promise<void> {
    await this.verifyRequired('register', input.turnstileToken, input.ip);
    this.assertRegistrationEmail(input.email);
  }

  async assessLogin(input: {
    email: string;
    ip: string;
    passwordAccepted: boolean | (() => Promise<boolean>);
    turnstileToken?: string | undefined;
  }): Promise<LoginDecision> {
    let turnstile: LoginTurnstile = 'unchecked';
    const evaluate = async (passwordAccepted: boolean | undefined): Promise<LoginDecision> => {
      const attempt = { email: input.email, ip: input.ip, passwordAccepted };
      const preliminary = await this.store.evaluateLogin({ ...attempt, turnstile });
      if (preliminary.outcome !== 'challenge') return preliminary;
      if (!input.turnstileToken) return { outcome: 'turnstile_required' };
      const decision = await this.turnstile.verify({ token: input.turnstileToken, action: 'login', remoteIp: input.ip });
      turnstile = decision.outcome;
      return this.store.evaluateLogin({ ...attempt, turnstile });
    };
    if (typeof input.passwordAccepted === 'boolean') return evaluate(input.passwordAccepted);
    const admission = await evaluate(undefined);
    if (admission.outcome !== 'ready') return admission;
    // Argon2 and Turnstile never run under the DB lock. Recheck counters after hashing.
    return evaluate(await input.passwordAccepted());
  }

  async issueChallenge(input: IssueInput): Promise<ChallengeState> {
    const context = normalizedChallenge(input);
    if (!IDEMPOTENCY_KEY.test(input.idempotencyKey)) throw abuseError(HttpStatus.BAD_REQUEST, ApiErrorCode.IDEMPOTENCY_KEY_REQUIRED, 'Idempotency-Key is required');
    const previous = await this.store.replay({ ...context, idempotencyKey: input.idempotencyKey });
    if (previous) return this.resolveReservation(context, previous);
    if (context.purpose === 'REGISTER_EMAIL') this.assertRegistrationEmail(context.email);
    const action = context.purpose === 'REGISTER_EMAIL' ? (input.turnstileAction ?? 'register') :
      context.purpose === 'VERIFY_EMAIL' ? 'email_verification' : context.purpose === 'LOGIN_EMAIL' ? 'email_login' : 'password_reset';
    const contentHash = createHash('sha256').update(JSON.stringify(context)).digest('hex');
    await this.verifyRequired(action, input.turnstileToken, input.ip, { operationKey: input.idempotencyKey, contentHash });
    const reserved = await this.store.reserve({ ...context, idempotencyKey: input.idempotencyKey, ip: input.ip, expectedSessionVersion: input.expectedSessionVersion });
    if (reserved.kind !== 'reserved' || !reserved.rawSecret || !reserved.state.challengeId) return this.resolveReservation(context, reserved);
    const id = reserved.state.challengeId;
    let outcome: 'accepted' | 'unknown' | 'rejected' = 'accepted';
    try {
      await this.mail.send(this.message(context, reserved.rawSecret));
    } catch (error) {
      outcome = classifyMailFailure(error);
      const location = safeFailureLocation(error);
      this.logger.error(location ? `Auth mail outcome=${outcome} at=${location}` : `Auth mail outcome=${outcome}`);
    }
    // Record transport outcome after the external call. A crash leaves UNKNOWN; replay never sends again.
    await this.store.completeMail(id, outcome);
    const state = { ...reserved.state, delivery: neutralMail(context.purpose) ? 'unknown' as const : outcome };
    return this.resolveReservation(context, { kind: 'replay', state });
  }

  private message(context: ChallengeContext, secret: string): MailMessage {
    if (context.purpose === 'RESET_PASSWORD') {
      const base = this.env.PASSWORD_RESET_URL_BASE ?? resolveCorsOrigin(this.env);
      if (!base) throw new Error('Password reset URL base is not configured');
      return { to: context.email, subject: 'bidplace password reset', text: `Reset your bidplace password using this link: ${buildPasswordResetLink(base, secret)}` };
    }
    return context.purpose === 'LOGIN_EMAIL'
      ? { to: context.email, subject: 'Код для входа в bidplace', text: `Код для входа в bidplace: ${secret}. Если вы не запрашивали вход, никому не сообщайте этот код.` }
      : { to: context.email, subject: 'Код подтверждения почты bidplace', text: `Код подтверждения почты bidplace: ${secret}. Если вы не запрашивали код, проигнорируйте письмо.` };
  }

  private resolveReservation(context: ChallengeContext, result: ReserveResult): ChallengeState {
    if (result.kind === 'conflict') throw abuseError(HttpStatus.CONFLICT, ApiErrorCode.IDEMPOTENCY_CONFLICT, 'Idempotency key does not match request');
    if (result.kind === 'missing') throw abuseError(HttpStatus.FORBIDDEN, ApiErrorCode.FORBIDDEN, 'User is not available');
    if (result.kind === 'cooldown' || result.kind === 'quota' || result.kind === 'budget') {
      if (neutralMail(context.purpose)) return { ...result.state, delivery: 'unknown', resendAvailableAt: result.retryAt };
      const code = result.kind === 'cooldown' ? ApiErrorCode.MAIL_COOLDOWN : result.kind === 'quota' ? ApiErrorCode.MAIL_QUOTA : ApiErrorCode.MAIL_BUDGET;
      throw abuseError(HttpStatus.TOO_MANY_REQUESTS, code, 'Email request is limited', { retryAt: result.retryAt.toISOString() });
    }
    if (result.state.delivery === 'rejected') throw abuseError(HttpStatus.SERVICE_UNAVAILABLE, ApiErrorCode.MAIL_REJECTED, 'Email was rejected by the mail server');
    return result.state;
  }

  readChallengeState(context: ChallengeContext): Promise<ChallengeState> {
    return this.store.readChallenge(context);
  }

  async verifyChallenge(input: ChallengeContext & { code: string }) {
    const result = await this.store.verify(input);
    if (result.outcome === 'verified') return result.proof;
    if (result.outcome === 'paused') throw abuseError(HttpStatus.TOO_MANY_REQUESTS, ApiErrorCode.OTP_PAUSED, 'OTP retry pause is active', { pausedUntil: result.pausedUntil.toISOString() });
    if (result.outcome === 'expired') throw abuseError(HttpStatus.FORBIDDEN, ApiErrorCode.OTP_EXPIRED, 'OTP has expired');
    throw abuseError(HttpStatus.FORBIDDEN, ApiErrorCode.OTP_INVALID, 'OTP is invalid', result.retryAt ? { pausedUntil: result.retryAt.toISOString() } : undefined);
  }

  async assertVerifiedChallenge(input: ChallengeContext & { challengeId: string }): Promise<void> {
    if (!await this.store.assertVerified(input)) throw this.invalidProof();
  }

  async consumeVerifiedChallenge(tx: Prisma.TransactionClient, input: ChallengeContext & { challengeId: string }) {
    const proof = await this.store.consumeVerified(tx, input);
    if (!proof) throw this.invalidProof();
    return proof;
  }

  async assertPasswordResetToken(token: string): Promise<void> {
    if (!await this.store.assertPasswordReset(token)) throw this.invalidReset();
  }

  async consumePasswordReset(tx: Prisma.TransactionClient, token: string): Promise<{ userId: string; email: string }> {
    const proof = await this.store.consumePasswordReset(tx, token);
    if (!proof) throw this.invalidReset();
    return proof;
  }

  revokeAccountChallenges(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    return this.store.revokeAccountChallenges(tx, userId);
  }

  private invalidProof() { return abuseError(HttpStatus.FORBIDDEN, ApiErrorCode.OTP_INVALID, 'OTP is invalid'); }
  private invalidReset() { return abuseError(HttpStatus.BAD_REQUEST, ApiErrorCode.PASSWORD_RESET_INVALID, 'Password reset token is invalid or expired'); }

  async verifySignal(action: string, token: string | null | undefined, ip: string): Promise<'passed' | 'failed' | 'missing'> {
    if (!token) return 'missing';
    try {
      const result = await this.turnstile.verify({ token, action, remoteIp: ip });
      return result.outcome === 'accepted' ? 'passed' : 'failed';
    } catch { return 'failed'; }
  }

  async verifyRequired(action: string, token: string, ip: string, validation?: { operationKey: string; contentHash: string }): Promise<void> {
    if (!token) throw abuseError(HttpStatus.FORBIDDEN, ApiErrorCode.TURNSTILE_REQUIRED, 'Turnstile token is required');
    const decision = await this.turnstile.verify({ token, action, remoteIp: ip, ...(validation ? { idempotencyKey: turnstileValidationId({ action, operationKey: validation.operationKey, contentHash: validation.contentHash, proof: token }) } : {}) });
    if (decision.outcome === 'unavailable') throw abuseError(HttpStatus.SERVICE_UNAVAILABLE, ApiErrorCode.TURNSTILE_UNAVAILABLE, 'Turnstile verification is unavailable');
    if (decision.outcome === 'rejected') throw abuseError(HttpStatus.FORBIDDEN, ApiErrorCode.TURNSTILE_FAILED, 'Turnstile verification failed');
  }
}
