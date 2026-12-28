import { Module } from '@nestjs/common';
import { AuthModule } from '../auth';
import { AuthAbuseModule } from '../antifraud';
import { DatabaseModule } from '../core/database';
import { SellersModule } from '../sellers/sellers.module';
import { ProductsModule } from '../products/products.module';
import { AdminController } from './admin.controller';
import { AdminGuard } from './admin.guard';
import { AdminModerationService } from './admin-moderation.service';
import { AdminUserService } from './admin-user.service';

@Module({
  imports: [
    AuthModule,
    AuthAbuseModule,
    DatabaseModule,
    SellersModule,
    ProductsModule,
  ],
  controllers: [AdminController],
  providers: [AdminGuard, AdminModerationService, AdminUserService],
})
export class AdminModule {}
