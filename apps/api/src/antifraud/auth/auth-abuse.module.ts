import { Module } from '@nestjs/common';

import { DatabaseModule } from '../../core/database';
import { TickModule } from '../../core/tick/tick.module';
import { MailModule } from '../../core/mail';
import { RateLimitModule } from '../rate-limit/rate-limit.module';
import { SERVER_ENV, type ServerEnv } from '../../core/config';
import { AuthAbuseService } from './auth-abuse.service';
import { AuthAbuseStore } from './auth-abuse.store';
import { DisposableEmailList } from './disposable-email';
import { TurnstileVerifier, createTurnstileVerifier } from './turnstile-verifier';

@Module({
  imports: [DatabaseModule, TickModule, MailModule, RateLimitModule],
  providers: [
    AuthAbuseStore,
    DisposableEmailList,
    {
      provide: TurnstileVerifier,
      inject: [SERVER_ENV],
      useFactory: (env: ServerEnv) => createTurnstileVerifier(env),
    },
    AuthAbuseService,
  ],
  exports: [AuthAbuseService],
})
export class AuthAbuseModule {}
