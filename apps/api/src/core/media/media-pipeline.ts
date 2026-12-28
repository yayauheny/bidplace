import { STORY_LIMITS } from '@bidplace/contracts';
import type { MediaKind } from '@bidplace/database';
import {
  BadRequestException,
  FileTypeValidator,
  Injectable,
} from '@nestjs/common';
import sharp, { type Metadata } from 'sharp';
import {
  type RawImageUpload,
  type SupportedImageMimeType,
  supportedImageMimeTypes,
  productImageUploadLimits,
  productImagePixelBudgets,
  workImageMaxInputBytes,
  workImageInputPixelBudgets,
} from '../../images/image-upload-policy';
import {
  ImageProcessor,
  type ProcessedMedia,
} from '../../images/image-processor';
import { withImageProcessingAdmission } from '../../images/image-processing-admission';
import { mediaChecksum } from './media-object-store';

@Injectable()
export class SharpImageProcessor extends ImageProcessor {
  async process(
    file: RawImageUpload,
    kind: MediaKind,
  ): Promise<ProcessedMedia[]> {
    return withImageProcessingAdmission(async () => {
      const maxInputBytes =
        kind === 'WORK_PHOTO'
          ? workImageMaxInputBytes
          : kind === 'STORY_PHOTO'
            ? STORY_LIMITS.maxFileBytes
            : productImageUploadLimits.maxFileBytes;
      const metadata = await validateImage(
        file,
        maxInputBytes,
        workImageInputPixelBudgets,
      );
      try {
        const source = await optimizeSource(file, metadata, kind);
        return [source, await this.derivative(source.bytes, 'PREVIEW')];
      } catch {
        throw new BadRequestException(
          'Image cannot be decoded within the supported size limits',
        );
      }
    });
  }

  derivative(
    bytes: Buffer,
    variant: 'PREVIEW' | 'FULL',
  ): Promise<ProcessedMedia> {
    return withImageProcessingAdmission(async () => {
      const metadata = await imageInput(bytes).metadata();
      const edge = Math.min(
        variant === 'PREVIEW' ? 640 : 2560,
        Math.max(metadata.width ?? 1, metadata.height ?? 1),
      );
      const maxBytes = variant === 'PREVIEW' ? 512 * 1024 : 3 * 1024 * 1024;
      for (const [size, quality] of [
        [edge, variant === 'PREVIEW' ? 82 : 88],
        [edge, 74],
        [Math.max(1, Math.floor(edge * 0.8)), 80],
        [Math.max(1, Math.floor(edge * 0.6)), 76],
        [Math.max(1, Math.floor(edge * 0.45)), 76],
      ] as const) {
        const result = await imageInput(bytes)
          .rotate()
          .toColourspace('srgb')
          .resize({
            width: size,
            height: size,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .webp({ quality })
          .toBuffer({ resolveWithObject: true });
        if (result.data.length <= maxBytes)
          return processed(variant, result, 'webp');
      }
      throw new Error('Derivative exceeded its bounded byte budget');
    });
  }
}

function imageInput(buffer: Buffer) {
  return sharp(buffer, {
    animated: false,
    limitInputPixels: workImageInputPixelBudgets.maxPixels,
  });
}

function processed(
  variant: ProcessedMedia['variant'],
  result: { data: Buffer; info: { width: number; height: number } },
  extension: 'jpeg' | 'webp',
): ProcessedMedia {
  return {
    variant,
    bytes: result.data,
    mimeType: 'image/' + extension,
    sha256: mediaChecksum(result.data),
    width: result.info.width,
    height: result.info.height,
    extension,
  };
}

async function optimizeSource(
  file: RawImageUpload,
  metadata: Metadata,
  kind: MediaKind,
): Promise<ProcessedMedia> {
  const edge = Math.min(
    Math.max(metadata.width!, metadata.height!),
    kind === 'AVATAR' ? 1600 : productImagePixelBudgets.maxEdgePx,
  );
  const input = (maxEdge: number) =>
    imageInput(file.buffer).rotate().toColourspace('srgb').resize({
      width: maxEdge,
      height: maxEdge,
      fit: 'inside',
      withoutEnlargement: true,
    });
  const lossless = file.mimetype !== 'image/jpeg';
  const format = lossless ? 'webp' : 'jpeg';
  const first = await input(edge)
    .toFormat(format, lossless ? { lossless: true } : { quality: 94 })
    .toBuffer({ resolveWithObject: true });
  const maxBytes =
    kind === 'AVATAR' ? 2 * 1024 * 1024 : productImageUploadLimits.maxFileBytes;
  if (first.data.length <= maxBytes) return processed('SOURCE', first, format);
  for (const [size, quality] of [
    [edge, 88],
    [edge, 76],
    [Math.min(edge, 2560), 82],
    [Math.min(edge, 1600), 72],
  ] as const) {
    const result = await input(size)
      .toFormat(format, { quality })
      .toBuffer({ resolveWithObject: true });
    if (result.data.length <= maxBytes)
      return processed('SOURCE', result, format);
  }
  throw new Error('Image exceeds normalized size limit');
}

async function validateImage(
  file: RawImageUpload,
  maxFileBytes: number,
  pixelBudget: {
    maxEdgePx: number;
    maxPixels: number;
  } = productImagePixelBudgets,
): Promise<Metadata> {
  if (!file.buffer?.length)
    throw new BadRequestException('Image file is empty');
  if (file.buffer.length > maxFileBytes)
    throw new BadRequestException(
      `Each image must be at most ${maxFileBytes} bytes`,
    );
  assertSupportedMimeType(file.mimetype);
  // The installed Nest validator uses file-type's byte signatures, not the client-supplied MIME alone.
  const detected = file.mimetype;
  const validator = new FileTypeValidator({
    fileType: new RegExp(`^${detected}$`),
  });
  if (!(await validator.isValid({ ...file, size: file.buffer.length })))
    throw new BadRequestException(
      'Unsupported image type or MIME type does not match file contents',
    );
  let metadata: Metadata;
  try {
    metadata = await sharp(file.buffer, {
      animated: true,
      limitInputPixels: pixelBudget.maxPixels,
    }).metadata();
  } catch {
    throw new BadRequestException(
      `${detected} payload is corrupted or not decodable`,
    );
  }
  assertStaticImageMetadata(detected, metadata, pixelBudget);
  return metadata;
}

function assertSupportedMimeType(
  mimetype: string,
): asserts mimetype is SupportedImageMimeType {
  if (!supportedImageMimeTypes.includes(mimetype as SupportedImageMimeType)) {
    throw new BadRequestException('Unsupported image type');
  }
}

function assertStaticImageMetadata(
  mimeType: SupportedImageMimeType,
  metadata: Metadata,
  pixelBudget: { maxEdgePx: number; maxPixels: number },
): void {
  const frameCount = metadata.pages ?? 1;
  if (frameCount > 1) {
    throw new BadRequestException('Animated images are not supported');
  }

  if (Array.isArray(metadata.delay) && metadata.delay.length > 1) {
    throw new BadRequestException('Animated images are not supported');
  }

  const width = metadata.width;
  const height = metadata.height;
  if (!width || !height) {
    throw new BadRequestException(
      `${mimeType} payload is corrupted or not decodable`,
    );
  }

  if (width > pixelBudget.maxEdgePx || height > pixelBudget.maxEdgePx) {
    throw new BadRequestException(
      `Image dimensions cannot exceed ${pixelBudget.maxEdgePx}px on either edge`,
    );
  }

  if (width * height > pixelBudget.maxPixels) {
    throw new BadRequestException(
      `Image cannot exceed ${pixelBudget.maxPixels} pixels`,
    );
  }
}
