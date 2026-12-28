import { ApiErrorCode } from '@bidplace/contracts';
import { type Prisma } from '@bidplace/database';
import { AppException } from '../core/errors';

// All callers must enter runTradeMutation before checking ownership or changing content.
export type MutationActor = { id: string; sessionVersion: number };
export const inSaleWhere = {
  OR: [
    { listings: { some: { status: { in: ['SCHEDULED', 'LIVE'] } } } },
    { orders: { some: { status: 'ACTIVE' } } },
  ],
} satisfies Prisma.WorkWhereInput;

export function staleContent(): never {
  throw new AppException({
    status: 409,
    code: ApiErrorCode.CONFLICT,
    message: 'Content changed. Reload and retry.',
  });
}
export function stateConflict(): never {
  throw new AppException({
    status: 409,
    code: ApiErrorCode.PRODUCT_STATE_CONFLICT,
    message: 'Content cannot be changed in its current state.',
  });
}
export function notFound(): never {
  throw new AppException({
    status: 404,
    code: ApiErrorCode.NOT_FOUND,
    message: 'Not found',
  });
}

export async function assertVerifiedActor(
  tx: Prisma.TransactionClient,
  userId: string,
  sessionVersion?: number,
) {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      slug: true,
      status: true,
      emailVerifiedAt: true,
      sessionVersion: true,
    },
  });
  if (
    !user ||
    user.status !== 'ACTIVE' ||
    (sessionVersion !== undefined && user.sessionVersion !== sessionVersion)
  ) {
    throw new AppException({
      status: 403,
      code: ApiErrorCode.FORBIDDEN,
      message: 'An active account is required',
    });
  }
  if (!user.emailVerifiedAt)
    throw new AppException({
      status: 403,
      code: ApiErrorCode.EMAIL_VERIFICATION_REQUIRED,
      message: 'Email verification is required',
    });
  return user;
}

export async function assertNoActiveSale(
  tx: Prisma.TransactionClient,
  scope: { workId: string } | { authorId: string },
): Promise<void> {
  const work = await tx.work.findFirst({
    where: {
      ...('workId' in scope
        ? { id: scope.workId }
        : { authorId: scope.authorId }),
      ...inSaleWhere,
    },
    select: { id: true },
  });
  if (work)
    throw new AppException({
      status: 409,
      code: ApiErrorCode.PRODUCT_IN_SALE,
      message: 'Active trade prevents this change',
    });
}
export async function assertAuthorOwner(
  tx: Prisma.TransactionClient,
  userId: string,
  sessionVersion?: number,
) {
  await assertVerifiedActor(tx, userId, sessionVersion);
  const author = await tx.author.findUnique({ where: { userId } });
  if (!author) notFound();
  return author;
}
export async function assertWorkOwner(
  tx: Prisma.TransactionClient,
  userId: string,
  workId: string,
  sessionVersion?: number,
) {
  await assertVerifiedActor(tx, userId, sessionVersion);
  const work = await tx.work.findFirst({
    where: { id: workId, deletedAt: null, author: { userId } },
    include: { author: true },
  });
  if (!work) notFound();
  return work;
}
export function assertVersion(actual: number, expected?: number) {
  if (expected !== undefined && actual !== expected) staleContent();
}
export async function requireEditableAuthor(
  tx: Prisma.TransactionClient,
  userId: string,
  expectedVersion?: number,
  sessionVersion?: number,
) {
  const author = await assertAuthorOwner(tx, userId, sessionVersion);
  assertVersion(author.contentVersion, expectedVersion);
  if (author.status !== 'DRAFT') stateConflict();
  await assertNoActiveSale(tx, { authorId: author.id });
  return author;
}
export async function requireEditableWork(
  tx: Prisma.TransactionClient,
  userId: string,
  workId: string,
  expectedVersion?: number,
  sessionVersion?: number,
) {
  const work = await assertWorkOwner(tx, userId, workId, sessionVersion);
  assertVersion(work.contentVersion, expectedVersion);
  if (work.status !== 'DRAFT' || work.author.status !== 'APPROVED')
    stateConflict();
  await assertNoActiveSale(tx, { workId });
  return work;
}
export async function bumpWorkVersion(
  tx: Prisma.TransactionClient,
  workId: string,
  expectedVersion: number,
) {
  const updated = await tx.work.updateMany({
    where: { id: workId, contentVersion: expectedVersion },
    data: { contentVersion: { increment: 1 } },
  });
  if (updated.count !== 1) staleContent();
  return tx.work.findUniqueOrThrow({ where: { id: workId } });
}
export async function bumpAuthorVersion(
  tx: Prisma.TransactionClient,
  authorId: string,
  expectedVersion: number,
) {
  const updated = await tx.author.updateMany({
    where: { id: authorId, contentVersion: expectedVersion },
    data: { contentVersion: { increment: 1 } },
  });
  if (updated.count !== 1) staleContent();
  return tx.author.findUniqueOrThrow({ where: { id: authorId } });
}

export const mutationActor = (auth: {
  sub: string;
  sessionVersion: number;
}): MutationActor => ({ id: auth.sub, sessionVersion: auth.sessionVersion });
