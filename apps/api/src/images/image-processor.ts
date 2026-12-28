import type { MediaKind } from '@bidplace/database';
import type { RawImageUpload } from './image-upload-policy';

export type ProcessedMedia = {
  variant: 'SOURCE' | 'PREVIEW' | 'FULL';
  bytes: Buffer;
  mimeType: string;
  sha256: string;
  width: number;
  height: number;
  extension: string;
};

export abstract class ImageProcessor {
  abstract process(
    file: RawImageUpload,
    kind: MediaKind,
  ): Promise<ProcessedMedia[]>;
  abstract derivative(
    bytes: Buffer,
    variant: 'PREVIEW' | 'FULL',
  ): Promise<ProcessedMedia>;
}
