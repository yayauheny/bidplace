import type { Prisma } from '@bidplace/database';
import { ForbiddenException } from '@nestjs/common';

export type AdminActor = { id: string; sessionVersion: number };

/** Mutating callers hold the shared trade/publication gate before this recheck. */
export async function assertActiveAdmin(
  tx: Pick<Prisma.TransactionClient, 'user'>,
  actor: AdminActor,
): Promise<void> {
  const admin = await tx.user.findUnique({
    where: { id: actor.id },
    select: { role: true, status: true, sessionVersion: true },
  });
  if (
    admin?.role !== 'ADMIN' ||
    admin.status !== 'ACTIVE' ||
    admin.sessionVersion !== actor.sessionVersion
  ) {
    throw new ForbiddenException('Active admin required');
  }
}
