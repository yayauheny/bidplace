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
import { PasswordResetService } from '../../../src/password-reset/password-reset.service';
import { syntheticServerEnv } from '../../../src/core/config/synthetic-server-env';

const userId = 'account';
const email = 'person@example.invalid';
const token = 'a'.repeat(64);
function fixture() {
  const tx = {
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
    user: {
      findUnique: vi
        .fn()
        .mockResolvedValue({ id: userId, email, status: 'ACTIVE' }),
      update: vi.fn(),
    },
    authChallenge: { updateMany: vi.fn() },
  };
  const prisma = { $transaction: vi.fn(async (fn) => fn(tx)) };
  const abuse = {
    revokeAccountChallenges: vi.fn(),
    issueChallenge: vi.fn().mockResolvedValue({ delivery: 'unknown' }),
    assertPasswordResetToken: vi.fn().mockResolvedValue(undefined),
    consumePasswordReset: vi.fn().mockResolvedValue({ userId, email }),
  };
  const hasher = { hash: vi.fn().mockResolvedValue('hash') };
  const rate = { consume: vi.fn().mockResolvedValue(true) };
  return {
    tx,
    abuse,
    hasher,
    service: new PasswordResetService(
      prisma as never,
      hasher as never,
      syntheticServerEnv(),
      abuse as never,
      rate as never,
    ),
  };
}
describe('Password reset challenge', () => {
  it('delegates recovery issue without account enumeration', async () => {
    const { service, abuse } = fixture();
    await expect(
      service.requestReset(email, {
        turnstileToken: 'synthetic',
        idempotencyKey: 'request-key',
      }),
    ).resolves.toBeUndefined();
    expect(abuse.issueChallenge).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: 'RESET_PASSWORD', email }),
    );
  });
  it('consumes proof and revokes sessions in the same transaction', async () => {
    const { service, abuse, tx } = fixture();
    await service.resetPassword(token, 'newpassword');
    expect(abuse.consumePasswordReset).toHaveBeenCalledWith(tx, token);
    expect(abuse.revokeAccountChallenges).toHaveBeenCalledWith(tx, userId);
    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: userId },
      data: { passwordHash: 'hash', sessionVersion: { increment: 1 } },
    });
  });
  it('does not change credentials after the email changed', async () => {
    const { service, tx } = fixture();
    tx.user.findUnique.mockResolvedValueOnce({
      id: userId,
      email: 'other@example.invalid',
      status: 'ACTIVE',
    });
    await expect(service.resetPassword(token, 'newpassword')).rejects.toThrow();
    expect(tx.user.update).not.toHaveBeenCalled();
  });
  it('does not hash or consume a malformed reset link', async () => {
    const { service, abuse, hasher } = fixture();
    await expect(
      service.resetPassword('not-a-token', 'newpassword'),
    ).rejects.toThrow();
    expect(hasher.hash).not.toHaveBeenCalled();
    expect(abuse.consumePasswordReset).not.toHaveBeenCalled();
  });
});
