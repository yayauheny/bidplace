import { describe, expect, it, vi } from 'vitest';
import { ContactsController } from '../../../src/auth/contacts.controller';

const id = '00000000-0000-4000-8000-000000000001';
const auth = {
  sub: id,
  email: 'test@example.test',
  role: 'user' as const,
  sessionVersion: 1,
};
const request = {
  session: {
    principal: {
      userId: id,
      version: 1,
      authenticatedAt: Date.now(),
      expiresAt: Date.now() + 1000,
    },
  },
} as never;

describe('contact gate', () => {
  it('rejects a checkbox-only update after an intervening revoke, before persisting author visibility', async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const tx = {
      $executeRaw: vi.fn(async () => 0),
      user: {
        findUnique: vi.fn(async () => ({
          status: 'ACTIVE',
          sessionVersion: 2,
          emailVerifiedAt: new Date(),
          author: { showContactsToBuyer: true },
        })),
      },
      author: { updateMany },
      sellerProfile: {
        updateMany,
        findUnique: vi.fn(async () => ({ userId: id })),
      },
    };
    const prisma = { $transaction: vi.fn(async (fn) => fn(tx)) };
    const contacts = new ContactsController(prisma as never);
    await expect(
      contacts.update(auth, { showToBuyer: false }, request),
    ).rejects.toMatchObject({ status: 401 });
    expect(updateMany).not.toHaveBeenCalled();
  });
});
