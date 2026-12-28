import type { Prisma } from '@bidplace/database';

type TargetType = 'AUTHOR' | 'WORK';
export async function latestModerationReason(
  db: Pick<Prisma.TransactionClient, 'auditEvent'>,
  targetType: TargetType,
  targetId: string,
) {
  const latest = await db.auditEvent.findFirst({
    where: { targetType, targetId, newStatus: { not: null } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { reason: true },
  });
  return latest?.reason ?? null;
}
export async function recordStatusChange(
  tx: Prisma.TransactionClient,
  actorUserId: string,
  targetType: TargetType,
  targetId: string,
  action: string,
  oldStatus: string,
  newStatus: string,
  reason: string | null = null,
) {
  await tx.auditEvent.create({
    data: {
      actorUserId,
      targetType,
      targetId,
      action,
      oldStatus,
      newStatus,
      reason,
    },
  });
}
