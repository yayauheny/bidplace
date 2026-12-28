import type { PrismaClient } from '@bidplace/database';
import type {
  AdminSellerStatusUpdateRequest,
  AdminProductStatusUpdateRequest,
} from '@bidplace/contracts';

// Current-row requests shared by trade/deletion regressions in Wave 3.
export async function sellerModerationRequest(
  prisma: PrismaClient,
  authorId: string,
  status: AdminSellerStatusUpdateRequest['status'],
  reason?: string,
): Promise<AdminSellerStatusUpdateRequest> {
  const { contentVersion } = await prisma.author.findUniqueOrThrow({
    where: { id: authorId },
    select: { contentVersion: true },
  });
  return {
    status,
    expectedVersion: contentVersion,
    ...(reason === undefined ? {} : { reason }),
  };
}

export async function productModerationRequest(
  prisma: PrismaClient,
  workId: string,
  status: AdminProductStatusUpdateRequest['status'],
  reason?: string,
): Promise<AdminProductStatusUpdateRequest> {
  const { contentVersion } = await prisma.work.findUniqueOrThrow({
    where: { id: workId },
    select: { contentVersion: true },
  });
  return {
    status,
    expectedVersion: contentVersion,
    ...(reason === undefined ? {} : { reason }),
  };
}
