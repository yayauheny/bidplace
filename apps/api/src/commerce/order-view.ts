import {
  ApiErrorCode,
  type AuthPrincipal,
  type OrderDetail,
  type OrderSummary,
} from '@bidplace/contracts';
import type { Prisma } from '@bidplace/database';
import { NotFoundException } from '@nestjs/common';
import { AppException } from '../core/errors';
import { currentTradeActor } from './commerce-guards';

export type Tx = Prisma.TransactionClient;
export type StoredOrder = Prisma.OrderGetPayload<true>;
const contactsSelect = {
  contactPhone: true,
  contactTelegram: true,
  contactInstagram: true,
  contactVk: true,
} as const;
export const partyWhere = (id: string) => ({
  OR: [{ buyerUserId: id }, { sellerUserId: id }],
});
export const orderNotFound = (): never => {
  throw new NotFoundException('Order not found');
};
export function validOrderPublicId(id: string) {
  return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : orderNotFound();
}
export async function verifiedOrderActor(tx: Tx, auth: AuthPrincipal) {
  const actor = await currentTradeActor(tx, auth);
  if (!actor.emailVerifiedAt)
    throw new AppException({
      status: 403,
      code: ApiErrorCode.EMAIL_VERIFICATION_REQUIRED,
      message: 'Email verification required',
    });
  return actor;
}
export const summarySelect = {
  publicId: true,
  dealCode: true,
  status: true,
  source: true,
  amountMinor: true,
  currency: true,
  workTitleSnapshot: true,
  workPublicIdSnapshot: true,
  coverAssetIdSnapshot: true,
  createdAt: true,
} satisfies Prisma.OrderSelect;
type SummaryRow = Prisma.OrderGetPayload<{ select: typeof summarySelect }>;
const coverPath = (order: Pick<StoredOrder, 'coverAssetIdSnapshot'>) =>
  order.coverAssetIdSnapshot
    ? `/api/images/${order.coverAssetIdSnapshot}`
    : null;
export function orderSummary(
  order: SummaryRow,
  role: OrderSummary['role'],
): OrderSummary {
  return {
    publicId: order.publicId,
    dealCode: order.dealCode,
    status: order.status,
    source: order.source,
    amountMinor: order.amountMinor,
    currency: order.currency,
    workTitle: order.workTitleSnapshot,
    workPublicId: order.workPublicIdSnapshot,
    coverImageUrl: coverPath(order),
    role,
    createdAt: order.createdAt.toISOString(),
  };
}
function contacts(
  user: Prisma.UserGetPayload<{ select: typeof contactsSelect }>,
) {
  return {
    phone: user.contactPhone,
    telegram: user.contactTelegram,
    instagram: user.contactInstagram,
    vk: user.contactVk,
  };
}
export const orderReviewState = {
  buyer: { select: { status: true } },
  seller: { select: { status: true, author: { select: { status: true } } } },
  work: { select: { status: true, deletedAt: true } },
} satisfies Prisma.OrderInclude;
type ReviewSubject = Prisma.OrderGetPayload<{
  include: typeof orderReviewState;
}>;
const reviewMarkerWhere = (orderId: string): Prisma.AuditEventWhereInput => ({
  targetType: 'ORDER',
  targetId: orderId,
  action: 'ORDER_REVIEW_REQUIRED',
});
/** A restored account or work does not clear an existing moderation hold on a reservation. */
export async function needsOrderReview(
  tx: Tx,
  order: ReviewSubject,
): Promise<boolean> {
  if (order.status !== 'ACTIVE') return false;
  if (
    order.buyer.status !== 'ACTIVE' ||
    order.seller.status !== 'ACTIVE' ||
    order.seller.author?.status !== 'APPROVED' ||
    order.work.status !== 'APPROVED' ||
    order.work.deletedAt
  )
    return true;
  return !!(await tx.auditEvent.findFirst({
    where: reviewMarkerWhere(order.id),
    select: { id: true },
  }));
}

export async function orderCard(
  tx: Tx,
  auth: AuthPrincipal,
  publicId: string,
): Promise<OrderDetail> {
  const actor = await verifiedOrderActor(tx, auth);
  const order = await tx.order.findFirst({
    where: {
      publicId,
      ...(actor.role === 'ADMIN' ? {} : partyWhere(auth.sub)),
    },
    include: {
      ...orderReviewState,
      buyer: {
        select: { ...orderReviewState.buyer.select, ...contactsSelect },
      },
      seller: {
        select: {
          ...contactsSelect,
          status: true,
          author: { select: { showContactsToBuyer: true, status: true } },
        },
      },
      listing: { select: { contactWindowHours: true } },
    },
  });
  if (!order) return orderNotFound();
  const role =
    order.buyerUserId === auth.sub
      ? 'buyer'
      : order.sellerUserId === auth.sub
        ? 'seller'
        : 'admin';
  const hideSeller = order.seller.author?.showContactsToBuyer !== true;
  const reviewRequired = await needsOrderReview(tx, order);
  const review =
    role === 'admin' && reviewRequired
      ? await tx.auditEvent.findFirst({
          where: reviewMarkerWhere(order.id),
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { reason: true },
        })
      : null;
  return {
    ...orderSummary(order, role),
    reviewRequired,
    ...(review?.reason ? { adminReviewReason: review.reason } : {}),
    contactDeadlineAt: order.contactDeadlineAt.toISOString(),
    buyerComment: order.buyerComment,
    sellerNote: role === 'buyer' ? null : order.sellerNote,
    failReason: order.failReason,
    faultSide: order.faultSide,
    completedAt: order.completedAt?.toISOString() ?? null,
    failedAt: order.failedAt?.toISOString() ?? null,
    buyerContacts: role === 'buyer' ? null : contacts(order.buyer),
    sellerContacts:
      role === 'admin' || (role === 'buyer' && !hideSeller)
        ? contacts(order.seller)
        : null,
    sellerContactHint:
      role === 'buyer' && hideSeller
        ? `Автор свяжется с вами сам в течение ${order.listing.contactWindowHours} ч`
        : null,
  };
}
export function orderReceipt(order: StoredOrder) {
  if (order.status !== 'COMPLETED' || !order.completedAt)
    return orderNotFound();
  return {
    publicId: order.publicId,
    dealCode: order.dealCode,
    workTitle: order.workTitleSnapshot,
    sellerNameSnapshot: order.sellerNameSnapshot,
    amountMinor: order.amountMinor,
    currency: order.currency,
    source: order.source,
    completedAt: order.completedAt.toISOString(),
    coverImageUrl: coverPath(order),
  };
}
