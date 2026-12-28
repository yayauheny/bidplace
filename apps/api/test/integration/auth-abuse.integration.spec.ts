import { createHash, randomUUID } from 'node:crypto';
import { ApiErrorCode } from '@bidplace/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthAbuseService, AuthAbuseStore, DisposableEmailList, RateLimitService } from '../../src/antifraud';
import { syntheticServerEnv } from '../../src/core/config/synthetic-server-env';
import type { PrismaService } from '../../src/core/database';
import { TickService } from '../../src/core/tick/tick.service';
import { SystemClock } from '../../src/core/time';
import { createIntegrationDatabaseContext, type IntegrationDatabaseContext } from './test-database';

let database: IntegrationDatabaseContext;
let prisma: PrismaService;
beforeAll(async () => {
  database = await createIntegrationDatabaseContext();
  prisma = database.prisma as PrismaService;
});
afterAll(async () => { await database?.cleanup(); });
beforeEach(async () => {
  await prisma.authChallenge.deleteMany();
  await prisma.rateLimitCounter.deleteMany();
  await prisma.user.deleteMany();
});

const binding = (value: string) => createHash('sha256').update(value).digest('hex');
const register = (email = 'artist@example.com', flow = 'register-flow') => ({ purpose: 'REGISTER_EMAIL' as const, email, flowBindingHash: binding(flow) });
const issue = (context = register(), key = randomUUID()) => ({ ...context, idempotencyKey: key, turnstileToken: 'synthetic-proof', ip: '192.0.2.1' });

function setup(overrides: NodeJS.ProcessEnv = {}) {
  const env = syntheticServerEnv({ AUTH_MAIL_RESEND_DELAYS_SECONDS: '1', AUTH_OTP_INPUT_DELAYS_SECONDS: '0,1', AUTH_LOGIN_INPUT_DELAYS_SECONDS: '0,0,1', ...overrides });
  const tick = new TickService(prisma, new SystemClock());
  const store = new AuthAbuseStore(prisma, new RateLimitService(prisma), env, tick);
  const send = vi.fn<(message: { to: string; subject: string; text: string }) => Promise<void>>().mockResolvedValue(undefined);
  const verify = vi.fn().mockResolvedValue({ outcome: 'accepted' });
  const service = new AuthAbuseService(store, { send }, { verify }, new DisposableEmailList(), env);
  const code = () => send.mock.calls.at(-1)?.[0].text.match(/\b\d{6}\b/)?.[0] ?? '';
  return { service, store, send, verify, code };
}

// Move only synthetic deadlines to the past; the service uses the actual DB clock.
async function advanceCooldown() {
  await prisma.$executeRaw`UPDATE auth_challenges SET created_at = created_at - interval '3 seconds', last_sent_at = last_sent_at - interval '3 seconds' WHERE last_sent_at IS NOT NULL AND verified_at IS NULL AND consumed_at IS NULL`;
}
async function advanceInputDelay() {
  await prisma.$executeRaw`UPDATE rate_limit_counters SET blocked_until = clock_timestamp() - interval '1 millisecond' WHERE blocked_until IS NOT NULL AND window_start < clock_timestamp() - interval '1 millisecond'`;
}

describe('persisted auth challenges and admission', () => {
  it('reserves one SMTP attempt for simultaneous retries and rejects altered content', async () => {
    const { service, send, verify } = setup();
    const input = issue();
    const states = await Promise.all([service.issueChallenge(input), service.issueChallenge(input)]);
    expect(states[0]?.challengeId).toBe(states[1]?.challengeId);
    expect(send).toHaveBeenCalledTimes(1);
    const replay = await service.issueChallenge(input);
    expect(replay.delivery).toBe('accepted');
    expect(send).toHaveBeenCalledTimes(1);
    expect(await prisma.authChallenge.count()).toBe(1);
    expect(verify.mock.calls.length).toBeLessThanOrEqual(2);
    await expect(service.issueChallenge({ ...input, email: 'other@example.com' })).rejects.toMatchObject({ apiCode: ApiErrorCode.IDEMPOTENCY_CONFLICT });
  });

  it('counts an unknown SMTP attempt once and never automatically resends', async () => {
    const { service, send } = setup({ AUTH_MAIL_DAILY_BUDGET: '1' });
    send.mockRejectedValueOnce(new Error('synthetic connection failure'));
    const input = issue();
    await expect(service.issueChallenge(input)).resolves.toMatchObject({ delivery: 'unknown' });
    const restarted = setup({ AUTH_MAIL_DAILY_BUDGET: '1' });
    await expect(restarted.service.issueChallenge(input)).resolves.toMatchObject({ delivery: 'unknown' });
    expect(restarted.send).not.toHaveBeenCalled();
    await expect(service.issueChallenge(issue(register('another@example.com', 'other-flow')))).rejects.toMatchObject({ apiCode: ApiErrorCode.MAIL_BUDGET });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('enforces configured address and IP windows across purposes and uses configured proof TTL', async () => {
    const { service, send } = setup({ AUTH_MAIL_ADDRESS_DAILY_LIMIT: '1', AUTH_MAIL_IP_HOURLY_LIMIT: '2', AUTH_OTP_TTL_SECONDS: '90' });
    const user = await prisma.user.create({ data: { email: 'artist@example.com' } });
    const state = await service.issueChallenge(issue(register(user.email)));
    expect(state.codeExpiresAt?.getTime()).toBe(state.serverNow.getTime() + 90_000);
    await expect(service.issueChallenge({ ...issue(register(user.email)), purpose: 'VERIFY_EMAIL', userId: user.id, expectedSessionVersion: user.sessionVersion })).rejects.toMatchObject({ apiCode: ApiErrorCode.MAIL_QUOTA });
    await service.issueChallenge(issue(register('another@example.com', 'new-flow')));
    const next = issue(register('third@example.com', 'third-flow'));
    await expect(service.issueChallenge(next)).rejects.toMatchObject({ apiCode: ApiErrorCode.MAIL_QUOTA });
    await service.issueChallenge({ ...next, ip: '192.0.2.2' });
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('does not reset the monthly budget when a daily window expires', async () => {
    const { service, send } = setup({ AUTH_MAIL_DAILY_BUDGET: '1', AUTH_MAIL_MONTHLY_BUDGET: '1' });
    await service.issueChallenge(issue());
    await prisma.$executeRaw`UPDATE rate_limit_counters SET window_start = now() - interval '2 days', expires_at = now() - interval '1 day' WHERE scope = 'auth-mail-day'`;
    await expect(service.issueChallenge(issue(register('another@example.com', 'new-flow')))).rejects.toMatchObject({ apiCode: ApiErrorCode.MAIL_BUDGET });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('binds a verified code to email, purpose and flow and consumes only once', async () => {
    const { service, code } = setup();
    const context = register();
    await service.issueChallenge(issue(context));
    await expect(service.verifyChallenge({ ...register(context.email, 'wrong-flow'), code: code() })).rejects.toMatchObject({ apiCode: ApiErrorCode.OTP_INVALID });
    const verified = await service.verifyChallenge({ ...context, code: code() });
    const replay = await service.verifyChallenge({ ...context, code: code() });
    expect(replay.challengeId).toBe(verified.challengeId);
    expect(replay.verifiedAt).toEqual(verified.verifiedAt);
    await prisma.$transaction(tx => service.consumeVerifiedChallenge(tx, { ...context, challengeId: verified.challengeId }));
    await expect(prisma.$transaction(tx => service.consumeVerifiedChallenge(tx, { ...context, challengeId: verified.challengeId }))).rejects.toMatchObject({ apiCode: ApiErrorCode.OTP_INVALID });
  });

  it('keeps failure count across resend and applies configurable cooldown/pause', async () => {
    const { service, code } = setup({ AUTH_OTP_MAX_ATTEMPTS: '2', AUTH_OTP_PAUSE_SECONDS: '5' });
    const context = register();
    await service.issueChallenge(issue(context));
    const wrong = () => code() === '000000' ? '000001' : '000000';
    await expect(service.verifyChallenge({ ...context, code: wrong() })).rejects.toMatchObject({ apiCode: ApiErrorCode.OTP_INVALID });
    const newFlow = register('  ARTIST@Example.COM  ', 'new-browser-flow');
    await expect(service.issueChallenge(issue(context))).rejects.toMatchObject({ apiCode: ApiErrorCode.MAIL_COOLDOWN });
    await expect(service.issueChallenge(issue(newFlow))).rejects.toMatchObject({ apiCode: ApiErrorCode.MAIL_COOLDOWN });
    await advanceCooldown();
    await service.issueChallenge(issue(newFlow));
    await expect(service.verifyChallenge({ ...newFlow, code: wrong() })).rejects.toMatchObject({ apiCode: ApiErrorCode.OTP_PAUSED });
    await expect(service.verifyChallenge({ ...newFlow, code: code() })).rejects.toMatchObject({ apiCode: ApiErrorCode.OTP_PAUSED });
    expect((await service.readChallengeState(context)).pausedUntil).toBeInstanceOf(Date);
  });

  it('keeps login and recovery neutral for nonexistent email addresses', async () => {
    const { service, send, code } = setup();
    const user = await prisma.user.create({ data: { email: 'known@example.com', emailVerifiedAt: new Date() } });
    const known = { purpose: 'LOGIN_EMAIL' as const, email: user.email, flowBindingHash: binding('known') };
    const unknown = { ...known, email: 'unknown@example.com', flowBindingHash: binding('unknown') };
    const a = await service.issueChallenge({ ...known, idempotencyKey: randomUUID(), turnstileToken: 'synthetic', ip: '192.0.2.1' });
    const knownCode = code();
    const b = await service.issueChallenge({ ...unknown, idempotencyKey: randomUUID(), turnstileToken: 'synthetic', ip: '192.0.2.1' });
    expect(a.delivery).toBe('unknown'); expect(b.delivery).toBe('unknown');
    expect(a.codeExpiresAt).toBeInstanceOf(Date); expect(b.codeExpiresAt).toBeInstanceOf(Date);
    expect(send).toHaveBeenCalledTimes(1);
    await expect(service.verifyChallenge({ ...known, code: knownCode })).resolves.toMatchObject({ userId: user.id });
    await expect(service.verifyChallenge({ ...unknown, code: knownCode })).rejects.toMatchObject({ apiCode: ApiErrorCode.OTP_INVALID });
    const reset = { purpose: 'RESET_PASSWORD' as const, email: user.email, idempotencyKey: randomUUID(), turnstileToken: 'synthetic', ip: '192.0.2.1' };
    await expect(service.issueChallenge(reset)).resolves.toMatchObject({ delivery: 'unknown' });
    const token = send.mock.calls.at(-1)?.[0].text.match(/token=([a-f0-9]{64})/)?.[1] ?? '';
    await expect(service.assertPasswordResetToken(token)).resolves.toBeUndefined();
    await prisma.$transaction(tx => service.consumePasswordReset(tx, token));
    await expect(prisma.$transaction(tx => service.consumePasswordReset(tx, token))).rejects.toMatchObject({ apiCode: ApiErrorCode.PASSWORD_RESET_INVALID });
    await expect(service.issueChallenge({ ...reset, email: unknown.email, idempotencyKey: randomUUID() })).resolves.toMatchObject({ delivery: 'unknown' });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('admits a previously refused neutral key once after cooldown and never duplicates its mail', async () => {
    const { service, send } = setup();
    const user = await prisma.user.create({ data: { email: 'known@example.com', emailVerifiedAt: new Date() } });
    const context = { purpose: 'LOGIN_EMAIL' as const, email: user.email, flowBindingHash: binding('known'), turnstileToken: 'synthetic', ip: '192.0.2.1' };
    await service.issueChallenge({ ...context, idempotencyKey: randomUUID() });
    const next = { ...context, idempotencyKey: randomUUID() };
    const refused = await service.issueChallenge(next);
    expect(refused.delivery).toBe('unknown');
    expect(await prisma.authChallenge.count({ where: { lastRequestKey: next.idempotencyKey } })).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
    await advanceCooldown();
    await service.issueChallenge(next);
    await service.issueChallenge(next);
    expect(send).toHaveBeenCalledTimes(2);
    expect(await prisma.authChallenge.count({ where: { lastRequestKey: next.idempotencyKey } })).toBe(1);
  });

  it('expires a code, keeps the committed key, and never reconstructs an older code', async () => {
    const { service, send, code } = setup();
    const context = register();
    const input = issue(context);
    const state = await service.issueChallenge(input);
    await prisma.$executeRaw`UPDATE auth_challenges SET created_at = now() - interval '20 minutes', last_sent_at = now() - interval '20 minutes', expires_at = now() - interval '1 minute' WHERE id = CAST(${state.challengeId} AS uuid)`;
    await expect(service.verifyChallenge({ ...context, code: code() })).rejects.toMatchObject({ apiCode: ApiErrorCode.OTP_EXPIRED });
    await expect(service.issueChallenge(input)).resolves.toMatchObject({ codeExpiresAt: null });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('records a definite rejection and shares the spent budget across purposes', async () => {
    const { service, send, code } = setup({ AUTH_MAIL_DAILY_BUDGET: '1' });
    send.mockRejectedValueOnce({ responseCode: 550 });
    const context = register();
    const input = issue(context);
    await expect(service.issueChallenge(input)).rejects.toMatchObject({ apiCode: ApiErrorCode.MAIL_REJECTED });
    await expect(service.issueChallenge(input)).rejects.toMatchObject({ apiCode: ApiErrorCode.MAIL_REJECTED });
    await expect(service.verifyChallenge({ ...context, code: code() })).rejects.toMatchObject({ apiCode: ApiErrorCode.OTP_INVALID });
    const user = await prisma.user.create({ data: { email: 'unverified@example.com' } });
    await expect(service.issueChallenge({ ...issue(), purpose: 'VERIFY_EMAIL', email: user.email, userId: user.id, expectedSessionVersion: user.sessionVersion })).rejects.toMatchObject({ apiCode: ApiErrorCode.MAIL_BUDGET });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('revokes an account-bound login proof and a previously verified proof with session invalidation', async () => {
    const { service, code } = setup();
    const user = await prisma.user.create({ data: { email: 'known@example.com', emailVerifiedAt: new Date() } });
    const context = { purpose: 'LOGIN_EMAIL' as const, email: user.email, flowBindingHash: binding('known'), turnstileToken: 'synthetic', ip: '192.0.2.1' };
    await service.issueChallenge({ ...context, idempotencyKey: randomUUID() });
    const oldCode = code();
    const proof = await service.verifyChallenge({ ...context, code: oldCode });
    await prisma.$transaction(async tx => {
      await service.revokeAccountChallenges(tx, user.id);
      await tx.user.update({ where: { id: user.id }, data: { sessionVersion: { increment: 1 } } });
    });
    await expect(service.verifyChallenge({ ...context, code: oldCode })).rejects.toMatchObject({ apiCode: ApiErrorCode.OTP_INVALID });
    await expect(prisma.$transaction(tx => service.consumeVerifiedChallenge(tx, { ...context, challengeId: proof.challengeId }))).rejects.toMatchObject({ apiCode: ApiErrorCode.OTP_INVALID });
  });

  it('keeps verification failure admission indistinguishable after a neutral SMTP rejection', async () => {
    const { service, send, code } = setup({ AUTH_OTP_MAX_ATTEMPTS: '2', AUTH_OTP_PAUSE_SECONDS: '5' });
    const user = await prisma.user.create({ data: { email: 'known@example.com', emailVerifiedAt: new Date() } });
    const context = { purpose: 'LOGIN_EMAIL' as const, email: user.email, flowBindingHash: binding('known'), idempotencyKey: randomUUID(), turnstileToken: 'synthetic', ip: '192.0.2.1' };
    send.mockRejectedValueOnce({ responseCode: 550 });
    await expect(service.issueChallenge(context)).resolves.toMatchObject({ delivery: 'unknown' });
    const wrong = code() === '000000' ? '000001' : '000000';
    const unknown = { ...context, email: 'unknown@example.com', flowBindingHash: binding('unknown'), idempotencyKey: randomUUID() };
    await expect(service.issueChallenge(unknown)).resolves.toMatchObject({ delivery: 'unknown' });
    for (const proof of [context, unknown]) {
      await expect(service.verifyChallenge({ ...proof, code: wrong })).rejects.toMatchObject({ apiCode: ApiErrorCode.OTP_INVALID });
      await expect(service.verifyChallenge({ ...proof, code: wrong })).rejects.toMatchObject({ apiCode: ApiErrorCode.OTP_PAUSED });
    }
  });

  it('applies password delays/pause per email and IP, not a global account lock', async () => {
    const { service } = setup({ AUTH_LOGIN_TURNSTILE_AFTER: '3', AUTH_LOGIN_PAUSE_AFTER: '4', AUTH_LOGIN_PAUSE_SECONDS: '5' });
    const login = { email: 'artist@example.com', ip: '192.0.2.1', passwordAccepted: false };
    expect((await service.assessLogin(login)).outcome).toBe('invalid');
    expect((await service.assessLogin(login)).outcome).toBe('invalid');
    expect((await service.assessLogin(login)).outcome).toBe('invalid');
    expect((await service.assessLogin(login)).outcome).toBe('paused');
    await advanceInputDelay();
    expect((await service.assessLogin(login)).outcome).toBe('turnstile_required');
    expect((await service.assessLogin({ ...login, turnstileToken: 'synthetic' })).outcome).toBe('paused');
    expect((await service.assessLogin({ ...login, ip: '192.0.2.2', passwordAccepted: true, turnstileToken: 'synthetic' })).outcome).toBe('accepted');
  });
});
