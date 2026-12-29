import { ApiErrorCode, type RegistrationLegal } from '@bidplace/contracts';
import type { Prisma } from '@bidplace/database';
import { ConflictException, HttpStatus } from '@nestjs/common';
import { AppException } from '../core/errors';
import { readPublishedLegalDocuments } from './legal-documents';

export function requireRegistrationVersion(input: RegistrationLegal): string {
  const version = readPublishedLegalDocuments().version;
  if (
    [input.agreement, input.privacy, input.dataConsent].some(
      (action) => !action.confirmed || action.version !== version,
    ) ||
    !input.age18Confirmed
  ) {
    throw new ConflictException({
      code: ApiErrorCode.CONFLICT,
      message: 'Legal document version is stale',
      details: { reason: 'legal_version_stale' },
    });
  }
  return version;
}

export function registrationEvidence(
  version: string,
  operationKey: string,
): Prisma.LegalAcceptanceCreateWithoutUserInput[] {
  const occurredAt = new Date();
  return [
    {
      documentKind: 'AGREEMENT',
      action: 'ACCEPTED',
      documentVersion: version,
      operationKey,
      occurredAt,
    },
    {
      documentKind: 'PRIVACY_NOTICE',
      action: 'ACKNOWLEDGED',
      documentVersion: version,
      operationKey,
      occurredAt,
    },
    {
      documentKind: 'DATA_CONSENT',
      action: 'CONSENTED',
      documentVersion: version,
      operationKey,
      occurredAt,
    },
    {
      documentKind: 'AGE_CONFIRMATION',
      action: 'CONFIRMED',
      documentVersion: version,
      operationKey,
      occurredAt,
    },
  ];
}

// Resolve the published version before entering the trade gate; only the exact persisted evidence is queried in it.
export async function assertCurrentTradeRules(
  tx: Prisma.TransactionClient,
  actorUserId: string,
  version: string,
  sellerUserId?: string,
): Promise<void> {
  const required = sellerUserId ? [actorUserId, sellerUserId] : [actorUserId];
  const evidence = await tx.legalAcceptance.findMany({
    where: {
      userId: { in: required },
      documentKind: 'COMMERCE_RULES',
      action: 'ACCEPTED',
      documentVersion: version,
    },
    select: { userId: true },
    distinct: ['userId'],
  });
  const accepted = new Set(evidence.map(({ userId }) => userId));
  if (!accepted.has(actorUserId))
    throw new AppException({
      status: HttpStatus.FORBIDDEN,
      code: ApiErrorCode.DEAL_RULES_NOT_ACCEPTED,
      message: 'Deal rules are not accepted',
    });
  if (sellerUserId && !accepted.has(sellerUserId))
    throw new AppException({
      status: HttpStatus.CONFLICT,
      code: ApiErrorCode.LISTING_NOT_OPEN,
      message: 'Listing is temporarily unavailable',
    });
}
