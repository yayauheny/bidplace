import {
  COMMERCE_LIMITS,
  type OrderDetail,
  type OrderSummary,
} from '@bidplace/contracts';

const DAY_MS = 24 * 60 * 60 * 1000;
const REPORT_WINDOW_MS = COMMERCE_LIMITS.reportWindowDays * DAY_MS;

const minskStamp = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Minsk',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export const FAIL_REASON_LABEL = {
  BUYER_REFUSED: 'покупатель отказался',
  BUYER_NO_CONTACT: 'не вышел на связь',
  BUYER_INVALID_CONTACTS: 'неверные контакты',
  SELLER_REFUSED: 'я отказываюсь продавать',
  ADMIN_CANCELLED: 'отменено администратором',
} as const;

export const REPORT_REASON_LABEL = {
  NO_CONTACT: 'Нет связи',
  TERMS_CHANGED: 'Условия изменились',
  NOT_AS_DESCRIBED: 'Не соответствует описанию',
  NOT_HANDED_OVER: 'Работу не передали',
  FRAUD: 'Обман',
  OTHER: 'Другое',
} as const;

const SELLER_FAIL_REASONS = [
  'BUYER_NO_CONTACT',
  'BUYER_INVALID_CONTACTS',
  'SELLER_REFUSED',
] as const;

export type SellerFailReason = (typeof SELLER_FAIL_REASONS)[number];

export type OrderActionModel = {
  buyerRefuse: boolean;
  complete: boolean;
  relist: boolean;
  report: boolean;
  paymentWarning: boolean;
  failReasons: Array<{
    reason: SellerFailReason;
    enabled: boolean;
    hint: string | null;
  }>;
};

export function formatOrderStamp(iso: string): string {
  const parts = Object.fromEntries(
    minskStamp
      .formatToParts(new Date(iso))
      .map((part) => [part.type, part.value]),
  );
  return `${parts.day}.${parts.month}.${parts.year} ${parts.hour}:${parts.minute}`;
}

export function orderStatusLabel(order: {
  status: OrderSummary['status'];
  failReason?: OrderDetail['failReason'];
}): string {
  if (order.status === 'ACTIVE') return 'Ждёт связи';
  if (order.status === 'COMPLETED') return 'Состоялась';
  const reason =
    order.failReason && order.failReason in FAIL_REASON_LABEL
      ? FAIL_REASON_LABEL[order.failReason]
      : null;
  return reason ? `Не состоялась: ${reason}` : 'Не состоялась';
}

export function orderSourceLabel(source: OrderSummary['source']): string {
  if (source === 'FIXED_PURCHASE') return 'Фиксированная цена';
  return 'Аукцион';
}

export function orderTiming(
  order: Pick<OrderDetail, 'status' | 'contactDeadlineAt'>,
): string | null {
  if (order.status === 'ACTIVE' && order.contactDeadlineAt) {
    return `Срок связи до ${formatOrderStamp(order.contactDeadlineAt)}`;
  }
  return null;
}

export function orderActions(
  order: OrderDetail,
  nowMs: number,
  access: { canStartSale: boolean } = { canStartSale: true },
): OrderActionModel {
  const buyer = order.role === 'buyer';
  const seller = order.role === 'seller';
  const contactOpen =
    order.contactDeadlineAt !== null &&
    nowMs >= Date.parse(order.contactDeadlineAt);
  const contactHint =
    order.contactDeadlineAt === null
      ? null
      : `Можно с ${formatOrderStamp(order.contactDeadlineAt)}`;
  return {
    buyerRefuse: buyer && order.status === 'ACTIVE' && !order.reviewRequired,
    complete: seller && order.status === 'ACTIVE' && !order.reviewRequired,
    relist: access.canStartSale && seller && order.status === 'FAILED',
    report: (buyer || seller) && reportOpen(order, nowMs),
    paymentWarning: buyer && order.status === 'ACTIVE',
    failReasons:
      seller && order.status === 'ACTIVE' && !order.reviewRequired
        ? SELLER_FAIL_REASONS.map((reason) => {
            const delayed =
              reason === 'BUYER_NO_CONTACT' ||
              reason === 'BUYER_INVALID_CONTACTS';
            return {
              reason,
              enabled: delayed ? contactOpen : true,
              hint: delayed && !contactOpen ? contactHint : null,
            };
          })
        : [],
  };
}

export function orderContactLinks(
  contacts: NonNullable<OrderDetail['buyerContacts']>,
): Array<{ label: string; href: string }> {
  const links: Array<{ label: string; href: string }> = [];
  if (contacts.phone && /^\+[1-9]\d{6,14}$/.test(contacts.phone)) {
    links.push({ label: contacts.phone, href: `tel:${contacts.phone}` });
  }
  const telegram = socialHref(contacts.telegram, 'https://t.me/');
  if (telegram && contacts.telegram) {
    links.push({ label: contacts.telegram, href: telegram });
  }
  const instagram = socialHref(contacts.instagram, 'https://instagram.com/');
  if (instagram && contacts.instagram) {
    links.push({ label: contacts.instagram, href: instagram });
  }
  const vk = socialHref(contacts.vk, 'https://vk.com/');
  if (vk && contacts.vk) links.push({ label: contacts.vk, href: vk });
  return links;
}

function reportOpen(order: OrderDetail, nowMs: number) {
  if (order.status === 'ACTIVE') return true;
  if (order.status !== 'COMPLETED' && order.status !== 'FAILED') return false;
  const closedAt =
    order.status === 'COMPLETED' ? order.completedAt : order.failedAt;
  if (!closedAt) return false;
  return nowMs - Date.parse(closedAt) <= REPORT_WINDOW_MS;
}

function socialHref(value: string | null, prefix: string): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^https:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const host = new URL(prefix).hostname;
      if (
        url.username ||
        url.password ||
        url.port ||
        url.search ||
        url.hash ||
        !(url.hostname === host || url.hostname === 'www.' + host) ||
        !/^\/[A-Za-z0-9_.-]+\/?$/.test(url.pathname)
      )
        return null;
      return url.href;
    } catch {
      return null;
    }
  }
  const handle = trimmed.replace(/^@/, '');
  if (!/^[A-Za-z0-9_.]+$/.test(handle)) return null;
  return `${prefix}${handle}`;
}
