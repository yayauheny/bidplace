import { Module } from '@nestjs/common';
import { AuthModule } from '../auth';
import { DatabaseModule } from '../core/database';
import { MediaModule } from '../core/media/media.module';
import { RateLimitModule } from '../antifraud';
import { ImagesController } from './images.controller';
import { ImagesService } from './images.service';

@Module({
  imports: [AuthModule, DatabaseModule, MediaModule, RateLimitModule],
  controllers: [ImagesController],
  providers: [ImagesService],
})
export class ImagesModule {}
