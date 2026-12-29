import { ApiErrorCode, type OrderStatus } from '@bidplace/contracts';
import type { Prisma } from '@bidplace/database';
import { AppException } from '../core/errors';

type StoredOrder = Prisma.OrderGetPayload<true>;
export type OrderActor = 'buyer' | 'seller' | 'admin';
export type OrderTransition =
  | { to: 'COMPLETED' }
  | { to: 'FAILED'; failReason: NonNullable<StoredOrder['failReason']> };

export function orderConflict(
  message = 'Order transition is not allowed',
): never {
  throw new AppException({
    status: 409,
    code: ApiErrorCode.ORDER_TRANSITION_NOT_ALLOWED,
    message,
  });
}

export function assertOrderTransition(
  order: { status: OrderStatus; contactDeadlineAt: Date },
  actor: OrderActor,
  next: OrderTransition,
  now: Date,
): void {
  if (actor === 'admin') return; // Terminal corrections require a separate reasoned, audited command.
  if (order.status !== 'ACTIVE') return orderConflict();
  if (next.to === 'COMPLETED') {
    if (actor === 'seller') return;
  } else {
    switch (next.failReason) {
      case 'BUYER_REFUSED':
        if (actor === 'buyer') return;
        break;
      case 'SELLER_REFUSED':
        if (actor === 'seller') return;
        break;
      case 'BUYER_NO_CONTACT':
      case 'BUYER_INVALID_CONTACTS':
        if (actor === 'seller' && now >= order.contactDeadlineAt) return;
        break;
      case 'ADMIN_CANCELLED':
        break;
    }
  }
  orderConflict();
}
