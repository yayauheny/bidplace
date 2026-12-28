import { WORK_PHOTO_LIMITS } from '@bidplace/contracts';
import { BadRequestException } from '@nestjs/common';

export const productImageUploadLimits = {
  maxFiles: WORK_PHOTO_LIMITS.maxPhotos,
  maxFileBytes: 5 * 1024 * 1024,
  maxTotalBytes: 20 * 1024 * 1024,
} as const;

export { workImageMaxInputBytes } from '@bidplace/contracts';

export const workImageInputPixelBudgets = {
  maxEdgePx: 8192,
  maxPixels: 50_331_648,
} as const;

export const productImagePixelBudgets = {
  maxEdgePx: 4096,
  maxPixels: 16_777_216,
} as const;

const supportedImageMimeTypes = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export { supportedImageMimeTypes };

export function acceptSupportedUploadMimeType(
  mimetype: string,
  done: (error: Error | null, accept: boolean) => void,
): void {
  if (supportedImageMimeTypes.includes(mimetype as never)) {
    done(null, true);
    return;
  }

  done(new BadRequestException('Unsupported image type'), false);
}

export type SupportedImageMimeType = (typeof supportedImageMimeTypes)[number];

export type RawImageUpload = {
  buffer: Buffer;
  mimetype: string;
};
