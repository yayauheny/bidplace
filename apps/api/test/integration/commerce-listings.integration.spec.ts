import './commerce-legal-fixture';
import { ApiErrorCode } from '@bidplace/contracts';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import {
  createIntegrationDatabaseContext,
  type IntegrationDatabaseContext,
} from './test-database';
import {
  commerceActor,
  commerceWork,
  immediateAuction,
  fixedListing,
  bidInput,
} from './commerce-fixture';
import { commerceServices } from './commerce-test-services';

let ctx: IntegrationDatabaseContext;
beforeAll(async () => {
  ctx = await createIntegrationDatabaseContext();
});
afterAll(async () => ctx?.cleanup());
describe('real work to sale', () => {
  it('creates exactly one listing concurrently; expired and archived records cannot silently reopen it', async () => {
    const db = ctx.prisma,
      { listings } = commerceServices(db),
      owner = await commerceActor(db),
      work = await commerceWork(db, owner);
    const both = await Promise.allSettled([
      listings.create(owner, work.id, immediateAuction),
      listings.create(owner, work.id, fixedListing),
    ]);
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(both.find((r) => r.status === 'rejected')).toMatchObject({
      reason: { apiCode: ApiErrorCode.PRODUCT_IN_SALE },
    });
    const original = await db.listing.findFirstOrThrow({
      where: { workId: work.id },
    });
    await expect(listings.getPublicLot(work.publicId)).resolves.toMatchObject({
      id: original.id,
      effectiveStatus: 'LIVE',
      viewer: null,
    });
    await expect(
      listings.cancelByAuthor(owner, original.id),
    ).resolves.toMatchObject({
      status: 'CANCELLED',
      cancelReason: 'AUTHOR_WITHDREW',
    });
    expect(await listings.getPublicLot(work.publicId)).toBeNull();
    await db.work.update({
      where: { id: work.id },
      data: { status: 'ARCHIVED' },
    });
    await expect(
      listings.create(owner, work.id, immediateAuction),
    ).rejects.toMatchObject({ status: 404 });
    expect(await db.listing.count({ where: { workId: work.id } })).toBe(1);
  });
  it('refuses disabled modes, stale sessions, nonowners and missing current legal evidence before any listing exists', async () => {
    const db = ctx.prisma,
      { listings } = commerceServices(db),
      owner = await commerceActor(db),
      other = await commerceActor(db),
      work = await commerceWork(db, owner);
    expect(commerceServices(db, false).guards.availability()).toEqual({
      auction: false,
      fixed: false,
    });
    expect(commerceServices(db).guards.availability()).toEqual({
      auction: true,
      fixed: true,
    });
    await expect(
      commerceServices(db, false).listings.create(owner, work.id, fixedListing),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      listings.create(other, work.id, fixedListing),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      listings.create(
        { ...owner, sessionVersion: 100 },
        work.id,
        immediateAuction,
      ),
    ).rejects.toMatchObject({ status: 401 });
    await db.legalAcceptance.deleteMany({ where: { userId: owner.sub } });
    await expect(
      listings.create(owner, work.id, fixedListing),
    ).rejects.toMatchObject({ apiCode: ApiErrorCode.DEAL_RULES_NOT_ACCEPTED });
    expect(await db.listing.count({ where: { workId: work.id } })).toEqual(0);
  });
  it('allows only accountable moderation after a first bid, even when the bidder was subsequently voided', async () => {
    const db = ctx.prisma,
      { listings, bids } = commerceServices(db),
      owner = await commerceActor(db),
      buyer = await commerceActor(db),
      admin = await commerceActor(db, 'ADMIN'),
      work = await commerceWork(db, owner);
    const lot = await listings.create(owner, work.id, immediateAuction);
    expect(
      (await listings.getPublicLot(work.publicId, owner))?.viewer?.canCancel,
    ).toBe(true);
    await bids.placeBid(buyer, lot.id, bidInput(1000));
    await db.bid.updateMany({
      where: { listingId: lot.id },
      data: { voidedAt: new Date(), voidReason: 'test moderation' },
    });
    await db.listing.update({
      where: { id: lot.id },
      data: { bidCount: 0, currentPriceMinor: 1000 },
    });
    expect(
      (await listings.getPublicLot(work.publicId, owner))?.viewer?.canCancel,
    ).toBe(false);
    await expect(listings.cancelByAuthor(owner, lot.id)).rejects.toMatchObject({
      apiCode: ApiErrorCode.CONFLICT,
    });
    await expect(
      listings.removeByAdmin(owner, lot.id, { reason: 'unprivileged' }),
    ).rejects.toMatchObject({ status: 403 });
    await listings.removeByAdmin(admin, lot.id, {
      reason: 'explicit moderator decision',
    });
    expect(
      await db.auditEvent.count({
        where: {
          targetId: lot.id,
          actorUserId: admin.sub,
          reason: 'explicit moderator decision',
        },
      }),
    ).toBe(1);
    expect(await db.bid.count({ where: { listingId: lot.id } })).toBe(1);
  });
});
