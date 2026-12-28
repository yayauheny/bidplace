import { Module } from '@nestjs/common';
import { DatabaseModule } from '../core/database';
import { AuthAbuseModule, RateLimitModule } from '../antifraud';
import { AuthModule } from './auth.module';
import { AuthFlowService } from './auth-flow.service';
import { OidcProvidersService } from './oidc-providers.service';
import { SocialAuthController } from './social-auth.controller';

@Module({
  imports: [DatabaseModule, AuthAbuseModule, RateLimitModule, AuthModule],
  providers: [AuthFlowService, OidcProvidersService],
  controllers: [SocialAuthController],
})
export class SocialAuthModule {}
