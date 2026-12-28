import { FraudSignalsService } from './signals/fraud-signals.service';
import { Global, Module } from '@nestjs/common';

import { DatabaseModule } from '../core/database';
import { TickModule } from '../core/tick/tick.module';
import { RateLimitModule } from './rate-limit/rate-limit.module';
import { AuthAbuseModule } from './auth/auth-abuse.module';
import { AntifraudService } from './antifraud.service';

@Global()
@Module({
  imports: [AuthAbuseModule, DatabaseModule, TickModule, RateLimitModule],
  providers: [
    FraudSignalsService,
    AntifraudService,
  ],
  exports: [AntifraudService],
})
export class AntifraudModule {}
