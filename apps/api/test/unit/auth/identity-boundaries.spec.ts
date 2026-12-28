import { describe, expect, it, vi } from 'vitest';
import { parseUserRole, parseUserStatus } from '../../../src/core/contracts';
import { runTradeMutation } from '../../../src/core/database/trade-mutation-gate';

// The physical DB enum is lowercase, while the generated Prisma enum is uppercase.
describe('identity trust boundaries', () => {
  it('maps Prisma enum names to the existing wire values and rejects unknown values', () => {
    expect(parseUserRole('ADMIN')).toBe('admin');
    expect(parseUserStatus('ACTIVE')).toBe('active');
    expect(parseUserStatus('BANNED')).toBe('banned');
    expect(() => parseUserRole('SELLER')).toThrow();
  });

  it('acquires the shared transaction lock before executing any commerce-state mutation', async () => {
    const order: string[] = [];
    const tx = {
      $executeRaw: vi.fn(async (sql: TemplateStringsArray) => {
        order.push(sql.join(''));
        return 0;
      }),
    };
    const prisma = { $transaction: vi.fn(async (fn) => fn(tx)) };
    await runTradeMutation(prisma as never, async () => {
      order.push('mutation');
    });
    expect(order).toEqual([
      "SET LOCAL lock_timeout = '4s'",
      expect.stringContaining('pg_advisory_xact_lock'),
      'mutation',
    ]);
  });
  it('returns a predictable conflict and does not retry or enter a blocked trade mutation', async () => {
    const blocked = Object.assign(new Error('lock timeout'), {
      code: 'P2010',
      meta: { code: '55P03' },
    });
    const tx = {
      $executeRaw: vi
        .fn()
        .mockResolvedValueOnce(0)
        .mockRejectedValueOnce(blocked),
    };
    const prisma = { $transaction: vi.fn(async (fn) => fn(tx)) };
    const mutation = vi.fn();
    await expect(
      runTradeMutation(prisma as never, mutation),
    ).rejects.toMatchObject({ status: 409 });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(mutation).not.toHaveBeenCalled();
  });
});
