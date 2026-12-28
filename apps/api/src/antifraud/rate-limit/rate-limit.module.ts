import { Module } from '@nestjs/common';
import { SERVER_ENV, type ServerEnv } from '../../core/config';
import { DatabaseModule } from '../../core/database';
import { TickModule } from '../../core/tick/tick.module';
import { RateLimitCleanupService } from './rate-limit-cleanup.service';
import { RateLimitGuard } from './rate-limit.guard';
import { RateLimitService } from './rate-limit.service';

@Module({
  imports: [DatabaseModule, TickModule],
  providers: [
    { provide: 'RATE_LIMIT_TRUST_PROXY', useFactory: (env: ServerEnv) => env.TRUST_PROXY, inject: [SERVER_ENV] },
    RateLimitGuard,
    RateLimitService,
    RateLimitCleanupService,
  ],
  exports: [RateLimitService, RateLimitGuard, 'RATE_LIMIT_TRUST_PROXY'],
})
export class RateLimitModule {}
