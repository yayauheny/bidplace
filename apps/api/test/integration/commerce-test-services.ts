import type { PrismaClient } from '@bidplace/database';
import { CommerceGuards } from '../../src/commerce/commerce-guards';
import { ListingsService } from '../../src/commerce/listings.service';
import { RateLimitService } from '../../src/antifraud';
import { BidsService } from '../../src/commerce/bids.service';
import { CommerceTickService } from '../../src/commerce/commerce-tick';
import { syntheticServerEnv } from '../../src/core/config/synthetic-server-env';
import type { PrismaService } from '../../src/core/database';
import { TickService } from '../../src/core/tick/tick.service';
import { SystemClock } from '../../src/core/time/clock';
export function commerceServices(db: PrismaClient, enabled = true) {
  const prisma = db as PrismaService;
  const guards = new CommerceGuards(
    syntheticServerEnv({
      COMMERCE_AUCTIONS_ENABLED: String(enabled),
      COMMERCE_FIXED_ENABLED: String(enabled),
    }),
  );
  return {
    guards,
    listings: new ListingsService(prisma, guards),
    bids: new BidsService(prisma, guards, new RateLimitService(prisma)),
    closing: new CommerceTickService(
      prisma,
      new TickService(prisma, new SystemClock()),
    ),
  };
}
