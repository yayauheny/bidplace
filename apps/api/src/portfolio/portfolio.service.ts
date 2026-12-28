import { Injectable } from '@nestjs/common';
import type {
  PortfolioAuthorsQuery,
  PortfolioWorksQuery,
  PortfolioCabinetWorksQuery,
} from '@bidplace/contracts';
import type { Prisma } from '@bidplace/database';
import { PrismaService } from '../core/database';
import { toMediaAsset } from '../core/media/media.mapper';
import {
  authorOwnerSelect,
  mapPublicAuthor,
  authorCardSelect,
  mapAuthorCard,
} from '../sellers/seller-profile.mapper';
import {
  mapPublicWork,
  mapStoryBlocks,
  mapWorkListItem,
  workListSelect,
  workOwnerSelect,
} from '../products/products.mapper';
import {
  publicAuthorWhere,
  publicWorkWhere,
} from '../products/public-visibility';
import { notFound } from '../products/product-write-guard';
import { escapeLikePattern } from '../products/products-catalog.query';

const compact = <T>(values: (T | null)[]) =>
  values.filter((value): value is T => value !== null);
const contains = (value: string) => ({
  contains: escapeLikePattern(value),
  mode: 'insensitive' as const,
});
const pageMeta = (page: number, limit: number, size: number) => ({
  page,
  limit,
  hasMore: size > limit,
});
const pageArgs = (page: number, limit: number) => ({
  skip: (page - 1) * limit,
  take: limit + 1,
});
function workFilter(query: PortfolioWorksQuery): Prisma.WorkWhereInput {
  const categories = [
    ...new Set([
      ...(query.categories ?? []),
      ...(query.category ? [query.category] : []),
    ]),
  ];
  const extra: Prisma.WorkWhereInput[] = [];
  if (categories.length) extra.push({ categoryId: { in: categories } });
  if (query.author)
    extra.push({
      author: {
        OR: [
          { user: { slug: query.author } },
          { fullName: contains(query.author) },
        ],
      },
    });
  if (query.q)
    extra.push({
      OR: [
        { title: contains(query.q) },
        { materials: contains(query.q) },
        { author: { fullName: contains(query.q) } },
      ],
    });
  if (query.materials?.length)
    extra.push({
      OR: query.materials.map((value) => ({ materials: contains(value) })),
    });
  return { AND: [publicWorkWhere, ...extra] };
}
const workOrder = (
  sort: 'newest' | 'oldest',
): [
  Prisma.WorkOrderByWithRelationInput,
  Prisma.WorkOrderByWithRelationInput,
] => {
  const direction = sort === 'oldest' ? 'asc' : 'desc';
  return [{ publishedAt: direction }, { id: direction }];
};
@Injectable()
export class PortfolioService {
  constructor(private readonly prisma: PrismaService) {}
  private async works(query: PortfolioWorksQuery, authorId?: string) {
    const rows = await this.prisma.work.findMany({
      where: { AND: [workFilter(query), ...(authorId ? [{ authorId }] : [])] },
      orderBy: workOrder(query.sort),
      ...pageArgs(query.page, query.limit),
      select: workListSelect,
    });
    return {
      works: compact(rows.slice(0, query.limit).map(mapWorkListItem)),
      pagination: pageMeta(query.page, query.limit, rows.length),
    };
  }
  listWorks(query: PortfolioWorksQuery) {
    return this.works(query);
  }
  async getWork(publicId: string) {
    const row = await this.prisma.work.findFirst({
      where: { AND: [publicWorkWhere, { publicId }] },
      select: workOwnerSelect,
    });
    if (!row) notFound();
    const mapped = mapPublicWork(row);
    const author = mapPublicAuthor(row.author);
    if (!mapped || !author) notFound();
    const related = await this.prisma.work.findMany({
      where: {
        AND: [publicWorkWhere, { id: { not: row.id }, authorId: row.authorId }],
      },
      orderBy: workOrder('newest'),
      take: 8,
      select: workListSelect,
    });
    return {
      work: {
        ...mapped.work,
        creationStory: { blocks: mapStoryBlocks(row) },
        storyImages: mapped.storyImages,
      },
      author,
      relatedWorks: compact(related.map(mapWorkListItem)),
    };
  }
  async listAuthors(query: PortfolioAuthorsQuery) {
    const extra: Prisma.AuthorWhereInput[] = [];
    if (query.q)
      extra.push({
        OR: [
          { fullName: contains(query.q) },
          { user: { slug: contains(query.q) } },
        ],
      });
    if (query.city)
      extra.push({ city: { equals: query.city, mode: 'insensitive' } });
    if (query.tag)
      extra.push({ discipline: { equals: query.tag, mode: 'insensitive' } });
    const rows = await this.prisma.author.findMany({
      where: { AND: [publicAuthorWhere, ...extra] },
      orderBy:
        query.sort === 'name'
          ? [{ fullName: 'asc' }, { id: 'asc' }]
          : [{ publishedAt: 'desc' }, { id: 'desc' }],
      ...pageArgs(query.page, query.limit),
      select: authorCardSelect,
    });
    const authors = compact(rows.slice(0, query.limit).map(mapAuthorCard));
    const counts = authors.length
      ? await this.prisma.work.groupBy({
          by: ['authorId'],
          where: {
            AND: [
              publicWorkWhere,
              { authorId: { in: authors.map((author) => author.id) } },
            ],
          },
          _count: { _all: true },
        })
      : [];
    const byId = new Map(counts.map((row) => [row.authorId, row._count._all]));
    return {
      authors: authors.map((author) => ({
        author,
        workCount: byId.get(author.id) ?? 0,
      })),
      pagination: pageMeta(query.page, query.limit, rows.length),
    };
  }
  async getAuthor(slug: string, query: PortfolioWorksQuery) {
    const row = await this.prisma.author.findFirst({
      where: { AND: [publicAuthorWhere, { user: { slug } }] },
      select: authorOwnerSelect,
    });
    if (!row) notFound();
    const author = mapPublicAuthor(row);
    if (!author) notFound();
    return { author, ...(await this.works(query, row.id)) };
  }
  async home() {
    const [works, authors] = await Promise.all([
      this.prisma.work.findMany({
        where: publicWorkWhere,
        orderBy: workOrder('newest'),
        take: 12,
        select: workListSelect,
      }),
      this.prisma.author.findMany({
        where: publicAuthorWhere,
        orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
        take: 8,
        select: authorCardSelect,
      }),
    ]);
    return {
      newWorks: compact(works.map(mapWorkListItem)),
      newAuthors: compact(authors.map(mapAuthorCard)),
    };
  }
  async facets() {
    const [materials, cities, tags] = await Promise.all([
      this.prisma.work.groupBy({
        where: { AND: [publicWorkWhere, { materials: { not: null } }] },
        by: ['materials'],
        orderBy: { materials: 'asc' },
        take: 100,
      }),
      this.prisma.author.groupBy({
        where: { AND: [publicAuthorWhere, { city: { not: null } }] },
        by: ['city'],
        orderBy: { city: 'asc' },
        take: 100,
      }),
      this.prisma.author.groupBy({
        where: { AND: [publicAuthorWhere, { discipline: { not: null } }] },
        by: ['discipline'],
        orderBy: { discipline: 'asc' },
        take: 100,
      }),
    ]);
    const clean = (values: (string | null)[], max: number) =>
      [
        ...new Set(
          compact(values)
            .map((value) => value.trim())
            .filter((value) => value.length > 0 && value.length <= max),
        ),
      ].slice(0, 100);
    return {
      materials: clean(
        compact(materials.map((row) => row.materials)).flatMap((value) =>
          value.split(/[,;\n]/),
        ),
        80,
      ),
      cities: clean(
        cities.map((row) => row.city),
        160,
      ),
      tags: clean(
        tags.map((row) => row.discipline),
        160,
      ),
    };
  }
  async cabinetWorks(userId: string, query: PortfolioCabinetWorksQuery) {
    const rows = await this.prisma.work.findMany({
      where: {
        deletedAt: null,
        author: { userId, user: { status: 'ACTIVE' } },
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      ...pageArgs(query.page, query.limit),
      select: workListSelect,
    });
    const visible = rows.slice(0, query.limit);
    const ids = visible.map((row) => row.id);
    const [reasons, published] = await Promise.all([
      this.prisma.auditEvent.findMany({
        where: {
          targetType: 'WORK',
          targetId: { in: ids },
          newStatus: { not: null },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        distinct: ['targetId'],
        select: { targetId: true, reason: true },
      }),
      this.prisma.work.findMany({
        where: { AND: [publicWorkWhere, { id: { in: ids } }] },
        select: { id: true },
      }),
    ]);
    const byId = new Map(reasons.map((row) => [row.targetId, row.reason]));
    const publicIds = new Set(published.map((row) => row.id));
    return {
      works: visible.map((row) => ({
        id: row.id,
        publicId: row.publicId,
        title: row.title,
        status: row.status,
        contentVersion: row.contentVersion,
        publicationReady: publicIds.has(row.id),
        updatedAt: row.updatedAt.toISOString(),
        moderationMessage: byId.get(row.id) ?? null,
        coverImage: toMediaAsset(row.mediaAssets[0], 'private'),
      })),
      pagination: pageMeta(query.page, query.limit, rows.length),
    };
  }
}
