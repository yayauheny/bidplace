import { ApiErrorCode } from '@bidplace/contracts';
import type { Prisma } from '@bidplace/database';
import type { PrismaService } from './prisma.service';
import { AppException } from '../errors';
import { runReadCommittedTransaction } from './transaction';

function isLockTimeout(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const value = error as {
    code?: string;
    meta?: { code?: string };
    message?: string;
  };
  return (
    value.code === '55P03' ||
    (value.code === 'P2010' && value.meta?.code === '55P03') ||
    (value.code === 'P2028' &&
      typeof value.message === 'string' &&
      value.message.includes('expired transaction'))
  );
}

function busy(): AppException {
  return new AppException({
    status: 409,
    code: ApiErrorCode.CONFLICT,
    message: 'Please retry this action',
  });
}

// Common first lock for short trade/authorization/publication mutations. Never do I/O inside it.
export async function lockTradeMutationGate(
  tx: Prisma.TransactionClient,
): Promise<void> {
  await tx.$executeRaw`SET LOCAL lock_timeout = '4s'`;
  try {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('bidplace:mvp:trade-publication', 0))`;
  } catch (error) {
    if (isLockTimeout(error)) throw busy();
    throw error;
  }
}

export async function runTradeMutation<T>(
  prisma: Pick<PrismaService, '$transaction'>,
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  try {
    return await runReadCommittedTransaction(
      prisma,
      async (tx) => {
        await lockTradeMutationGate(tx);
        return operation(tx);
      },
      1,
    );
  } catch (error) {
    if (isLockTimeout(error)) throw busy();
    throw error;
  }
}
