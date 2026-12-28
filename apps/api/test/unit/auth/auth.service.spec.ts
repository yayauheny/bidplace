import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../src/auth/auth.service';
const id = '2c03a90b-4e8e-4a3c-8f5f-7cf4f7f3d7d1';
const email = 'user@example.test';
const input = { email, password: 'fake-password' };
const principal = { sub: id, email, role: 'user' as const, sessionVersion: 3 };
function fixture(overrides: Record<string, unknown> = {}) {
  const user = {
    id,
    email,
    passwordHash: 'existing-hash',
    role: 'USER',
    status: 'ACTIVE',
    sessionVersion: 3,
    emailVerifiedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    slug: 'slug',
    displayName: null,
    legalAcceptances: [],
    ...overrides,
  };
  const db = {
    findUnique: vi.fn(
      async (): Promise<Record<string, unknown> | null> => user,
    ),
    updateMany: vi.fn(async () => ({ count: 1 })),
  };
  const tx = { $executeRaw: vi.fn(async () => 0), user: db };
  const prisma = { user: db, $transaction: vi.fn(async (fn) => fn(tx)) };
  const hasher = {
    verify: vi.fn(async () => true),
    dummyHash: vi.fn(async () => 'dummy-hash'),
  };
  const abuse = {
    assessLogin: vi.fn(async (value: { passwordAccepted: () => Promise<boolean> }) => ({ outcome: await value.passwordAccepted() ? 'accepted' : 'invalid' })),
    revokeAccountChallenges: vi.fn(),
  };
  return {
    service: new AuthService(
      prisma as never,
      hasher as never,
      abuse as never,
      {} as never,
    ),
    db,
    hasher,
    abuse,
    tx,
    user,
  };
}

describe('AuthService with new identity schema', () => {
  it('uses the dummy hash for an unknown account, then rejects', async () => {
    const { service, db, hasher } = fixture();
    db.findUnique.mockResolvedValueOnce(null);
    await expect(service.login(input)).rejects.toMatchObject({ status: 401 });
    expect(hasher.verify).toHaveBeenCalledWith('dummy-hash', input.password);
  });
  it('uses the dummy hash for banned and passwordless accounts and rejects them', async () => {
    for (const patch of [{ status: 'BANNED' }, { passwordHash: null }]) {
      const { service, hasher } = fixture(patch);
      await expect(service.login(input)).rejects.toMatchObject({ status: 401 });
      expect(hasher.verify).toHaveBeenCalledWith('dummy-hash', input.password);
    }
  });
  it('rejects a wrong password with the real hash', async () => {
    const { service, hasher } = fixture();
    hasher.verify.mockResolvedValueOnce(false);
    await expect(service.login(input)).rejects.toMatchObject({ status: 401 });
    expect(hasher.verify).toHaveBeenCalledWith('existing-hash', input.password);
  });
  it('returns a valid session and contract user for an active account', async () => {
    const { service } = fixture();
    const result = await service.login(input);
    expect(result).toMatchObject({
      sessionVersion: 3,
      user: { id, role: 'user', status: 'active', phone: null },
    });
  });
  it('does not issue authentication for a session version superseded during hashing', async () => {
    const { service, db, user } = fixture();
    db.findUnique
      .mockResolvedValueOnce(user)
      .mockResolvedValueOnce({ ...user, sessionVersion: 4 });
    await expect(service.login(input)).rejects.toMatchObject({ status: 401 });
  });
  it('reads the current user, not the password hash', async () => {
    const { service } = fixture();
    const data = await service.me(id);
    expect(data.id).toBe(id);
    expect(data).not.toHaveProperty('passwordHash');
  });
  it('does not overwrite a nickname already claimed by a concurrent request', async () => {
    const { service, db } = fixture();
    db.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.claimSlug(principal, 'second-slug')).resolves.toEqual({
      slug: 'slug',
    });
  });
  it('checks slug availability without reserving it', async () => {
    const { service, db } = fixture();
    db.findUnique.mockResolvedValueOnce(null);
    await expect(service.slugAvailability('available')).resolves.toEqual({
      available: true,
    });
    expect(db.updateMany).not.toHaveBeenCalled();
  });
  it('revokes only the still-current version on logout, after shared gate', async () => {
    const { service, tx, abuse } = fixture();
    await service.logout(principal);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(3);
    expect(abuse.revokeAccountChallenges).toHaveBeenCalledWith(tx, id);
    expect(tx.user.updateMany).toHaveBeenCalledWith({
      where: { id, sessionVersion: 3 },
      data: { sessionVersion: { increment: 1 } },
    });
  });
  it('does not invalidate current proofs or bump version for stale logout', async () => {
    const { service, tx, abuse } = fixture({ sessionVersion: 4 });
    await service.logout(principal);
    expect(abuse.revokeAccountChallenges).not.toHaveBeenCalled();
    expect(tx.user.updateMany).not.toHaveBeenCalled();
  });
});
