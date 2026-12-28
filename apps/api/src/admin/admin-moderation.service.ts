import {
  encodeAdminModerationCursor,
  encodeAdminQueueCursor,
  parseAdminModerationCursor,
  parseAdminQueueCursor,
  type AdminHistoryQuery,
  type AdminProductStatusUpdateRequest,
  type AdminQueueQuery,
  type AdminSellerStatusUpdateRequest,
  type AuthPrincipal,
} from '@bidplace/contracts';
import type { Prisma } from '@bidplace/database';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../core/database';
import {
  authorOwnerSelect,
  mapOwnerAuthor,
} from '../sellers/seller-profile.mapper';
import { SellersService } from '../sellers/sellers.service';
import { workOwnerSelect, mapOwnerWork } from '../products/products.mapper';
import { ProductsService } from '../products/products.service';
import { latestModerationReason } from '../products/moderation-history';
import { inSaleWhere } from '../products/product-write-guard';
import { escapeLikePattern } from '../products/products-catalog.query';
import { assertActiveAdmin, type AdminActor } from './admin-authorization';

type Resource = 'AUTHOR' | 'WORK';
const queueOrder = [{ updatedAt: 'asc' }, { id: 'asc' }] as const;
const currentFields = {
  id: true,
  status: true,
  contentVersion: true,
  updatedAt: true,
  publishedAt: true,
} as const;
const thumbnailFields = {
  id: true,
  kind: true,
  state: true,
  position: true,
} as const;
const readyPreview = {
  state: 'READY',
  objects: { some: { state: 'READY', tier: 'PRIVATE', variant: 'PREVIEW' } },
} satisfies Prisma.MediaAssetWhereInput;

function actorOf(auth: AuthPrincipal): AdminActor {
  if (auth.role !== 'admin')
    throw new ForbiddenException('Admin access required');
  return { id: auth.sub, sessionVersion: auth.sessionVersion };
}
function cursorWhere(query: AdminQueueQuery) {
  if (!query.cursor) return {};
  const cursor = parseAdminQueueCursor(query.cursor);
  if (!cursor) throw new BadRequestException('Invalid moderation cursor');
  const updatedAt = new Date(cursor.updatedAt);
  return {
    OR: [
      { updatedAt: { gt: updatedAt } },
      { updatedAt, id: { gt: cursor.id } },
    ],
  };
}
function literalSearch(search: string) {
  return { contains: escapeLikePattern(search), mode: 'insensitive' as const };
}
function queuePage<T extends { id: string; updatedAt: Date }, U>(
  rows: T[],
  limit: number,
  map: (row: T) => U,
) {
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(map),
    nextCursor:
      rows.length > limit && last
        ? encodeAdminQueueCursor({
            updatedAt: last.updatedAt.toISOString(),
            id: last.id,
          })
        : null,
  };
}
function timestamps(row: { updatedAt: Date; publishedAt: Date | null }) {
  return {
    updatedAt: row.updatedAt.toISOString(),
    publishedAt: row.publishedAt?.toISOString() ?? null,
  };
}

function authorSummary(author: {
  id: string;
  fullName: string | null;
  user: { slug: string | null };
}) {
  return { id: author.id, fullName: author.fullName, slug: author.user.slug };
}

@Injectable()
export class AdminModerationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sellers: SellersService,
    private readonly products: ProductsService,
  ) {}

  async summaries(
    auth: AuthPrincipal,
    resource: Resource,
    query: AdminQueueQuery,
  ) {
    await assertActiveAdmin(this.prisma, actorOf(auth));
    const cursor = cursorWhere(query);
    if (resource === 'AUTHOR') {
      if (query.filter === 'ARCHIVED')
        throw new BadRequestException('Invalid author filter');
      const search = query.search ? literalSearch(query.search) : null;
      const rows = await this.prisma.author.findMany({
        where: {
          AND: [
            query.filter === 'ALL' ? {} : { status: query.filter },
            cursor,
            search
              ? { OR: [{ fullName: search }, { user: { slug: search } }] }
              : {},
          ],
        },
        orderBy: [...queueOrder],
        take: query.limit + 1,
        select: {
          ...currentFields,
          fullName: true,
          mediaAssets: {
            where: { ...readyPreview, kind: 'AVATAR' },
            orderBy: { id: 'asc' },
            take: 1,
            select: thumbnailFields,
          },
        },
      });
      return queuePage(rows, query.limit, (row) => ({
        id: row.id,
        label: row.fullName,
        status: row.status,
        contentVersion: row.contentVersion,
        ...timestamps(row),
        author: null,
        thumbnail: row.mediaAssets[0] ?? null,
      }));
    }
    if (query.filter === 'SUSPENDED')
      throw new BadRequestException('Invalid work filter');
    const search = query.search ? literalSearch(query.search) : null;
    const rows = await this.prisma.work.findMany({
      where: {
        deletedAt: null,
        AND: [
          query.filter === 'ALL' ? {} : { status: query.filter },
          cursor,
          search
            ? {
                OR: [
                  { title: search },
                  { author: { fullName: search } },
                  { author: { user: { slug: search } } },
                ],
              }
            : {},
        ],
      },
      orderBy: [...queueOrder],
      take: query.limit + 1,
      select: {
        ...currentFields,
        title: true,
        author: {
          select: {
            id: true,
            fullName: true,
            user: { select: { slug: true } },
          },
        },
        mediaAssets: {
          where: { ...readyPreview, kind: 'WORK_PHOTO' },
          orderBy: [{ position: 'asc' }, { id: 'asc' }],
          take: 1,
          select: thumbnailFields,
        },
      },
    });
    return queuePage(rows, query.limit, (row) => ({
      id: row.id,
      label: row.title,
      status: row.status,
      contentVersion: row.contentVersion,
      ...timestamps(row),
      author: authorSummary(row.author),
      thumbnail: row.mediaAssets[0] ?? null,
    }));
  }

  async sellerDetail(auth: AuthPrincipal, id: string) {
    await assertActiveAdmin(this.prisma, actorOf(auth));
    const row = await this.prisma.author.findUnique({
      where: { id },
      select: authorOwnerSelect,
    });
    if (!row) throw new NotFoundException('Author not found');
    const [reason, blocking] = await Promise.all([
      latestModerationReason(this.prisma, 'AUTHOR', id),
      this.prisma.work.findFirst({
        where: { authorId: id, ...inSaleWhere },
        select: { id: true },
      }),
    ]);
    return {
      entity: mapOwnerAuthor(row, reason),
      hasBlockingSale: Boolean(blocking),
    };
  }

  async productDetail(auth: AuthPrincipal, id: string) {
    await assertActiveAdmin(this.prisma, actorOf(auth));
    const row = await this.prisma.work.findFirst({
      where: { id, deletedAt: null },
      select: {
        ...workOwnerSelect,
        category: { select: { id: true, name: true } },
      },
    });
    if (!row) throw new NotFoundException('Work not found');
    const [reason, blocking] = await Promise.all([
      latestModerationReason(this.prisma, 'WORK', id),
      this.prisma.work.findFirst({
        where: { id, ...inSaleWhere },
        select: { id: true },
      }),
    ]);
    return {
      entity: mapOwnerWork(row, reason),
      hasBlockingSale: Boolean(blocking),
      author: authorSummary(row.author),
      category: row.category,
    };
  }

  async history(
    auth: AuthPrincipal,
    resource: Resource,
    id: string,
    query: AdminHistoryQuery,
  ) {
    await assertActiveAdmin(this.prisma, actorOf(auth));
    const exists =
      resource === 'AUTHOR'
        ? await this.prisma.author.findUnique({
            where: { id },
            select: { id: true },
          })
        : await this.prisma.work.findUnique({
            where: { id },
            select: { id: true },
          });
    if (!exists) throw new NotFoundException('Moderation target not found');
    const cursor = query.cursor
      ? parseAdminModerationCursor(query.cursor)
      : null;
    if (query.cursor && !cursor)
      throw new BadRequestException('Invalid history cursor');
    const rows = await this.prisma.auditEvent.findMany({
      where: {
        targetType: resource,
        targetId: id,
        ...(cursor
          ? {
              OR: [
                { createdAt: { lt: new Date(cursor.createdAt) } },
                {
                  createdAt: new Date(cursor.createdAt),
                  id: { lt: cursor.id },
                },
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      select: {
        id: true,
        createdAt: true,
        actorUserId: true,
        actor: { select: { slug: true } },
        action: true,
        oldStatus: true,
        newStatus: true,
        reason: true,
      },
    });
    const events = rows
      .slice(0, query.limit)
      .map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
    const last = events.at(-1);
    return {
      events,
      nextCursor:
        rows.length > query.limit && last
          ? encodeAdminModerationCursor({
              createdAt: last.createdAt,
              id: last.id,
            })
          : null,
    };
  }

  updateSellerStatus(
    auth: AuthPrincipal,
    id: string,
    input: AdminSellerStatusUpdateRequest,
  ) {
    return this.sellers.moderate(actorOf(auth), id, input);
  }
  updateProductStatus(
    auth: AuthPrincipal,
    id: string,
    input: AdminProductStatusUpdateRequest,
  ) {
    return this.products.moderate(actorOf(auth), id, input);
  }
}
