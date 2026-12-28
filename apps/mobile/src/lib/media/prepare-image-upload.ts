import { STORY_LIMITS, workImageMaxInputBytes } from '@bidplace/contracts';

import { deleteGeneratedImage } from './temporary-image';

/**
 * Shared device-side preparation for images that may be resized before upload.
 * Callers choose their own limits; artwork originals should use their separate
 * lossless upload flow rather than this helper.
 */
export type ImageUploadInput = {
  uri: string;
  width?: number;
  height?: number;
  mimeType?: string | null;
  file?: Blob;
  /** Size reported by the picker, used for early rejection before reading the file. */
  fileSize?: number;
};

export type ImagePreparationOptions = {
  maxDimension: number;
  maxBytes: number;
  maxSourceBytes: number;
  quality: number;
  /** Override output format. By default PNG stays PNG to preserve transparency. */
  format?: 'jpeg' | 'png';
};

const STORY_PHOTO_PREPARE = {
  maxDimension: 3840,
  maxBytes: STORY_LIMITS.maxFileBytes,
  maxSourceBytes: workImageMaxInputBytes,
  quality: 0.85,
} as const;

export type PreparedImage = {
  uri: string;
  blob: Blob;
  width: number;
  height: number;
};

export type ImagePreparationErrorCode =
  | 'UPLOAD_TIMEOUT'
  | 'READ_FAILED'
  | 'EMPTY_FILE'
  | 'SOURCE_TOO_LARGE'
  | 'INVALID_DIMENSIONS'
  | 'PROCESSING_FAILED'
  | 'OUTPUT_TOO_LARGE';

export class ImagePreparationError extends Error {
  constructor(readonly code: ImagePreparationErrorCode) {
    super(`Image preparation failed: ${code}`);
    this.name = 'ImagePreparationError';
  }
}

export function containedDimensions(
  width: number,
  height: number,
  maxDimension: number,
): { width: number; height: number } {
  const scale = Math.min(1, maxDimension / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

async function readImage(uri: string): Promise<Blob> {
  try {
    const response = await fetch(uri);
    if (response.ok === false) throw new Error('Image fetch failed');
    return await response.blob();
  } catch {
    throw new ImagePreparationError('READ_FAILED');
  }
}

export async function readImageUpload(
  input: ImageUploadInput,
  maxSourceBytes: number,
): Promise<Blob> {
  if (input.fileSize !== undefined && input.fileSize > maxSourceBytes)
    throw new ImagePreparationError('SOURCE_TOO_LARGE');
  const source = input.file ?? (await readImage(input.uri));
  if (source.size === 0) throw new ImagePreparationError('EMPTY_FILE');
  if (source.size > maxSourceBytes)
    throw new ImagePreparationError('SOURCE_TOO_LARGE');
  // Native pickers can report MIME separately from the Blob. Preserve bytes,
  // but make the validated-by-server multipart declaration explicit.
  return !source.type && input.mimeType
    ? new Blob([source], { type: input.mimeType })
    : source;
}

/**
 * Keeps supported files unchanged when they fit the limits. Large images and
 * unsupported formats are re-encoded while preserving their aspect ratio.
 */
export async function prepareImageUpload(
  input: ImageUploadInput,
  options: ImagePreparationOptions,
): Promise<PreparedImage> {
  if (input.fileSize !== undefined && input.fileSize > options.maxSourceBytes) {
    throw new ImagePreparationError('SOURCE_TOO_LARGE');
  }

  const width = input.width;
  const height = input.height;
  if (
    typeof width !== 'number' ||
    !Number.isFinite(width) ||
    width <= 0 ||
    typeof height !== 'number' ||
    !Number.isFinite(height) ||
    height <= 0
  ) {
    throw new ImagePreparationError('INVALID_DIMENSIONS');
  }

  const source = await readImageUpload(input, options.maxSourceBytes);

  const type = (source.type || input.mimeType || '').toLowerCase();
  const supported = supportedImageType(type);
  const fitsDimensions = Math.max(width, height) <= options.maxDimension;
  const requestedMimeType = options.format ? `image/${options.format}` : null;
  const matchesFormat =
    requestedMimeType === null || type === requestedMimeType;

  if (
    supported &&
    matchesFormat &&
    source.size <= options.maxBytes &&
    fitsDimensions
  ) {
    return { uri: input.uri, blob: source, width, height };
  }

  const outputFormat =
    options.format ?? (type === 'image/png' ? 'png' : 'jpeg');

  // Only load the native/web image manipulator when a transform is necessary.
  const { ImageManipulator, SaveFormat } =
    await import('expo-image-manipulator');
  const initial = containedDimensions(width, height, options.maxDimension);

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const scale =
      attempt === 3
        ? Math.min(1, 640 / Math.max(initial.width, initial.height))
        : 0.75 ** attempt;
    const dimensions = {
      width: Math.max(1, Math.round(initial.width * scale)),
      height: Math.max(1, Math.round(initial.height * scale)),
    };
    const context = ImageManipulator.manipulate(input.uri);
    let resultUri: string;
    try {
      context.resize(dimensions);
      const rendered = await context.renderAsync();
      try {
        resultUri = (
          await rendered.saveAsync({
            format: outputFormat === 'png' ? SaveFormat.PNG : SaveFormat.JPEG,
            compress: options.quality,
          })
        ).uri;
      } finally {
        rendered.release();
      }
    } catch {
      throw new ImagePreparationError('PROCESSING_FAILED');
    } finally {
      context.release();
    }

    let encoded: Blob;
    try {
      encoded = await readImage(resultUri);
    } catch (error) {
      await deleteGeneratedImage(resultUri);
      throw error;
    }
    if (encoded.size <= options.maxBytes && encoded.size > 0) {
      const mimeType = outputFormat === 'png' ? 'image/png' : 'image/jpeg';
      return {
        uri: resultUri,
        blob:
          encoded.type === mimeType
            ? encoded
            : new Blob([encoded], { type: mimeType }),
        ...dimensions,
      };
    }
    await deleteGeneratedImage(resultUri);
  }

  throw new ImagePreparationError('OUTPUT_TOO_LARGE');
}

function supportedImageType(type: string) {
  return ['image/jpeg', 'image/png', 'image/webp'].includes(type);
}

// Keep the artwork's accepted original bytes. Only unsupported formats or a
// story image exceeding its actual HTTP cap require device-side normalization.
export async function prepareWorkPhotoInput(
  input: ImageUploadInput,
  kind: 'WORK_PHOTO' | 'STORY_PHOTO',
) {
  const source = await readImageUpload(input, workImageMaxInputBytes);
  const maxBytes =
    kind === 'STORY_PHOTO' ? STORY_LIMITS.maxFileBytes : workImageMaxInputBytes;
  const held = { ...input, file: source, fileSize: source.size };
  if (
    supportedImageType((source.type || input.mimeType || '').toLowerCase()) &&
    source.size <= maxBytes
  ) {
    return { input: held, dispose: async () => undefined };
  }
  const prepared = await prepareImageUpload(held, {
    ...STORY_PHOTO_PREPARE,
    maxBytes,
  });
  return {
    input: {
      ...held,
      uri: prepared.uri,
      width: prepared.width,
      height: prepared.height,
      file: prepared.blob,
      fileSize: prepared.blob.size,
      mimeType: prepared.blob.type,
    },
    dispose: () => deleteGeneratedImage(prepared.uri),
  };
}
