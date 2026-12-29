import { randomUUID } from 'node:crypto';
import type { AuthPrincipal } from '@bidplace/contracts';
import type { PrismaClient } from '@bidplace/database';
import { readPublishedTradeRules } from '../../src/auth/legal-documents';

export async function commerceActor(
  db: PrismaClient,
  role: 'USER' | 'ADMIN' = 'USER',
  passwordHash?: string,
  rulesVersion = readPublishedTradeRules().version,
): Promise<AuthPrincipal> {
  const identity = randomUUID().slice(0, 12);
  const user = await db.user.create({
    data: {
      role,
      email: `w3-${identity}@example.test`,
      slug: `w3-${identity}`,
      emailVerifiedAt: new Date(),
      passwordHash: passwordHash ?? null,
      contactTelegram: '@test_buyer',
      legalAcceptances: {
        create: {
          documentKind: 'COMMERCE_RULES',
          action: 'ACCEPTED',
          documentVersion: rulesVersion,
          operationKey: 'synthetic-trade-rules',
        },
      },
    },
  });
  return {
    sub: user.id,
    email: user.email,
    role: role === 'USER' ? 'user' : 'admin',
    sessionVersion: user.sessionVersion,
  };
}
export async function commerceWork(db: PrismaClient, owner: AuthPrincipal) {
  let author = await db.author.findUnique({ where: { userId: owner.sub } });
  if (!author) {
    author = await db.author.create({
      data: {
        userId: owner.sub,
        status: 'APPROVED',
        publishedAt: new Date(),
        fullName: 'Synthetic author',
        country: 'BY',
        bio: 'Synthetic bio',
        discipline: 'Painting',
      },
    });
    await readyAsset(db, author.id, null);
  }
  const work = await db.work.create({
    data: {
      publicId: randomUUID().replaceAll('-', '').slice(0, 11),
      title: 'Synthetic work',
      publishedAt: new Date(),
      status: 'APPROVED',
      category: { connect: { slug: 'painting' } },
      author: { connect: { id: author.id } },
    },
  });
  await readyAsset(db, author.id, work.id);
  return work;
}
async function readyAsset(
  db: PrismaClient,
  authorId: string,
  workId: string | null,
) {
  const id = randomUUID();
  await db.mediaAsset.create({
    data: {
      id,
      kind: workId ? 'WORK_PHOTO' : 'AVATAR',
      authorId,
      workId,
      state: 'READY',
      position: workId ? 0 : null,
      objects: {
        create: [
          ...(workId
            ? (['PREVIEW', 'FULL'] as const)
            : (['PREVIEW'] as const)
          ).map((variant) => ({
            variant,
            tier: 'PUBLIC' as const,
            pipelineVersion: 'v1',
            objectKey: `test/${id}/${variant}`,
            mimeType: 'image/webp',
            byteLength: 128,
            sha256: 'a'.repeat(64),
            width: 100,
            height: 100,
            state: 'READY' as const,
            publicUrl: `https://assets.example.test/${id}/${variant}.webp`,
          })),
          {
            variant: 'PREVIEW',
            tier: 'PRIVATE',
            pipelineVersion: 'v1',
            objectKey: `test/${id}/private-preview`,
            mimeType: 'image/webp',
            byteLength: 128,
            sha256: 'b'.repeat(64),
            width: 100,
            height: 100,
            state: 'READY',
          },
        ],
      },
    },
  });
}

export const immediateAuction = {
  type: 'AUCTION',
  startMode: 'now',
  durationDays: 1,
  startPriceMinor: 1000,
  contactWindowHours: 24,
  currency: 'BYN',
} as const;
export const fixedListing = {
  type: 'FIXED',
  startMode: 'now',
  priceMinor: 1000,
  contactWindowHours: 24,
  currency: 'BYN',
} as const;
export const bidInput = (
  amountMinor: number,
  idempotencyKey = randomUUID().toString(),
) => ({ amountMinor, idempotencyKey, confirmed: true as const });
