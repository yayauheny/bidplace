import { describe, expect, it, vi } from 'vitest';
import type { AuthPrincipal } from '@bidplace/contracts';
import type { AuthAbuseService } from '../../../src/antifraud';
import type { SellersService } from '../../../src/sellers/sellers.service';
import type { PrismaService } from '../../../src/core/database';
import { AdminUserService } from '../../../src/admin/admin-user.service';

const admin: AuthPrincipal = {
  sub: '00000000-0000-4000-8000-000000000001',
  role: 'admin',
  email: 'admin@example.test',
  sessionVersion: 2,
};
const target = {
  id: '00000000-0000-4000-8000-000000000002',
  email: 'user@example.test',
  displayName: 'Artist',
  role: 'USER',
  status: 'ACTIVE',
  tradeBlockedAt: null,
  tradeBlockReason: null,
  sessionVersion: 3,
};
const now = new Date('2026-12-28T12:00:00Z');
function fixture() {
  const tx = {
    $executeRaw: vi.fn().mockResolvedValue(0),
    $queryRaw: vi.fn().mockResolvedValue([{ now }]),
    user: {
      findUnique: vi
        .fn()
        .mockImplementation(({ where }) =>
          Promise.resolve(
            where.id === admin.sub
              ? { role: 'ADMIN', status: 'ACTIVE', sessionVersion: 2 }
              : target,
          ),
        ),
      update: vi.fn().mockResolvedValue(target),
    },
    auditEvent: {
      create: vi.fn().mockResolvedValue({ id: 'event' }),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    listing: { findFirst: vi.fn().mockResolvedValue(null) },
    bid: { findFirst: vi.fn().mockResolvedValue(null) },
    order: { findFirst: vi.fn().mockResolvedValue(null) },
  };
  const prisma = {
    ...tx,
    $transaction: vi.fn(async (callback) => callback(tx)),
  } as unknown as PrismaService;
  const revokeAccountChallenges = vi.fn().mockResolvedValue(undefined);
  const suspendForAccountBan = vi.fn().mockResolvedValue(undefined);
  const service = new AdminUserService(
    prisma,
    { revokeAccountChallenges } as unknown as AuthAbuseService,
    { suspendForAccountBan } as unknown as SellersService,
  );
  return { service, tx, revokeAccountChallenges, suspendForAccountBan };
}
describe('manual user administration', () => {
  it('sets only the manual block fields and audits the actual transition', async () => {
    const { service, tx, revokeAccountChallenges } = fixture();
    tx.user.update.mockResolvedValue({
      ...target,
      tradeBlockedAt: now,
      tradeBlockReason: 'Review',
    });
    await expect(
      service.updateTradeBlock(admin, target.id, {
        blocked: true,
        reason: 'Review',
      }),
    ).resolves.toMatchObject({
      status: 'active',
      tradeBlockedAt: now.toISOString(),
      tradeBlockReason: 'Review',
    });
    expect(tx.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { tradeBlockedAt: now, tradeBlockReason: 'Review' },
      }),
    );
    expect(revokeAccountChallenges).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).toHaveBeenCalledTimes(1);
  });
  it('revokes account proofs and suspends the author even when there is an open trade', async () => {
    const { service, tx, revokeAccountChallenges, suspendForAccountBan } =
      fixture();
    tx.listing.findFirst.mockResolvedValue({ id: 'live-lot' });
    tx.user.update.mockResolvedValue({ ...target, status: 'BANNED' });
    await expect(
      service.updateStatus(admin, target.id, {
        status: 'banned',
        reason: 'Abuse',
      }),
    ).resolves.toMatchObject({ status: 'banned' });
    expect(revokeAccountChallenges).toHaveBeenCalledWith(tx, target.id);
    expect(suspendForAccountBan).toHaveBeenCalledWith(
      tx,
      target.id,
      admin.sub,
      'Abuse',
    );
    expect(tx.auditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'COMMERCE_REVIEW_REQUIRED',
        targetId: target.id,
      }),
    });
  });
  it('does not increment sessions or add another audit on exact revocation replay', async () => {
    const { service, tx, revokeAccountChallenges } = fixture();
    tx.auditEvent.findUnique.mockResolvedValue({
      actorUserId: admin.sub,
      targetId: target.id,
      targetType: 'USER',
      action: 'SESSIONS_REVOKED',
      reason: 'Incident',
    });
    await service.revokeSessions(admin, target.id, {
      reason: 'Incident',
      idempotencyKey: 'key-123456',
    });
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(revokeAccountChallenges).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });
  it('rejects a stale admin principal before changing any target', async () => {
    const { service, tx } = fixture();
    await expect(
      service.updateStatus({ ...admin, sessionVersion: 1 }, target.id, {
        status: 'banned',
        reason: 'Abuse',
      }),
    ).rejects.toThrow();
    expect(tx.user.update).not.toHaveBeenCalled();
  });
});
