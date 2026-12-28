import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/antifraud', () => ({
  AuthAbuseService: class {},
  AUTH_HTTP_GUARDS: {
    proofRequest: { limit: 60, windowMs: 60000 },
    proofVerify: { limit: 60, windowMs: 60000 },
    passwordLogin: { limit: 10, windowMs: 60000 },
  },
  RateLimitService: class {},
  resolveClientIp: (context: { ip?: string } | undefined) =>
    context?.ip ?? 'unknown',
  lockAuthAbuse: vi.fn(),
}));
vi.mock('@bidplace/database', () => ({ Prisma: {}, PrismaClient: class {} }));
import { OtpService } from '../../../src/otp/otp.service';
import { syntheticServerEnv } from '../../../src/core/config/synthetic-server-env';

const auth = {
  sub: 'account',
  sessionVersion: 4,
  email: 'old@example.invalid',
  role: 'user',
} as const;
const ctx = {
  sessionID: 'browser-session',
  ip: '203.0.113.8',
  idempotencyKey: 'example-key',
  turnstileToken: 'synthetic',
};
function fixture() {
  const user = {
    id: auth.sub,
    status: 'ACTIVE',
    sessionVersion: auth.sessionVersion,
    email: auth.email,
    emailVerifiedAt: null,
  };
  const tx = {
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
    user: { findUnique: vi.fn().mockResolvedValue(user), update: vi.fn() },
    authChallenge: { updateMany: vi.fn() },
  };
  const prisma = {
    user: tx.user,
    $transaction: vi.fn(async (callback) => callback(tx)),
  };
  const abuse = {
    revokeAccountChallenges: vi.fn(),
    issueChallenge: vi.fn().mockResolvedValue({ delivery: 'accepted' }),
    verifyChallenge: vi.fn().mockResolvedValue({ challengeId: 'challenge' }),
    consumeVerifiedChallenge: vi
      .fn()
      .mockResolvedValue({ userId: auth.sub, email: auth.email }),
    assertRegistrationEmail: vi.fn(),
  };
  const rate = { consume: vi.fn().mockResolvedValue(true) };
  return {
    user,
    abuse,
    tx,
    rate,
    service: new OtpService(
      prisma as never,
      abuse as never,
      rate as never,
      syntheticServerEnv(),
    ),
  };
}
describe('OtpService challenge', () => {
  it('issues only a purpose- and browser-bound challenge for the current unverified account', async () => {
    const { abuse, service } = fixture();
    await expect(service.request(auth, ctx)).resolves.toEqual({
      delivery: 'accepted',
    });
    expect(abuse.issueChallenge).toHaveBeenCalledWith(
      expect.objectContaining({
        purpose: 'VERIFY_EMAIL',
        userId: auth.sub,
        email: auth.email,
        flowBindingHash: createHash('sha256')
          .update(ctx.sessionID)
          .digest('hex'),
      }),
    );
  });
  it('consumes proof before setting emailVerifiedAt', async () => {
    const { abuse, service, tx } = fixture();
    await service.verify(auth, '123456', ctx);
    expect(abuse.consumeVerifiedChallenge).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        purpose: 'VERIFY_EMAIL',
        challengeId: 'challenge',
      }),
    );
    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: auth.sub },
      data: { emailVerifiedAt: expect.any(Date) },
    });
  });
  it('rejects a revoked session before sending mail', async () => {
    const { user, service, abuse } = fixture();
    user.sessionVersion++;
    await expect(service.request(auth, ctx)).rejects.toThrow();
    expect(abuse.issueChallenge).not.toHaveBeenCalled();
  });
  it('refuses verification after IP limit, without checking the proof', async () => {
    const { abuse, service, rate } = fixture();
    rate.consume.mockResolvedValueOnce(false);
    await expect(service.verify(auth, '123456', ctx)).rejects.toThrow();
    expect(abuse.verifyChallenge).not.toHaveBeenCalled();
  });
  it('refuses email verification if the session is revoked before the final transaction', async () => {
    const { abuse, service, user, tx } = fixture();
    abuse.verifyChallenge.mockImplementationOnce(async () => {
      user.sessionVersion++;
      return { challengeId: 'challenge' };
    });
    await expect(service.verify(auth, '123456', ctx)).rejects.toThrow();
    expect(abuse.consumeVerifiedChallenge).not.toHaveBeenCalled();
    expect(tx.user.update).not.toHaveBeenCalled();
  });
});
