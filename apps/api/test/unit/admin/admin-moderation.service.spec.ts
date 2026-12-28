import { describe, expect, it, vi } from 'vitest';
import type { AuthPrincipal } from '@bidplace/contracts';
import { AdminModerationService } from '../../../src/admin/admin-moderation.service';
import type { PrismaService } from '../../../src/core/database';
import type { SellersService } from '../../../src/sellers/sellers.service';
import type { ProductsService } from '../../../src/products/products.service';
const admin: AuthPrincipal = {
  sub: '00000000-0000-4000-8000-000000000001',
  email: 'admin@example.test',
  role: 'admin',
  sessionVersion: 3,
};
const id = '00000000-0000-4000-8000-000000000002';
const now = new Date('2026-12-28T12:00:00Z');
function fixture() {
  const prisma = {
    user: {
      findUnique: vi
        .fn()
        .mockResolvedValue({
          role: 'ADMIN',
          status: 'ACTIVE',
          sessionVersion: 3,
        }),
    },
    author: { findMany: vi.fn() },
    work: { findMany: vi.fn() },
  };
  const moderateAuthor = vi.fn().mockResolvedValue({ id, contentVersion: 5 });
  const moderateWork = vi.fn().mockResolvedValue({ id, contentVersion: 7 });
  const service = new AdminModerationService(
    prisma as unknown as PrismaService,
    { moderate: moderateAuthor } as unknown as SellersService,
    { moderate: moderateWork } as unknown as ProductsService,
  );
  return { service, prisma, moderateAuthor, moderateWork };
}
describe('current admin moderation', () => {
  it('uses the owner mutation with the captured actor and content version', async () => {
    const { service, moderateAuthor } = fixture();
    const input = { status: 'APPROVED' as const, expectedVersion: 4 };
    await expect(service.updateSellerStatus(admin, id, input)).resolves.toEqual(
      { id, contentVersion: 5 },
    );
    expect(moderateAuthor).toHaveBeenCalledWith(
      { id: admin.sub, sessionVersion: admin.sessionVersion },
      id,
      input,
    );
  });
  it('reads one bounded queue and returns a next cursor for the last emitted row', async () => {
    const { service, prisma } = fixture();
    const author = {
      id,
      fullName: 'Artist',
      status: 'PENDING_REVIEW',
      contentVersion: 2,
      updatedAt: now,
      publishedAt: null,
      mediaAssets: [],
    };
    prisma.author.findMany.mockResolvedValue([
      author,
      { ...author, id: '00000000-0000-4000-8000-000000000003' },
    ]);
    const page = await service.summaries(admin, 'AUTHOR', {
      limit: 1,
      filter: 'PENDING_REVIEW',
      search: '%',
    });
    expect(page.items).toEqual([
      {
        id,
        label: 'Artist',
        status: 'PENDING_REVIEW',
        contentVersion: 2,
        updatedAt: now.toISOString(),
        publishedAt: null,
        author: null,
        thumbnail: null,
      },
    ]);
    expect(page.nextCursor).toBeTruthy();
    expect(prisma.author.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 2,
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      }),
    );
  });
  it('rejects invalid resource/filter or stale admin without scanning queues', async () => {
    const { service, prisma } = fixture();
    await expect(
      service.summaries(admin, 'AUTHOR', { limit: 1, filter: 'ARCHIVED' }),
    ).rejects.toThrow();
    await expect(
      service.summaries({ ...admin, sessionVersion: 2 }, 'AUTHOR', {
        limit: 1,
        filter: 'ALL',
      }),
    ).rejects.toThrow();
    expect(prisma.author.findMany).not.toHaveBeenCalled();
  });
});
