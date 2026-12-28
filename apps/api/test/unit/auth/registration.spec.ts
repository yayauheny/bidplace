import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../src/auth/auth.service';

vi.mock('../../../src/auth/legal-documents', () => ({
  readPublishedLegalDocuments: () => ({
    version: 'test-version',
    documents: [],
  }),
  readRegistrationLegalVersion: () => 'test-version',
}));
const legal = {
  agreement: { confirmed: true, version: 'test-version' },
  privacy: { confirmed: true, version: 'test-version' },
  dataConsent: { confirmed: true, version: 'test-version' },
  age18Confirmed: true,
} as const;
const input = {
  email: 'test@example.test',
  password: 'synthetic-password',
  slug: 'test-user',
  legal,
};
const proof = {
  purpose: 'REGISTER_EMAIL',
  email: input.email,
  flowBindingHash: 'a'.repeat(64),
  challengeId: '00000000-0000-4000-8000-000000000001',
} as const;
function setup() {
  const now = new Date();
  const user = {
    id: '00000000-0000-4000-8000-000000000002',
    email: input.email,
    slug: input.slug,
    displayName: null,
    role: 'USER',
    status: 'ACTIVE',
    emailVerifiedAt: now,
    createdAt: now,
    updatedAt: now,
    sessionVersion: 0,
    passwordHash: 'hash',
    legalAcceptances: [],
  };
  const tx = { user: { create: vi.fn(async () => user) } };
  const prisma = { $transaction: vi.fn(async (fn) => fn(tx)) };
  const abuse = {
    assertRegistrationEmail: vi.fn(),
    consumeVerifiedChallenge: vi.fn(async () => ({
      userId: null,
      email: input.email,
    })),
  };
  const hasher = { hash: vi.fn(async () => 'hash') };
  const service = new AuthService(
    prisma as never,
    hasher as never,
    abuse as never,
    {} as never,
  );
  return { service, tx, abuse, prisma };
}
describe('registration proof and legal evidence', () => {
  it('consumes the exact proof and creates four evidence rows in one transaction', async () => {
    const { service, tx, abuse, prisma } = setup();
    const response = await service.register(input, proof);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(abuse.consumeVerifiedChallenge).toHaveBeenCalledWith(tx, proof);
    expect(tx.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          legalAcceptances: {
            create: expect.arrayContaining(
              [
                'AGREEMENT',
                'PRIVACY_NOTICE',
                'DATA_CONSENT',
                'AGE_CONFIRMATION',
              ].map((documentKind) =>
                expect.objectContaining({
                  documentKind,
                  documentVersion: 'test-version',
                }),
              ),
            ),
          },
        }),
      }),
    );
    expect(response.user.role).toBe('user');
  });
  it('does not create an account when proof consumption fails', async () => {
    const { service, tx, abuse } = setup();
    abuse.consumeVerifiedChallenge.mockRejectedValueOnce(
      new Error('proof expired'),
    );
    await expect(service.register(input, proof)).rejects.toThrow(
      'proof expired',
    );
    expect(tx.user.create).not.toHaveBeenCalled();
  });
  it('rejects absent/stale legal version before consuming the proof', async () => {
    const { service, abuse } = setup();
    await expect(
      service.register(
        { ...input, legal: { ...legal, agreement: { confirmed: true } } },
        proof,
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(abuse.consumeVerifiedChallenge).not.toHaveBeenCalled();
  });
});
