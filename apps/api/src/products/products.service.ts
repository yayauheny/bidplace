import { Injectable } from '@nestjs/common';
import {
  type ProductWriteRequest,
  type ProductUpdateRequest,
  type StoryWriteRequest,
  type WorkModerationInput,
} from '@bidplace/contracts';
import type { Prisma } from '@bidplace/database';
import {
  PrismaService,
  runTradeMutation,
  prismaUniqueTargets,
} from '../core/database';
import { PublicIdService } from '../core/public-id';
import { restrictTrade } from '../commerce/trade-moderation';
import { assertActiveAdmin } from '../admin/admin-authorization';
import {
  assertReadyMedia,
  assertStoryMedia,
  retireStagingAssets,
  schedulePublication,
  scheduleRevocation,
  retireAsset,
} from '../core/media/publication';
import {
  assertAuthorOwner,
  assertNoActiveSale,
  assertVersion,
  assertWorkOwner,
  bumpWorkVersion,
  notFound,
  requireEditableWork,
  staleContent,
  stateConflict,
  type MutationActor,
} from './product-write-guard';
import {
  latestModerationReason,
  recordStatusChange,
} from './moderation-history';
import {
  mapOwnerWork,
  mapStoryBlocks,
  workOwnerSelect,
} from './products.mapper';

const workData = (input: ProductWriteRequest) => ({
  ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
  ...(input.title !== undefined ? { title: input.title } : {}),
  ...(input.story !== undefined ? { description: input.story } : {}),
  ...(input.technique !== undefined ? { technique: input.technique } : {}),
  ...(input.materials !== undefined ? { materials: input.materials } : {}),
  ...(input.dimensions !== undefined ? { dimensions: input.dimensions } : {}),
  ...(input.year !== undefined ? { year: input.year } : {}),
  ...(input.condition !== undefined ? { condition: input.condition } : {}),
  ...(input.uniqueness !== undefined ? { editionNote: input.uniqueness } : {}),
  ...(input.provenance !== undefined ? { provenance: input.provenance } : {}),
  ...(input.deliveryInfo !== undefined
    ? { transferInfo: input.deliveryInfo }
    : {}),
});
@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly publicIds: PublicIdService,
  ) {}
  private async ownerView(
    tx: Pick<Prisma.TransactionClient, 'work' | 'auditEvent'>,
    id: string,
  ) {
    const work = await tx.work.findUniqueOrThrow({
      where: { id },
      select: workOwnerSelect,
    });
    return mapOwnerWork(work, await latestModerationReason(tx, 'WORK', id));
  }
  async getProduct(userId: string, id: string) {
    const work = await this.prisma.work.findFirst({
      where: {
        id,
        deletedAt: null,
        author: { userId, user: { status: 'ACTIVE' } },
      },
      select: workOwnerSelect,
    });
    if (!work) notFound();
    return {
      product: mapOwnerWork(
        work,
        await latestModerationReason(this.prisma, 'WORK', id),
      ),
    };
  }
  async listProducts(userId: string, page: number, limit: number) {
    const works = await this.prisma.work.findMany({
      where: {
        deletedAt: null,
        author: { userId, user: { status: 'ACTIVE' } },
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit + 1,
      select: workOwnerSelect,
    });
    const visible = works.slice(0, limit);
    const reasons = await this.prisma.auditEvent.findMany({
      where: {
        targetType: 'WORK',
        targetId: { in: visible.map((work) => work.id) },
        newStatus: { not: null },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      distinct: ['targetId'],
      select: { targetId: true, reason: true },
    });
    const byId = new Map(
      reasons.map((reason) => [reason.targetId, reason.reason]),
    );
    return {
      products: visible.map((work) =>
        mapOwnerWork(work, byId.get(work.id) ?? null),
      ),
      pagination: { page, limit, hasMore: works.length > limit },
    };
  }
  private async assertCategory(
    tx: Prisma.TransactionClient,
    categoryId?: string | null,
  ) {
    if (
      categoryId &&
      !(await tx.category.findFirst({
        where: { id: categoryId, active: true },
        select: { id: true },
      }))
    )
      stateConflict();
  }
  async create(actor: MutationActor, input: ProductWriteRequest) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await runTradeMutation(this.prisma, async (tx) => {
          const author = await assertAuthorOwner(
            tx,
            actor.id,
            actor.sessionVersion,
          );
          if (author.status !== 'APPROVED') stateConflict();
          if (input.draftId) {
            const existing = await tx.work.findUnique({
              where: { id: input.draftId },
              select: { id: true, authorId: true, deletedAt: true },
            });
            if (existing) {
              if (existing.authorId !== author.id || existing.deletedAt)
                stateConflict();
              return { product: await this.ownerView(tx, existing.id) };
            }
          }
          await this.assertCategory(tx, input.categoryId);
          const created = await tx.work.create({
            data: {
              ...workData(input),
              ...(input.draftId ? { id: input.draftId } : {}),
              authorId: author.id,
              publicId: this.publicIds.generate(),
            },
            select: { id: true },
          });
          return { product: await this.ownerView(tx, created.id) };
        });
      } catch (error) {
        if (
          !prismaUniqueTargets(error).some(
            (target) =>
              target === 'public_id' ||
              target === 'publicId' ||
              target === 'works_public_id_key',
          )
        )
          throw error;
        if (attempt === 2) stateConflict();
      }
    }
    return stateConflict();
  }
  async update(actor: MutationActor, id: string, input: ProductUpdateRequest) {
    return runTradeMutation(this.prisma, async (tx) => {
      await requireEditableWork(
        tx,
        actor.id,
        id,
        input.expectedVersion,
        actor.sessionVersion,
      );
      await this.assertCategory(tx, input.categoryId);
      const updated = await tx.work.updateMany({
        where: { id, contentVersion: input.expectedVersion },
        data: { ...workData(input), contentVersion: { increment: 1 } },
      });
      if (updated.count !== 1) staleContent();
      return { product: await this.ownerView(tx, id) };
    });
  }
  async replaceCreationStory(
    actor: MutationActor,
    id: string,
    input: StoryWriteRequest,
  ) {
    return runTradeMutation(this.prisma, async (tx) => {
      await requireEditableWork(
        tx,
        actor.id,
        id,
        input.expectedVersion,
        actor.sessionVersion,
      );
      await assertStoryMedia(
        tx,
        id,
        input.blocks.flatMap((block) =>
          block.type === 'IMAGE' ? [block.mediaAssetId] : [],
        ),
      );
      // Replacement stays in the work transaction. Block IDs are presentation keys, never authorization.
      await tx.workStoryBlock.deleteMany({ where: { workId: id } });
      if (input.blocks.length)
        await tx.workStoryBlock.createMany({
          data: input.blocks.map((block, position) => ({
            workId: id,
            position,
            type: block.type,
            ...(block.type === 'IMAGE'
              ? {
                  mediaAssetId: block.mediaAssetId,
                  altText: block.altText ?? null,
                }
              : { text: block.text }),
          })),
        });
      const work = await bumpWorkVersion(tx, id, input.expectedVersion);
      const blocks = await tx.workStoryBlock.findMany({
        where: { workId: id },
        orderBy: { position: 'asc' },
      });
      return {
        contentVersion: work.contentVersion,
        blocks: mapStoryBlocks({ storyBlocks: blocks }),
      };
    });
  }
  private async assertRequirements(tx: Prisma.TransactionClient, id: string) {
    const work = await tx.work.findUniqueOrThrow({
      where: { id },
      include: {
        author: {
          include: {
            user: { select: { status: true, emailVerifiedAt: true } },
          },
        },
      },
    });
    if (
      work.deletedAt ||
      !work.title?.trim() ||
      !work.categoryId ||
      work.author.status !== 'APPROVED' ||
      work.author.user.status !== 'ACTIVE' ||
      !work.author.user.emailVerifiedAt
    )
      stateConflict();
    await this.assertCategory(tx, work.categoryId);
    await assertReadyMedia(tx, { kind: 'work', workId: id });
  }
  async submit(actor: MutationActor, id: string, expectedVersion: number) {
    return runTradeMutation(this.prisma, async (tx) => {
      const work = await requireEditableWork(
        tx,
        actor.id,
        id,
        expectedVersion,
        actor.sessionVersion,
      );
      await this.assertRequirements(tx, id);
      await retireStagingAssets(tx, { kind: 'work', workId: id });
      await tx.work.update({
        where: { id },
        data: { status: 'PENDING_REVIEW', contentVersion: { increment: 1 } },
      });
      await recordStatusChange(
        tx,
        actor.id,
        'WORK',
        id,
        'WORK_SUBMITTED',
        work.status,
        'PENDING_REVIEW',
      );
      return { product: await this.ownerView(tx, id) };
    });
  }
  private async ownerTransition(
    actor: MutationActor,
    id: string,
    expectedVersion: number,
    action: 'withdraw' | 'hide' | 'unhide' | 'remove',
  ) {
    return runTradeMutation(this.prisma, async (tx) => {
      const work = await assertWorkOwner(
        tx,
        actor.id,
        id,
        actor.sessionVersion,
      );
      assertVersion(work.contentVersion, expectedVersion);
      await assertNoActiveSale(tx, { workId: id });
      if (
        action === 'withdraw' &&
        !['APPROVED', 'PENDING_REVIEW'].includes(work.status)
      )
        stateConflict();
      if (action === 'hide' && work.status !== 'APPROVED') stateConflict();
      if (action === 'unhide' && work.status !== 'ARCHIVED') stateConflict();
      const target =
        action === 'withdraw' || action === 'unhide' ? 'DRAFT' : 'ARCHIVED';
      if (action !== 'remove' && work.author.status !== 'APPROVED')
        stateConflict();
      // A completed or failed order retains the work and its exact referenced media (never hard delete).
      await tx.work.update({
        where: { id },
        data: {
          status: target,
          contentVersion: { increment: 1 },
          ...(action === 'remove' ? { deletedAt: new Date() } : {}),
        },
      });
      if (action === 'remove') {
        const assets = await tx.mediaAsset.findMany({
          where: { workId: id, state: { not: 'RETIRED' } },
        });
        for (const asset of assets) await retireAsset(tx, asset);
      } else await scheduleRevocation(tx, { kind: 'work', workId: id });
      await recordStatusChange(
        tx,
        actor.id,
        'WORK',
        id,
        `WORK_${action.toUpperCase()}`,
        work.status,
        target,
      );
      return { product: await this.ownerView(tx, id) };
    });
  }
  withdraw(actor: MutationActor, id: string, version: number) {
    return this.ownerTransition(actor, id, version, 'withdraw');
  }
  hide(actor: MutationActor, id: string, version: number) {
    return this.ownerTransition(actor, id, version, 'hide');
  }
  unhide(actor: MutationActor, id: string, version: number) {
    return this.ownerTransition(actor, id, version, 'unhide');
  }
  async remove(actor: MutationActor, id: string, version: number) {
    await this.ownerTransition(actor, id, version, 'remove');
  }
  async moderate(actor: MutationActor, id: string, input: WorkModerationInput) {
    return runTradeMutation(this.prisma, async (tx) => {
      await assertActiveAdmin(tx, actor);
      const work = await tx.work.findFirst({ where: { id, deletedAt: null } });
      if (!work) notFound();
      assertVersion(work.contentVersion, input.expectedVersion);
      if (input.status === 'APPROVED') {
        if (work.status !== 'PENDING_REVIEW') stateConflict();
        await assertNoActiveSale(tx, { workId: id });
        await this.assertRequirements(tx, id);
      } else {
        const reason = input.reason?.trim();
        if (
          !reason ||
          work.status === input.status ||
          (input.status === 'DRAFT' && work.status !== 'PENDING_REVIEW')
        )
          stateConflict();
        await restrictTrade(tx, actor.id, { workId: id }, reason);
      }
      await tx.work.update({
        where: { id },
        data: {
          status: input.status,
          contentVersion: { increment: 1 },
          ...(input.status === 'APPROVED' ? { publishedAt: new Date() } : {}),
        },
      });
      if (input.status === 'APPROVED')
        await schedulePublication(tx, { kind: 'work', workId: id });
      else await scheduleRevocation(tx, { kind: 'work', workId: id });
      await recordStatusChange(
        tx,
        actor.id,
        'WORK',
        id,
        'WORK_REVIEW',
        work.status,
        input.status,
        input.reason ?? null,
      );
      return this.ownerView(tx, id);
    });
  }
}
