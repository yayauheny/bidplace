import { Prisma, PrismaClient } from './generated/prisma/client';

export { Prisma, PrismaClient };
export { AuthChallengePurpose, AuthDeliveryStatus, MediaKind, MediaTier, WorkStoryBlockType } from './generated/prisma/client';
export type Decimal = InstanceType<typeof Prisma.Decimal>;
export const Decimal = Prisma.Decimal;

export type {
  AuthChallenge,
  MediaAsset,
  MediaObject,
  MediaJob,
  WorkStoryBlock,
} from './generated/prisma/client';
