import { z } from 'zod';

export const workImageMaxInputBytes = 25 * 1024 * 1024;
const uuidPath = '[a-f0-9-]{36}';
const publicKeyPattern = new RegExp(
  `^/assets/${uuidPath}/g[1-9][0-9]*/p2/(preview|full)\\.webp$`,
);
export const publicMediaUrlSchema = z
  .string()
  .url()
  .refine((value) => {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return false;
    }
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      !url.hostname.endsWith('.r2.dev') &&
      publicKeyPattern.test(url.pathname)
    );
  }, 'Expected a versioned HTTPS public derivative URL');

const localOrPrivateMediaUrl = z
  .string()
  .regex(
    new RegExp(
      `^/api/images/${uuidPath}(?:\\?variant=(?:PREVIEW|FULL)&generation=[1-9][0-9]*)?$`,
    ),
  );
export const mediaUrlSchema = z.union([
  localOrPrivateMediaUrl,
  publicMediaUrlSchema,
]);
export const mediaKindSchema = z.enum(['AVATAR', 'WORK_PHOTO', 'STORY_PHOTO']);
export const mediaAssetSchema = z
  .object({
    id: z.string().uuid(),
    kind: mediaKindSchema,
    state: z.literal('READY'),
    position: z.number().int().nonnegative().nullable(),
    previewUrl: mediaUrlSchema,
    fullUrl: mediaUrlSchema.nullable(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  })
  .strict();
export type MediaAssetDto = z.infer<typeof mediaAssetSchema>;
export const mediaVersionSchema = z.number().int().min(0).max(2_147_483_646);
export const mediaMutationSchema = z
  .object({
    contentVersion: mediaVersionSchema,
    asset: mediaAssetSchema.nullable(),
  })
  .strict();
export type MediaMutationDto = z.infer<typeof mediaMutationSchema>;
export const mediaReorderSchema = z
  .object({ contentVersion: mediaVersionSchema })
  .strict();
export const mediaIdempotencyKeySchema = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9._:-]+$/);
export const mediaDeliverySchema = z
  .object({
    id: z.string().uuid(),
    state: z.enum(['PENDING', 'RUNNING', 'FAILED', 'DONE']),
    kind: z.enum(['PUBLISH', 'REVOKE', 'CLEANUP']),
    attemptCount: z.number().int().nonnegative(),
  })
  .strict();
