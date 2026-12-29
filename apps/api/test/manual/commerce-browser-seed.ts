import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { currentBidRuleVersion } from '@bidplace/contracts';
import sharp from 'sharp';
import { PasswordHasherService } from '../../src/auth/password-hasher.service';
import { registrationEvidence } from '../../src/auth/legal-acceptance';
import {
  readPublishedLegalDocuments,
  readPublishedTradeRules,
} from '../../src/auth/legal-documents';
import { PrismaService, runTradeMutation } from '../../src/core/database';
import { MediaLifecycleService } from '../../src/core/media/media-lifecycle.service';
import {
  assertReadyMedia,
  schedulePublication,
} from '../../src/core/media/publication';
import { ImagesService } from '../../src/images/images.service';

/** Synthetic actors/approved works are prerequisites, not the auction under test.
 * Build actual Sharp files and publish them through the normal media lifecycle. */
export async function seedCommerceBrowser(
  app: INestApplication,
  databaseUrl: string,
) {
  const target = new URL(databaseUrl);
  if (
    process.env.NODE_ENV !== 'test' ||
    !['127.0.0.1', 'localhost'].includes(target.hostname) ||
    !/^auth_browser_[a-f0-9]{32}$/.test(target.searchParams.get('schema') ?? '')
  )
    throw Error('Disposable browser schema required');
  const prisma = app.get(PrismaService),
    images = app.get(ImagesService),
    media = app.get(MediaLifecycleService);
  const version = readPublishedLegalDocuments().version,
    rules = readPublishedTradeRules().version;
  const password = 'Synthetic-Trade-Wave3-2030!';
  const passwordHash = await app.get(PasswordHasherService).hash(password);
  const file = {
    buffer: await sharp({
      create: { width: 96, height: 72, channels: 3, background: '#784c42' },
    })
      .png()
      .toBuffer(),
    mimetype: 'image/png',
  };
  const { id: categoryId } = await prisma.category.findFirstOrThrow({
    where: { active: true },
  });
  async function one(project: string) {
    const account = async (name: string) => {
      const slug = `trade-${name}-${project}`,
        email = slug + '@example.test';
      const row = await prisma.user.create({
        data: {
          email,
          slug,
          displayName: slug,
          emailVerifiedAt: new Date(),
          passwordHash,
          contactTelegram: '@' + name + '_' + project,
          legalAcceptances: {
            create: [
              ...registrationEvidence(version, 'synthetic-signup'),
              ...(name === 'other'
                ? []
                : [
                    {
                      documentKind: 'COMMERCE_RULES' as const,
                      documentVersion: rules,
                      action: 'ACCEPTED' as const,
                      operationKey: 'synthetic-trade',
                    },
                  ]),
            ],
          },
        },
      });
      return { id: row.id, email, password, slug };
    };
    const [seller, buyer, other] = await Promise.all([
      account('seller'),
      account('buyer'),
      account('other'),
    ]);
    const author = await prisma.author.create({
      data: {
        userId: seller.id,
        fullName: 'Автор ' + project,
        country: 'BY',
        bio: 'Тестовый автор',
        discipline: 'Живопись',
      },
    });
    const actor = { sub: seller.id, sessionVersion: 0 };
    const scope = { kind: 'author' as const, authorId: author.id };
    await images.upload(
      actor,
      { scope, kind: 'AVATAR', expectedVersion: 0, idempotencyKey: 'avatar' },
      file,
    );
    await runTradeMutation(prisma, async (tx) => {
      await assertReadyMedia(tx, scope);
      await tx.author.update({
        where: { id: author.id },
        data: {
          status: 'APPROVED',
          publishedAt: new Date(),
          contentVersion: { increment: 1 },
        },
      });
      await schedulePublication(tx, scope);
    });
    async function work(name: string) {
      const row = await prisma.work.create({
        data: {
          authorId: author.id,
          categoryId,
          publicId: randomBytes(8).toString('base64url'),
          title: name + ' ' + project,
          description: 'Описание тестовой работы.',
          provenance: 'Создано автором',
          condition: 'Новая',
          transferInfo: 'Личная передача',
        },
        select: { id: true, publicId: true, title: true },
      });
      const scope = { kind: 'work' as const, workId: row.id };
      await images.upload(
        actor,
        {
          scope,
          kind: 'WORK_PHOTO',
          expectedVersion: 0,
          idempotencyKey: 'cover-' + row.id,
        },
        file,
      );
      await runTradeMutation(prisma, async (tx) => {
        await assertReadyMedia(tx, scope);
        await tx.work.update({
          where: { id: row.id },
          data: {
            status: 'APPROVED',
            publishedAt: new Date(),
            contentVersion: { increment: 1 },
          },
        });
        await schedulePublication(tx, scope);
      });
      return row;
    }
    const fixed = await work('Фиксированная цена'),
      auction = await work('Аукцион'),
      spare = await work('Свободная работа');
    const end = new Date(Date.now() + 24 * 3600_000);
    const listing = await prisma.listing.create({
      data: {
        workId: auction.id,
        type: 'AUCTION',
        status: 'LIVE',
        currency: 'BYN',
        priceMinor: 1000,
        currentPriceMinor: 1000,
        startsAt: new Date(),
        originalEndsAt: end,
        endsAt: end,
        stepRuleVersion: currentBidRuleVersion('BYN'),
      },
    });
    return {
      seller,
      buyer,
      other,
      fixed,
      auction: { ...auction, listingId: listing.id },
      spare,
    };
  }
  const chromium = await one('chromium'),
    webkit = await one('webkit');
  for (let i = 0; i < 8; i++) if ((await media.deliverPending(30)) === 0) break;
  return { chromium, webkit };
}
