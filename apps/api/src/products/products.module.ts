import { Module } from '@nestjs/common';
import { AuthModule } from '../auth';
import { DatabaseModule } from '../core/database';
import { PublicIdModule } from '../core/public-id';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';
@Module({
  imports: [AuthModule, DatabaseModule, PublicIdModule],
  controllers: [ProductsController],
  providers: [ProductsService],
  exports: [ProductsService],
})
export class ProductsModule {}
