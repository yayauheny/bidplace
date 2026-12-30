import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import {
  mediaIdempotencyKeySchema,
  mediaVersionSchema,
  type AuthPrincipal,
  uuidSchema,
} from '@bidplace/contracts';
import {
  SessionAuthGuard,
  CurrentUser,
  OptionalSessionAuthGuard,
  VerifiedEmailGuard,
} from '../auth';
import { parseBody } from '../core/validation';
import { RateLimit, RateLimitGuard } from '../antifraud';
import {
  acceptSupportedUploadMimeType,
  workImageMaxInputBytes,
  type RawImageUpload,
} from './image-upload-policy';
import { ImagesService } from './images.service';

const upload = FileInterceptor('image', {
  limits: {
    fileSize: workImageMaxInputBytes,
    files: 1,
    fields: 4,
    fieldSize: 200,
  },
  fileFilter: (_request, file, done) =>
    acceptSupportedUploadMimeType(file.mimetype, done),
});
const rate = {
  keyPrefix: 'images:upload',
  limit: 10,
  windowMs: 60_000,
  scope: 'user' as const,
};
const versionFromString = z
  .string()
  .regex(/^(0|[1-9][0-9]*)$/)
  .transform(Number)
  .pipe(mediaVersionSchema);
const avatarInput = z
  .object({ authorId: uuidSchema, expectedVersion: versionFromString })
  .strict();
const workInput = z
  .object({
    kind: z.enum(['WORK_PHOTO', 'STORY_PHOTO']),
    expectedVersion: versionFromString,
    replaceAssetId: uuidSchema.optional(),
  })
  .strict();
const reorderInput = z
  .object({
    expectedVersion: mediaVersionSchema,
    assetIds: z.array(uuidSchema).max(10),
  })
  .strict();
const imageReadInput = z
  .object({
    source: z.literal('true').optional(),
    variant: z.enum(['PREVIEW', 'FULL']).optional(),
    generation: versionFromString.optional(),
    // Transport-only cache bust, never a media generation or authorization selector.
    media_retry: z
      .string()
      .regex(/^[1-9][0-9]{0,9}$/)
      .transform(Number)
      .pipe(z.number().int().max(2_147_483_647))
      .optional(),
  })
  .strict()
  .refine((input) =>
    input.generation === undefined
      ? !input.variant
      : !!input.variant && !input.source,
  );

@Controller()
export class ImagesController {
  constructor(private readonly images: ImagesService) {}

  @Post('author/application/avatar')
  @UseGuards(SessionAuthGuard, VerifiedEmailGuard, RateLimitGuard)
  @RateLimit(rate)
  @UseInterceptors(upload)
  uploadAvatar(
    @CurrentUser() actor: AuthPrincipal,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @UploadedFile() file: RawImageUpload,
  ) {
    const request = parseBody(avatarInput, body);
    return this.images.upload(
      actor,
      {
        scope: { kind: 'author', authorId: request.authorId },
        kind: 'AVATAR',
        expectedVersion: request.expectedVersion,
        idempotencyKey: parseBody(mediaIdempotencyKeySchema, key),
      },
      file,
    );
  }

  @Post('author/works/:workId/images')
  @UseGuards(SessionAuthGuard, VerifiedEmailGuard, RateLimitGuard)
  @RateLimit(rate)
  @UseInterceptors(upload)
  uploadWorkImage(
    @CurrentUser() actor: AuthPrincipal,
    @Param('workId', ParseUUIDPipe) workId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @UploadedFile() file: RawImageUpload,
  ) {
    return this.images.upload(
      actor,
      {
        scope: { kind: 'work', workId },
        ...parseBody(workInput, body),
        idempotencyKey: parseBody(mediaIdempotencyKeySchema, key),
      },
      file,
    );
  }

  @Delete('author/works/:workId/images/:assetId')
  @UseGuards(SessionAuthGuard, VerifiedEmailGuard)
  remove(
    @CurrentUser() actor: AuthPrincipal,
    @Param('workId', ParseUUIDPipe) workId: string,
    @Param('assetId', ParseUUIDPipe) assetId: string,
    @Query('expectedVersion') version: unknown,
  ) {
    return this.images.removeWorkImage(
      actor,
      workId,
      assetId,
      parseBody(versionFromString, version),
    );
  }

  @Patch('author/works/:workId/images/order')
  @UseGuards(SessionAuthGuard, VerifiedEmailGuard)
  reorder(
    @CurrentUser() actor: AuthPrincipal,
    @Param('workId', ParseUUIDPipe) workId: string,
    @Body() body: unknown,
  ) {
    const request = parseBody(reorderInput, body);
    return this.images.reorderWorkImages(
      actor,
      workId,
      request.assetIds,
      request.expectedVersion,
    );
  }

  @Get('images/:id')
  @UseGuards(OptionalSessionAuthGuard)
  async get(
    @CurrentUser() actor: AuthPrincipal | undefined,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: unknown,
    @Res()
    response: {
      setHeader(name: string, value: string): void;
      type(value: string): void;
      send(value: Buffer): void;
    },
  ) {
    const { source, variant, generation } = parseBody(imageReadInput, query);
    const file = await this.images.get(id, actor, {
      source: source === 'true',
      variant,
      generation,
    });
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.type(file.mimeType);
    response.send(Buffer.from(file.bytes));
  }
}
