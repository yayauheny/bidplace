import { Global, Module } from '@nestjs/common';
import { SERVER_ENV, type ServerEnv } from '../config';
import { DatabaseModule } from '../database';
import { TickModule } from '../tick/tick.module';
import { ImageProcessor } from '../../images/image-processor';
import { SharpImageProcessor } from './media-pipeline';
import { MediaLifecycleService } from './media-lifecycle.service';
import {
  LocalMediaObjectStore,
  MediaObjectStore,
  S3MediaObjectStore,
} from './media-object-store';
import {
  CloudflarePublicMediaCache,
  LocalPublicMediaCache,
  PublicMediaCache,
} from './public-media-cache';

function local(env: ServerEnv): boolean {
  if (env.MEDIA_STORAGE_PROVIDER !== 'local') return false;
  if (env.APP_ENV !== 'local' || env.NODE_ENV === 'production')
    throw new Error('Local media is only available in explicit local profiles');
  return true;
}
@Global()
@Module({
  imports: [DatabaseModule, TickModule],
  providers: [
    MediaLifecycleService,
    { provide: ImageProcessor, useClass: SharpImageProcessor },
    {
      provide: MediaObjectStore,
      useFactory: (env: ServerEnv) =>
        local(env)
          ? LocalMediaObjectStore.forDatabase(env.DATABASE_URL)
          : new S3MediaObjectStore(env),
      inject: [SERVER_ENV],
    },
    {
      provide: PublicMediaCache,
      useFactory: (env: ServerEnv) =>
        local(env)
          ? new LocalPublicMediaCache()
          : new CloudflarePublicMediaCache(env),
      inject: [SERVER_ENV],
    },
  ],
  exports: [
    MediaLifecycleService,
    ImageProcessor,
    MediaObjectStore,
    PublicMediaCache,
  ],
})
export class MediaModule {}
