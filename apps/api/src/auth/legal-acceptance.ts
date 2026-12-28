import { ApiErrorCode, type RegistrationLegal } from '@bidplace/contracts';
import type { Prisma } from '@bidplace/database';
import { ConflictException, HttpStatus } from '@nestjs/common';
import { AppException } from '../core/errors';
import {
  readPublishedLegalDocuments,
  readPublishedTradeRules,
} from './legal-documents';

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

// Future trade mutations use this owner after acquiring the trade gate. Missing/unpublished rules fail closed.
export async function assertCurrentTradeRules(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  const { version } = readPublishedTradeRules();
  const evidence = await tx.legalAcceptance.findFirst({
    where: {
      userId,
      documentKind: 'COMMERCE_RULES',
      action: 'ACCEPTED',
      documentVersion: version,
    },
    select: { id: true },
  });
  if (!evidence)
    throw new AppException({
      status: HttpStatus.FORBIDDEN,
      code: ApiErrorCode.DEAL_RULES_NOT_ACCEPTED,
      message: 'Deal rules are not accepted',
    });
}
