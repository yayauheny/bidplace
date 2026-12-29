import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { AuthChallenge, Prisma } from '@bidplace/database';
import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { SERVER_ENV, type ServerEnv } from '../../core/config';
import { PrismaService } from '../../core/database';
import { dbNow } from '../../core/time';
import { TickService } from '../../core/tick/tick.service';
import { RateLimitService, type CounterWindow } from '../rate-limit/rate-limit.service';
import { after, authAbuseConfig, type AuthAbuseConfig, DAY_MS, delayAfter, HOUR_MS, normalizeEmail, RESET_TOKEN_TTL_MS, utcDayEnd, utcMonthEnd } from './auth-abuse.policy';

export type EmailChallengePurpose = 'REGISTER_EMAIL' | 'LOGIN_EMAIL' | 'VERIFY_EMAIL' | 'RESET_PASSWORD';
export type ChallengeContext = { purpose: EmailChallengePurpose; email: string; userId?: string | null; flowBindingHash?: string | null };
export type MailDelivery = 'accepted' | 'unknown' | 'already_verified' | 'rejected' | 'none';
export type ChallengeState = {
  challengeId: string | null;
  serverNow: Date;
  resendAvailableAt: Date | null;
  codeExpiresAt: Date | null;
  verifiedAt: Date | null;
  pausedUntil: Date | null;
  quotaResetsAt: Date | null;
  delivery: MailDelivery;
};
export type ChallengeProof = { challengeId: string; userId: string | null; email: string; verifiedAt: Date };
export type ReserveResult =
  | { kind: 'reserved'; state: ChallengeState; rawSecret: string | null }
  | { kind: 'replay' | 'already_verified'; state: ChallengeState }
  | { kind: 'cooldown' | 'quota' | 'budget'; state: ChallengeState; retryAt: Date }
  | { kind: 'conflict' }
  | { kind: 'missing' };
export type VerifyDecision = { outcome: 'verified'; proof: ChallengeProof } | { outcome: 'invalid'; retryAt?: Date | undefined } | { outcome: 'expired' } | { outcome: 'paused'; pausedUntil: Date };
export type LoginTurnstile = 'unchecked' | 'accepted' | 'rejected' | 'unavailable';
export type LoginDecision =
  | { outcome: 'ready' | 'accepted' | 'invalid' | 'challenge' | 'turnstile_required' | 'turnstile_rejected' | 'turnstile_unavailable' }
  | { outcome: 'paused'; pausedUntil: Date };

type Tx = Prisma.TransactionClient;
type ScopeWindow = { scope: string; subjectKey: string; window: CounterWindow };
const AUTH_LOCK = 'bidplace:mvp:auth-abuse:v1';
const CHALLENGE_RETENTION_MS = 2 * DAY_MS;

/** Acquire before any user/challenge row locks. Never hold it around external I/O. */
export async function lockAuthAbuse(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${AUTH_LOCK}, 0))`;
}

export function normalizedChallenge(input: ChallengeContext): Required<ChallengeContext> {
  const email = normalizeEmail(input.email);
  const flowBindingHash = input.flowBindingHash ?? null;
  const userId = input.userId ?? null;
  if (!email || email.length > 255 || (input.purpose !== 'RESET_PASSWORD' && !/^[0-9a-f]{64}$/.test(flowBindingHash ?? '')) || (input.purpose === 'VERIFY_EMAIL' && !userId)) {
    throw new RangeError('Invalid auth challenge context');
  }
  return { purpose: input.purpose, email, userId, flowBindingHash };
}

export function neutralMail(purpose: EmailChallengePurpose): boolean {
  return purpose === 'LOGIN_EMAIL' || purpose === 'RESET_PASSWORD';
}

@Injectable()
export class AuthAbuseStore implements OnModuleInit {
  private readonly config: AuthAbuseConfig;
  private readonly logger = new Logger(AuthAbuseStore.name);
  constructor(private readonly prisma: PrismaService, private readonly limits: RateLimitService, @Inject(SERVER_ENV) private readonly env: ServerEnv, private readonly tick: TickService) {
    this.config = authAbuseConfig(env);
  }

  onModuleInit(): void {
    this.tick.register({ name: 'auth-challenge-cleanup', run: async (now, budget) => {
      if (Date.now() >= budget.deadline) return 0;
      return this.prisma.$executeRaw`
        DELETE FROM auth_challenges WHERE id IN (
          SELECT id FROM auth_challenges WHERE expires_at < ${after(now, -CHALLENGE_RETENTION_MS)}
          ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED
        )
      `;
    } });
  }

  private digest(parts: readonly (string | null)[]): string {
    return createHmac('sha256', this.env.OTP_HASH_SECRET).update(JSON.stringify(parts)).digest('hex');
  }
  private proofHash(row: Pick<AuthChallenge, 'id' | 'purpose' | 'email' | 'userId' | 'flowBindingHash'>, code: string): string {
    return row.purpose === 'RESET_PASSWORD'
      ? this.digest(['reset-token:v1', code])
      : this.digest(['email-proof:v1', row.id, row.purpose, row.email, row.userId, row.flowBindingHash, code]);
  }
  private where(context: Required<ChallengeContext>): Prisma.AuthChallengeWhereInput {
    return { purpose: context.purpose, email: context.email, flowBindingHash: context.flowBindingHash, ...(context.userId ? { userId: context.userId } : {}) };
  }
  private sameContext(row: AuthChallenge, context: Required<ChallengeContext>): boolean {
    return row.purpose === context.purpose && row.email === context.email && row.flowBindingHash === context.flowBindingHash && (context.userId === null || context.userId === row.userId);
  }
  private latest(tx: Tx, context: Required<ChallengeContext>) {
    return tx.authChallenge.findFirst({ where: this.where(context), orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  }
  private latestIssuance(tx: Tx, context: Required<ChallengeContext>) {
    // Admission survives a new browser session or email correction; proof lookup stays flow-bound.
    return tx.authChallenge.findFirst({
      where: {
        purpose: context.purpose,
        ...(context.purpose === 'VERIFY_EMAIL' && context.userId ? { userId: context.userId } : { email: context.email }),
        lastSentAt: { not: null },
      },
      orderBy: [{ lastSentAt: 'desc' }, { id: 'desc' }],
    });
  }
  private async scope(tx: Tx, scope: string, subject: string, now: Date, expiresAt: Date): Promise<ScopeWindow> {
    const subjectKey = this.digest(['counter:v1', scope, subject]);
    const window = await this.limits.readWindow(tx, scope, subjectKey, now, expiresAt);
    return { scope, subjectKey, window };
  }
  private save(tx: Tx, state: ScopeWindow): Promise<void> {
    return this.limits.saveWindow(tx, state.scope, state.subjectKey, state.window);
  }
  private otpScope(tx: Tx, context: Required<ChallengeContext>, now: Date): Promise<ScopeWindow> {
    return this.scope(tx, 'auth-otp-attempt', JSON.stringify([context.purpose, context.purpose === 'VERIFY_EMAIL' ? context.userId : context.email]), now, after(now, Math.max(this.config.otpTtlMs, this.config.otpPauseMs)));
  }
  private addressScope(tx: Tx, email: string, now: Date) {
    return this.scope(tx, 'auth-mail-address', email, now, after(now, DAY_MS));
  }
  private resendAt(row: AuthChallenge | null): Date | null {
    return row?.lastSentAt ? after(row.lastSentAt, delayAfter(row.sendCount, this.config.mailResendDelaysMs)) : null;
  }
  private async state(tx: Tx, context: Required<ChallengeContext>, now: Date, row: AuthChallenge | null): Promise<ChallengeState> {
    const [pause, address, issuance] = await Promise.all([this.otpScope(tx, context, now), this.addressScope(tx, context.email, now), this.latestIssuance(tx, context)]);
    const active = row && !row.consumedAt && row.expiresAt > now;
    const delivery: MailDelivery = !row ? 'none' : neutralMail(context.purpose) ? 'unknown' : row.deliveryStatus === 'ACCEPTED' ? 'accepted' : row.deliveryStatus === 'REJECTED' ? 'rejected' : 'unknown';
    return {
      challengeId: row?.id ?? null,
      serverNow: now,
      resendAvailableAt: this.resendAt(issuance),
      codeExpiresAt: active && (neutralMail(context.purpose) || row.deliveryStatus !== 'REJECTED') ? row.expiresAt : null,
      verifiedAt: active ? row.verifiedAt : null,
      pausedUntil: pause.window.blockedUntil && pause.window.blockedUntil > now ? pause.window.blockedUntil : null,
      quotaResetsAt: address.window.count >= this.config.mailAddressDailyLimit ? address.window.expiresAt : null,
      delivery,
    };
  }

  async readChallenge(input: ChallengeContext): Promise<ChallengeState> {
    const context = normalizedChallenge(input);
    return this.prisma.$transaction(async tx => {
      const now = await dbNow(tx);
      return this.state(tx, context, now, await this.latest(tx, context));
    });
  }

  async replay(input: ChallengeContext & { idempotencyKey: string }): Promise<ReserveResult | null> {
    const context = normalizedChallenge(input);
    return this.prisma.$transaction(async tx => {
      const row = await tx.authChallenge.findUnique({ where: { purpose_lastRequestKey: { purpose: context.purpose, lastRequestKey: input.idempotencyKey } } });
      if (!row) return null;
      if (!this.sameContext(row, context)) return { kind: 'conflict' };
      return { kind: 'replay', state: await this.state(tx, context, await dbNow(tx), row) };
    });
  }

  async reserve(input: ChallengeContext & { idempotencyKey: string; ip: string; expectedSessionVersion?: number | undefined }): Promise<ReserveResult> {
    const context = normalizedChallenge(input);
    return this.prisma.$transaction(async tx => {
      await lockAuthAbuse(tx);
      const now = await dbNow(tx);
      const keyed = await tx.authChallenge.findUnique({ where: { purpose_lastRequestKey: { purpose: context.purpose, lastRequestKey: input.idempotencyKey } } });
      if (keyed) return this.sameContext(keyed, context) ? { kind: 'replay', state: await this.state(tx, context, now, keyed) } : { kind: 'conflict' };
      const latest = await this.latest(tx, context);
      const issuance = await this.latestIssuance(tx, context);
      const state = await this.state(tx, context, now, latest);
      let ownerUserId: string | null = context.userId;
      let send = true;
      if (context.purpose !== 'REGISTER_EMAIL') {
        const user = await tx.user.findUnique({ where: context.userId ? { id: context.userId } : { email: context.email }, select: { id: true, email: true, status: true, emailVerifiedAt: true, sessionVersion: true } });
        const active = user?.status === 'ACTIVE' && user.email === context.email;
        if (context.purpose === 'VERIFY_EMAIL') {
          if (!active || user?.sessionVersion !== input.expectedSessionVersion) return { kind: 'missing' };
          if (user.emailVerifiedAt) return { kind: 'already_verified', state: { ...state, delivery: 'already_verified', verifiedAt: user.emailVerifiedAt } };
        }
        send = Boolean(active && (context.purpose !== 'LOGIN_EMAIL' || user.emailVerifiedAt));
        ownerUserId = send && user ? user.id : null;
      }
      if (state.verifiedAt && latest && !latest.consumedAt) return { kind: 'already_verified', state };
      if (state.resendAvailableAt && state.resendAvailableAt > now) return { kind: 'cooldown', state, retryAt: state.resendAvailableAt };
      const [address, ip, day, month] = await Promise.all([
        this.addressScope(tx, context.email, now),
        this.scope(tx, 'auth-mail-ip', input.ip, now, after(now, HOUR_MS)),
        this.scope(tx, 'auth-mail-day', 'global', now, utcDayEnd(now)),
        this.scope(tx, 'auth-mail-month', 'global', now, utcMonthEnd(now)),
      ]);
      const personal = [[address, this.config.mailAddressDailyLimit], [ip, this.config.mailIpHourlyLimit]] as const;
      const budgets = [[day, this.config.mailDailyBudget], [month, this.config.mailMonthlyBudget]] as const;
      for (const [windows, kind] of [[personal, 'quota'], [budgets, 'budget']] as const) {
        const blocked = windows.filter(([entry, limit]) => entry.window.count >= limit).map(([entry]) => entry.window.expiresAt);
        if (blocked.length) {
          const retryAt = new Date(Math.max(...blocked.map(date => date.getTime())));
          return { kind, state, retryAt };
        }
      }
      // Even suppressed login/recovery consumes address/IP admission, so state does not reveal account existence.
      for (const [entry] of personal) {
        entry.window.count += 1;
        await this.save(tx, entry);
      }
      if (send) {
        for (const [entry, limit] of budgets) {
          const alert = Math.ceil(limit * this.config.mailBudgetAlertPercent / 100);
          entry.window.count += 1;
          await this.save(tx, entry);
          if (entry.window.count === alert) this.logger.warn(`Auth mail budget warning scope=${entry.scope} count=${entry.window.count} limit=${limit}`);
        }
      }
      const id = randomUUID();
      const code = context.purpose === 'RESET_PASSWORD' ? randomBytes(32).toString('hex') : String(randomInt(0, 1_000_000)).padStart(6, '0');
      const proof = { id, purpose: context.purpose, email: context.email, userId: ownerUserId, flowBindingHash: context.flowBindingHash };
      // One immutable issuance row per key. A subsequent issuance replaces the active proof by recency.
      const row = await tx.authChallenge.create({ data: {
        ...proof, proofHash: this.proofHash(proof, code), createdAt: now,
        expiresAt: after(now, context.purpose === 'RESET_PASSWORD' ? RESET_TOKEN_TTL_MS : this.config.otpTtlMs),
        lastRequestKey: input.idempotencyKey, lastSentAt: now,
        sendCount: issuance && issuance.createdAt > after(now, -DAY_MS) ? issuance.sendCount + 1 : 1,
      } });
      return { kind: 'reserved', state: await this.state(tx, context, now, row), rawSecret: send ? code : null };
    });
  }

  async completeMail(id: string, outcome: 'accepted' | 'unknown' | 'rejected'): Promise<void> {
    if (outcome === 'unknown') return; // reservation already represents an unknown result after crash/timeout
    await this.prisma.authChallenge.updateMany({ where: { id, deliveryStatus: 'UNKNOWN' }, data: { deliveryStatus: outcome === 'accepted' ? 'ACCEPTED' : 'REJECTED' } });
  }

  private async ownerValid(tx: Tx, row: AuthChallenge): Promise<boolean> {
    if (row.purpose === 'REGISTER_EMAIL') return true;
    if (!row.userId) return false;
    const user = await tx.user.findUnique({ where: { id: row.userId }, select: { status: true, email: true, emailVerifiedAt: true } });
    return Boolean(user?.status === 'ACTIVE' && user.email === row.email && (row.purpose !== 'LOGIN_EMAIL' || user.emailVerifiedAt));
  }
  private equalHash(row: AuthChallenge, code: string): boolean {
    return timingSafeEqual(Buffer.from(row.proofHash, 'hex'), Buffer.from(this.proofHash(row, code), 'hex'));
  }
  private proof(row: AuthChallenge, verifiedAt: Date): ChallengeProof {
    return { challengeId: row.id, userId: row.userId, email: row.email!, verifiedAt };
  }
  async verify(input: ChallengeContext & { code: string }): Promise<VerifyDecision> {
    const context = normalizedChallenge(input);
    return this.prisma.$transaction(async tx => {
      await lockAuthAbuse(tx);
      const now = await dbNow(tx);
      const row = await this.latest(tx, context);
      if (!row || row.consumedAt || (row.deliveryStatus === 'REJECTED' && !neutralMail(context.purpose)) || context.purpose === 'RESET_PASSWORD') return { outcome: 'invalid' };
      if (row.expiresAt <= now) return { outcome: 'expired' };
      const valid = /^\d{6}$/.test(input.code) && this.equalHash(row, input.code) && row.deliveryStatus !== 'REJECTED' && await this.ownerValid(tx, row);
      if (valid && row.verifiedAt) return { outcome: 'verified', proof: this.proof(row, row.verifiedAt) };
      const counter = await this.otpScope(tx, context, now);
      const { window } = counter;
      if (window.blockedUntil && window.blockedUntil > now) return { outcome: 'paused', pausedUntil: window.blockedUntil };
      // A hard pause starts a new attempt cycle only after its deadline; a resend never resets it.
      if (window.count >= this.config.otpMaxAttempts) window.count = 0;
      if (valid) {
        await tx.authChallenge.update({ where: { id: row.id }, data: { verifiedAt: now } });
        window.count = 0; window.blockedUntil = null;
        await this.save(tx, counter);
        return { outcome: 'verified', proof: this.proof(row, now) };
      }
      await tx.authChallenge.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
      window.count += 1;
      const hard = window.count >= this.config.otpMaxAttempts;
      const delay = hard ? this.config.otpPauseMs : delayAfter(window.count, this.config.otpInputDelaysMs);
      window.blockedUntil = delay ? after(now, delay) : null;
      await this.save(tx, counter);
      return hard ? { outcome: 'paused', pausedUntil: window.blockedUntil! } : { outcome: 'invalid', retryAt: window.blockedUntil ?? undefined };
    });
  }

  private async verifiedProof(tx: Tx, input: ChallengeContext & { challengeId: string }): Promise<AuthChallenge | null> {
    const context = normalizedChallenge(input);
    const row = await this.latest(tx, context);
    const now = await dbNow(tx);
    return row && row.id === input.challengeId && row.verifiedAt && !row.consumedAt && row.expiresAt > now && row.deliveryStatus !== 'REJECTED' && await this.ownerValid(tx, row) ? row : null;
  }
  async assertVerified(input: ChallengeContext & { challengeId: string }): Promise<boolean> {
    return this.prisma.$transaction(async tx => Boolean(await this.verifiedProof(tx, input)));
  }
  async consumeVerified(tx: Tx, input: ChallengeContext & { challengeId: string }): Promise<ChallengeProof | null> {
    await lockAuthAbuse(tx);
    const row = await this.verifiedProof(tx, input);
    if (!row?.verifiedAt) return null;
    const now = await dbNow(tx);
    const changed = await tx.authChallenge.updateMany({ where: { id: row.id, consumedAt: null, expiresAt: { gt: now } }, data: { consumedAt: now } });
    return changed.count === 1 ? this.proof(row, row.verifiedAt) : null;
  }
  private async resetProof(tx: Tx, token: string): Promise<AuthChallenge | null> {
    if (!/^[0-9a-f]{64}$/.test(token)) return null;
    const row = await tx.authChallenge.findFirst({ where: { purpose: 'RESET_PASSWORD', proofHash: this.digest(['reset-token:v1', token]) } });
    const now = await dbNow(tx);
    if (!row || !row.userId || !row.email || row.expiresAt <= now || row.consumedAt || row.deliveryStatus === 'REJECTED' || !await this.ownerValid(tx, row)) return null;
    const latest = await this.latest(tx, normalizedChallenge({ purpose: 'RESET_PASSWORD', email: row.email, flowBindingHash: row.flowBindingHash }));
    return latest?.id === row.id ? row : null;
  }
  async assertPasswordReset(token: string): Promise<boolean> {
    return this.prisma.$transaction(async tx => Boolean(await this.resetProof(tx, token)));
  }
  async consumePasswordReset(tx: Tx, token: string): Promise<{ userId: string; email: string } | null> {
    await lockAuthAbuse(tx);
    const row = await this.resetProof(tx, token);
    if (!row?.userId || !row.email) return null;
    const now = await dbNow(tx);
    const changed = await tx.authChallenge.updateMany({ where: { id: row.id, consumedAt: null, expiresAt: { gt: now } }, data: { verifiedAt: now, consumedAt: now } });
    return changed.count === 1 ? { userId: row.userId, email: row.email } : null;
  }

  async revokeAccountChallenges(tx: Tx, userId: string): Promise<void> {
    await lockAuthAbuse(tx);
    // Clock corrections must not block emergency revocation. Keep evidence
    // monotonic per proof; PostgreSQL GREATEST ignores NULL verified_at.
    await tx.$executeRaw`
      UPDATE auth_challenges
      SET consumed_at = greatest(clock_timestamp(), created_at, verified_at)
      WHERE user_id = ${userId}::uuid AND consumed_at IS NULL
    `;
  }

  async evaluateLogin(input: { email: string; ip: string; passwordAccepted: boolean | undefined; turnstile: LoginTurnstile }): Promise<LoginDecision> {
    const email = normalizeEmail(input.email);
    return this.prisma.$transaction(async tx => {
      await lockAuthAbuse(tx);
      const now = await dbNow(tx);
      const [address, pair] = await Promise.all([
        this.scope(tx, 'auth-login-email', email, now, after(now, this.config.loginWindowMs)),
        this.scope(tx, 'auth-login-pair', JSON.stringify([email, input.ip]), now, after(now, this.config.loginWindowMs)),
      ]);
      if (pair.window.blockedUntil && pair.window.blockedUntil > now) return { outcome: 'paused', pausedUntil: pair.window.blockedUntil };
      if (pair.window.count >= this.config.loginPauseAfter) pair.window.count = 0;
      if (address.window.count >= this.config.loginTurnstileAfter) {
        if (input.turnstile === 'unchecked') return { outcome: 'challenge' };
        if (input.turnstile === 'unavailable') return { outcome: 'turnstile_unavailable' };
        if (input.turnstile === 'rejected') return { outcome: 'turnstile_rejected' };
      }
      // Preflight makes no admission-counter mutation; the post-hash check is authoritative.
      if (input.passwordAccepted === undefined) return { outcome: 'ready' };
      if (input.passwordAccepted) {
        pair.window.count = 0; pair.window.blockedUntil = null;
        await this.save(tx, pair);
        return { outcome: 'accepted' };
      }
      address.window.count = Math.min(address.window.count + 1, this.config.loginTurnstileAfter);
      pair.window.count += 1;
      const hard = pair.window.count >= this.config.loginPauseAfter;
      const delay = hard ? this.config.loginPauseMs : delayAfter(pair.window.count, this.config.loginInputDelaysMs);
      pair.window.blockedUntil = delay ? after(now, delay) : null;
      await this.save(tx, address); await this.save(tx, pair);
      return hard ? { outcome: 'paused', pausedUntil: pair.window.blockedUntil! } : { outcome: 'invalid' };
    });
  }
}
