import type {
  AdminUser,
  AdminUserRevokeSessionsRequest,
  AdminUserStatusUpdateRequest,
  AdminUserTradeBlockRequest,
  AuthPrincipal,
} from '@bidplace/contracts';
import type { Prisma } from '@bidplace/database';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthAbuseService, lockAuthAbuse } from '../antifraud';
import { parseUserRole, parseUserStatus } from '../core/contracts';
import { PrismaService, runTradeMutation } from '../core/database';
import { dbNow } from '../core/time';
import { SellersService } from '../sellers/sellers.service';
import { assertActiveAdmin, type AdminActor } from './admin-authorization';

const adminUserSelect = {
  id: true,
  email: true,
  displayName: true,
  role: true,
  status: true,
  tradeBlockedAt: true,
  tradeBlockReason: true,
} satisfies Prisma.UserSelect;
type AdminUserRecord = Prisma.UserGetPayload<{
  select: typeof adminUserSelect;
}>;

function mapAdminUser(user: AdminUserRecord): AdminUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: parseUserRole(user.role, user.id),
    status: parseUserStatus(user.status, user.id),
    tradeBlockedAt: user.tradeBlockedAt?.toISOString() ?? null,
    tradeBlockReason: user.tradeBlockReason,
  };
}
function actorOf(auth: AuthPrincipal): AdminActor {
  if (auth.role !== 'admin')
    throw new ForbiddenException('Admin access required');
  return { id: auth.sub, sessionVersion: auth.sessionVersion };
}

@Injectable()
export class AdminUserService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authAbuse: AuthAbuseService,
    private readonly sellers: SellersService,
  ) {}

  async lookupByEmail(
    auth: AuthPrincipal,
    email: string,
  ): Promise<{ users: AdminUser[] }> {
    await assertActiveAdmin(this.prisma, actorOf(auth));
    const user = await this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      select: adminUserSelect,
    });
    return { users: user ? [mapAdminUser(user)] : [] };
  }

  async card(auth: AuthPrincipal, userId: string): Promise<AdminUser> {
    await assertActiveAdmin(this.prisma, actorOf(auth));
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: adminUserSelect,
    });
    if (!user) throw new NotFoundException('User not found');
    return mapAdminUser(user);
  }

  private async target(
    tx: Prisma.TransactionClient,
    admin: AdminActor,
    id: string,
  ): Promise<AdminUserRecord> {
    await assertActiveAdmin(tx, admin);
    const user = await tx.user.findUnique({
      where: { id },
      select: adminUserSelect,
    });
    if (!user) throw new NotFoundException('User not found');
    if (user.id === admin.id || user.role === 'ADMIN')
      throw new ForbiddenException(
        'Admin accounts cannot be changed through emergency controls',
      );
    return user;
  }

  async updateStatus(
    auth: AuthPrincipal,
    id: string,
    input: AdminUserStatusUpdateRequest,
  ): Promise<AdminUser> {
    const actor = actorOf(auth);
    const next = input.status === 'banned' ? 'BANNED' : 'ACTIVE';
    return runTradeMutation(this.prisma, async (tx) => {
      await lockAuthAbuse(tx);
      const previous = await this.target(tx, actor, id);
      if (previous.status === next) return mapAdminUser(previous);
      const banned = next === 'BANNED';
      if (banned) await this.authAbuse.revokeAccountChallenges(tx, id);
      const updated = await tx.user.update({
        where: { id },
        data: {
          status: next,
          ...(banned ? { sessionVersion: { increment: 1 } } : {}),
        },
        select: adminUserSelect,
      });
      await tx.auditEvent.create({
        data: {
          actorUserId: actor.id,
          targetType: 'USER',
          targetId: id,
          action: banned ? 'USER_BANNED' : 'USER_UNBANNED',
          oldStatus: previous.status,
          newStatus: next,
          reason: input.reason,
        },
      });
      if (banned) {
        // Account security applies even if legacy open commerce facts exist. Commerce remains disabled until W3.
        await this.sellers.suspendForAccountBan(tx, id, actor.id, input.reason);
        await this.recordOutstandingCommerce(tx, actor.id, id);
      }
      return mapAdminUser(updated);
    });
  }

  private async recordOutstandingCommerce(
    tx: Prisma.TransactionClient,
    actorId: string,
    userId: string,
  ): Promise<void> {
    const open = ['SCHEDULED', 'LIVE'] as const;
    const [listing, bid, order] = await Promise.all([
      tx.listing.findFirst({
        where: { status: { in: [...open] }, work: { author: { userId } } },
        select: { id: true },
      }),
      tx.bid.findFirst({
        where: {
          bidderUserId: userId,
          voidedAt: null,
          listing: { status: { in: [...open] } },
        },
        select: { id: true },
      }),
      tx.order.findFirst({
        where: {
          status: 'ACTIVE',
          OR: [{ buyerUserId: userId }, { sellerUserId: userId }],
        },
        select: { id: true },
      }),
    ]);
    if (listing || bid || order)
      await tx.auditEvent.create({
        data: {
          actorUserId: actorId,
          targetType: 'USER',
          targetId: userId,
          action: 'COMMERCE_REVIEW_REQUIRED',
          reason:
            'Account banned while open commerce facts remain; review required before commerce activation.',
        },
      });
  }

  async updateTradeBlock(
    auth: AuthPrincipal,
    id: string,
    input: AdminUserTradeBlockRequest,
  ): Promise<AdminUser> {
    const actor = actorOf(auth);
    return runTradeMutation(this.prisma, async (tx) => {
      const previous = await this.target(tx, actor, id);
      const blocked = previous.tradeBlockedAt !== null;
      if (blocked === input.blocked) return mapAdminUser(previous);
      const updated = await tx.user.update({
        where: { id },
        data: {
          tradeBlockedAt: input.blocked ? await dbNow(tx) : null,
          tradeBlockReason: input.blocked ? input.reason : null,
        },
        select: adminUserSelect,
      });
      await tx.auditEvent.create({
        data: {
          actorUserId: actor.id,
          targetType: 'USER',
          targetId: id,
          action: input.blocked ? 'TRADE_BLOCKED' : 'TRADE_UNBLOCKED',
          oldStatus: blocked ? 'BLOCKED' : 'UNBLOCKED',
          newStatus: input.blocked ? 'BLOCKED' : 'UNBLOCKED',
          reason: input.reason,
        },
      });
      return mapAdminUser(updated);
    });
  }

  async revokeSessions(
    auth: AuthPrincipal,
    id: string,
    input: AdminUserRevokeSessionsRequest,
  ): Promise<AdminUser> {
    const actor = actorOf(auth);
    const eventKey = `admin:revoke-sessions:${actor.id}:${input.idempotencyKey}`;
    return runTradeMutation(this.prisma, async (tx) => {
      await lockAuthAbuse(tx);
      const previous = await this.target(tx, actor, id);
      const replay = await tx.auditEvent.findUnique({ where: { eventKey } });
      if (replay) {
        if (
          replay.actorUserId !== actor.id ||
          replay.targetType !== 'USER' ||
          replay.targetId !== id ||
          replay.action !== 'SESSIONS_REVOKED' ||
          replay.reason !== input.reason
        ) {
          throw new ConflictException('Idempotency key does not match request');
        }
        return mapAdminUser(previous);
      }
      await this.authAbuse.revokeAccountChallenges(tx, id);
      const updated = await tx.user.update({
        where: { id },
        data: { sessionVersion: { increment: 1 } },
        select: adminUserSelect,
      });
      await tx.auditEvent.create({
        data: {
          actorUserId: actor.id,
          targetType: 'USER',
          targetId: id,
          action: 'SESSIONS_REVOKED',
          oldStatus: 'SESSION',
          newStatus: 'REVOKED',
          reason: input.reason,
          eventKey,
        },
      });
      return mapAdminUser(updated);
    });
  }
}
