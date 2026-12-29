import { Injectable } from '@nestjs/common';
import type {
  AuthorModerationInput,
  SellerProfileCreateRequest,
  SellerProfileUpdateRequest,
} from '@bidplace/contracts';
import type { Prisma } from '@bidplace/database';
import { PrismaService, runTradeMutation } from '../core/database';
import { restrictTrade } from '../commerce/trade-moderation';
import { assertActiveAdmin } from '../admin/admin-authorization';
import {
  assertReadyMedia,
  retireStagingAssets,
  schedulePublication,
  scheduleRevocation,
} from '../core/media/publication';
import {
  assertAuthorOwner,
  assertNoActiveSale,
  assertVerifiedActor,
  assertVersion,
  notFound,
  requireEditableAuthor,
  staleContent,
  stateConflict,
  type MutationActor,
} from '../products/product-write-guard';
import {
  latestModerationReason,
  recordStatusChange,
} from '../products/moderation-history';
import { authorOwnerSelect, mapOwnerAuthor } from './seller-profile.mapper';

const authorData = (input: SellerProfileCreateRequest) => ({
  ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
  ...(input.country !== undefined ? { country: input.country } : {}),
  ...(input.city !== undefined ? { city: input.city } : {}),
  ...(input.discipline !== undefined ? { discipline: input.discipline } : {}),
  ...(input.biography !== undefined ? { bio: input.biography } : {}),
  ...(input.telegramUrl !== undefined
    ? { telegramUrl: input.telegramUrl }
    : {}),
  ...(input.instagramUrl !== undefined
    ? { instagramUrl: input.instagramUrl }
    : {}),
  ...(input.websiteUrl !== undefined ? { websiteUrl: input.websiteUrl } : {}),
  ...(input.publicEmail !== undefined
    ? { publicEmail: input.publicEmail }
    : {}),
});
// A single owner for profile edits, review and publication. Media jobs carry external work beyond the transaction.
@Injectable()
export class SellersService {
  constructor(private readonly prisma: PrismaService) {}

  private async ownerView(
    tx: Pick<Prisma.TransactionClient, 'author' | 'auditEvent'>,
    id: string,
  ) {
    const author = await tx.author.findUniqueOrThrow({
      where: { id },
      select: authorOwnerSelect,
    });
    return mapOwnerAuthor(
      author,
      await latestModerationReason(tx, 'AUTHOR', id),
    );
  }
  async getMine(userId: string) {
    const author = await this.prisma.author.findUnique({
      where: { userId },
      select: authorOwnerSelect,
    });
    if (!author) notFound();
    return {
      sellerProfile: mapOwnerAuthor(
        author,
        await latestModerationReason(this.prisma, 'AUTHOR', author.id),
      ),
    };
  }
  async create(actor: MutationActor, input: SellerProfileCreateRequest) {
    return runTradeMutation(this.prisma, async (tx) => {
      await assertVerifiedActor(tx, actor.id, actor.sessionVersion);
      // Retry of "Become an author" recovers the existing profile and never overwrites it.
      const existing = await tx.author.findUnique({
        where: { userId: actor.id },
        select: { id: true },
      });
      if (existing)
        return { sellerProfile: await this.ownerView(tx, existing.id) };
      const author = await tx.author.create({
        data: { ...authorData(input), userId: actor.id },
        select: { id: true },
      });
      return { sellerProfile: await this.ownerView(tx, author.id) };
    });
  }
  async update(actor: MutationActor, input: SellerProfileUpdateRequest) {
    return runTradeMutation(this.prisma, async (tx) => {
      const author = await requireEditableAuthor(
        tx,
        actor.id,
        input.expectedVersion,
        actor.sessionVersion,
      );
      const updated = await tx.author.updateMany({
        where: { id: author.id, contentVersion: input.expectedVersion },
        data: { ...authorData(input), contentVersion: { increment: 1 } },
      });
      if (updated.count !== 1) staleContent();
      return { sellerProfile: await this.ownerView(tx, author.id) };
    });
  }
  private async assertRequirements(
    tx: Prisma.TransactionClient,
    authorId: string,
  ) {
    const author = await tx.author.findUniqueOrThrow({
      where: { id: authorId },
      include: {
        user: { select: { slug: true, status: true, emailVerifiedAt: true } },
      },
    });
    if (
      !author.fullName?.trim() ||
      !author.country ||
      !author.bio?.trim() ||
      !author.discipline?.trim() ||
      !author.user.slug ||
      author.user.status !== 'ACTIVE' ||
      !author.user.emailVerifiedAt
    )
      stateConflict();
    await assertReadyMedia(tx, { kind: 'author', authorId });
  }
  async submit(actor: MutationActor, expectedVersion: number) {
    return runTradeMutation(this.prisma, async (tx) => {
      const author = await requireEditableAuthor(
        tx,
        actor.id,
        expectedVersion,
        actor.sessionVersion,
      );
      await this.assertRequirements(tx, author.id);
      await retireStagingAssets(tx, { kind: 'author', authorId: author.id });
      await tx.author.update({
        where: { id: author.id },
        data: { status: 'PENDING_REVIEW', contentVersion: { increment: 1 } },
      });
      await recordStatusChange(
        tx,
        actor.id,
        'AUTHOR',
        author.id,
        'AUTHOR_SUBMITTED',
        author.status,
        'PENDING_REVIEW',
      );
      return { sellerProfile: await this.ownerView(tx, author.id) };
    });
  }
  async withdraw(actor: MutationActor, expectedVersion: number) {
    return runTradeMutation(this.prisma, async (tx) => {
      const author = await assertAuthorOwner(
        tx,
        actor.id,
        actor.sessionVersion,
      );
      assertVersion(author.contentVersion, expectedVersion);
      if (!['APPROVED', 'PENDING_REVIEW'].includes(author.status))
        stateConflict();
      await assertNoActiveSale(tx, { authorId: author.id });
      await tx.author.update({
        where: { id: author.id },
        data: { status: 'DRAFT', contentVersion: { increment: 1 } },
      });
      await scheduleRevocation(tx, { kind: 'author', authorId: author.id });
      await recordStatusChange(
        tx,
        actor.id,
        'AUTHOR',
        author.id,
        'AUTHOR_WITHDRAWN',
        author.status,
        'DRAFT',
      );
      return { sellerProfile: await this.ownerView(tx, author.id) };
    });
  }
  async moderate(
    actor: MutationActor,
    id: string,
    input: AuthorModerationInput,
  ) {
    return runTradeMutation(this.prisma, async (tx) => {
      await assertActiveAdmin(tx, actor);
      const author = await tx.author.findUnique({ where: { id } });
      if (!author) notFound();
      assertVersion(author.contentVersion, input.expectedVersion);
      const target = input.status;
      if (target === 'APPROVED') {
        if (author.status !== 'PENDING_REVIEW' && author.status !== 'SUSPENDED')
          stateConflict();
        await this.assertRequirements(tx, id);
      } else {
        const reason = input.reason?.trim();
        if (
          !reason ||
          author.status === target ||
          (target === 'DRAFT' &&
            author.status !== 'PENDING_REVIEW' &&
            author.status !== 'SUSPENDED')
        )
          stateConflict();
        await restrictTrade(tx, actor.id, { authorId: id }, reason);
      }
      await tx.author.update({
        where: { id },
        data: {
          status: target,
          contentVersion: { increment: 1 },
          ...(target === 'APPROVED' ? { publishedAt: new Date() } : {}),
        },
      });
      if (target === 'APPROVED')
        await schedulePublication(tx, { kind: 'author', authorId: id });
      else await scheduleRevocation(tx, { kind: 'author', authorId: id });
      await recordStatusChange(
        tx,
        actor.id,
        'AUTHOR',
        id,
        'AUTHOR_REVIEW',
        author.status,
        target,
        input.reason ?? null,
      );
      return this.ownerView(tx, id);
    });
  }
  // Called by account-ban owner in its existing trade mutation. Never reject a ban because of an open sale.
  async suspendForAccountBan(
    tx: Prisma.TransactionClient,
    userId: string,
    actorId: string,
    reason: string,
  ): Promise<void> {
    const author = await tx.author.findUnique({ where: { userId } });
    if (!author) return;
    if (author.status !== 'SUSPENDED') {
      await tx.author.update({
        where: { id: author.id },
        data: { status: 'SUSPENDED', contentVersion: { increment: 1 } },
      });
      await recordStatusChange(
        tx,
        actorId,
        'AUTHOR',
        author.id,
        'AUTHOR_BANNED',
        author.status,
        'SUSPENDED',
        reason,
      );
    }
    await scheduleRevocation(tx, { kind: 'author', authorId: author.id });
  }
}
