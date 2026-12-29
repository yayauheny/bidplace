import {
  ApiErrorCode,
  COMMERCE_LIMITS,
  reportSchema,
  type AuthPrincipal,
  type CreateReportRequest,
  type ResolveReportRequest,
  type Report,
} from '@bidplace/contracts';
import type { Prisma } from '@bidplace/database';
import { Injectable, NotFoundException } from '@nestjs/common';
import { RateLimitService } from '../antifraud';
import { assertActiveAdmin } from '../admin/admin-authorization';
import { PrismaService, runTradeMutation } from '../core/database';
import { AppException } from '../core/errors';
import { dbNow } from '../core/time';
import { olderThan } from './commerce-cursor';
import { partyWhere, orderNotFound, verifiedOrderActor } from './order-view';

const reportOrder = {
  select: { publicId: true, buyerUserId: true },
} as const;
type ReportRow = Prisma.OrderReportGetPayload<{
  include: { order: typeof reportOrder };
}>;
function reportView(row: ReportRow): Report {
  return reportSchema.parse({
    id: row.id,
    orderPublicId: row.order.publicId,
    reason: row.reason,
    text: row.text,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
  });
}
function refused(message: string): never {
  throw new AppException({ code: ApiErrorCode.CONFLICT, status: 409, message });
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly limits: RateLimitService,
  ) {}
  create(auth: AuthPrincipal, publicId: string, input: CreateReportRequest) {
    return runTradeMutation(this.prisma, async (tx) => {
      await verifiedOrderActor(tx, auth);
      const now = await dbNow(tx),
        order = await tx.order.findFirst({
          where: { publicId, ...partyWhere(auth.sub) },
          select: { id: true, completedAt: true, failedAt: true, status: true },
        });
      if (!order) return orderNotFound();
      const closedAt = order.completedAt ?? order.failedAt;
      if (
        order.status !== 'ACTIVE' &&
        (!closedAt ||
          +now - +closedAt > COMMERCE_LIMITS.reportWindowDays * 86_400_000)
      )
        return refused('Report window has closed');
      if (
        await tx.orderReport.findFirst({
          where: {
            orderId: order.id,
            reporterUserId: auth.sub,
            status: 'OPEN',
          },
          select: { id: true },
        })
      )
        return refused('An open report already exists');
      // Charge only new, authorized reports. The counter and report commit together under the trade gate.
      if (
        !(await this.limits.consume(
          'commerce:report',
          auth.sub,
          5,
          3_600_000,
          tx,
        ))
      )
        throw new AppException({
          status: 429,
          code: ApiErrorCode.RATE_LIMITED,
          message: 'Too many reports this hour',
        });
      return reportView(
        await tx.orderReport.create({
          data: {
            orderId: order.id,
            reporterUserId: auth.sub,
            reason: input.reason,
            text: input.text ?? null,
            createdAt: now,
          },
          include: { order: reportOrder },
        }),
      );
    });
  }
  list(
    auth: AuthPrincipal,
    q: {
      status?: Report['status'] | undefined;
      cursor?: string | undefined;
      limit?: number | undefined;
    },
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        await assertActiveAdmin(tx, {
          id: auth.sub,
          sessionVersion: auth.sessionVersion,
        });
        const limit = q.limit ?? 20;
        const cursor = q.cursor
          ? await tx.orderReport.findUnique({
              where: { id: q.cursor },
              select: { id: true, createdAt: true },
            })
          : null;
        if (q.cursor && !cursor) return { reports: [], nextCursor: null };
        const rows = await tx.orderReport.findMany({
          where: {
            ...(q.status ? { status: q.status } : {}),
            ...olderThan(cursor),
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: limit + 1,
          include: { order: reportOrder },
        });
        return {
          reports: rows.slice(0, limit).map((r) => ({
            ...reportView(r),
            reporterRole:
              r.reporterUserId === r.order.buyerUserId ? 'buyer' : 'seller',
            adminNote: r.resolutionNote,
          })),
          nextCursor: rows.length > limit ? rows[limit - 1]!.id : null,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  resolve(auth: AuthPrincipal, id: string, input: ResolveReportRequest) {
    return runTradeMutation(this.prisma, async (tx) => {
      await verifiedOrderActor(tx, auth);
      await assertActiveAdmin(tx, {
        id: auth.sub,
        sessionVersion: auth.sessionVersion,
      });
      const row = await tx.orderReport.findUnique({
        where: { id },
        include: { order: reportOrder },
      });
      if (!row) throw new NotFoundException('Report not found');
      if (row.status !== 'OPEN') {
        if (
          row.status === input.status &&
          row.resolutionNote === input.adminNote &&
          row.resolvedById === auth.sub
        )
          return reportView(row);
        return refused('Report already resolved');
      }
      const now = await dbNow(tx);
      const updated = await tx.orderReport.update({
        where: { id, status: 'OPEN' },
        data: {
          status: input.status,
          resolvedAt: now,
          resolvedById: auth.sub,
          resolutionNote: input.adminNote,
        },
        include: { order: reportOrder },
      });
      await tx.auditEvent.create({
        data: {
          actorUserId: auth.sub,
          targetType: 'ORDER_REPORT',
          targetId: id,
          action: 'REPORT_RESOLVE',
          oldStatus: 'OPEN',
          newStatus: input.status,
          reason: input.adminNote,
          createdAt: now,
        },
      });
      return reportView(updated);
    });
  }
}
