import { mediaMutationSchema, mediaReorderSchema } from '@bidplace/contracts';
import {
  requestBlob,
  requestJson,
  signalRequestOptions,
  type RequestContext,
  type ReadCallOptions,
} from './request';

type UploadOptions = {
  expectedVersion: number;
  idempotencyKey: string;
  signal?: AbortSignal;
};
type ImageRequestOptions = ReadCallOptions & {
  source?: boolean;
  variant?: 'PREVIEW' | 'FULL';
  generation?: number;
};
export function createImagesClient(context: RequestContext) {
  return {
    getImage(id: string, options?: ImageRequestOptions) {
      const params = new URLSearchParams();
      if (options?.source) params.set('source', 'true');
      if (options?.variant && options.generation !== undefined) {
        params.set('variant', options.variant);
        params.set('generation', String(options.generation));
      }
      return requestBlob(
        context,
        `/api/images/${id}${params.size ? '?' + params.toString() : ''}`,
        options,
      );
    },
    getImageSource(id: string, options?: ReadCallOptions) {
      return requestBlob(context, `/api/images/${id}?source=true`, options);
    },
    uploadAvatar(image: Blob, options: UploadOptions & { authorId: string }) {
      return requestJson(
        context,
        '/api/author/application/avatar',
        mediaMutationSchema,
        {
          method: 'POST',
          asFormData: true,
          body: {
            image,
            authorId: options.authorId,
            expectedVersion: options.expectedVersion,
          },
          headers: { 'Idempotency-Key': options.idempotencyKey },
          ...signalRequestOptions(options),
        },
      );
    },
    uploadWorkImage(
      workId: string,
      image: Blob,
      options: UploadOptions & {
        kind: 'WORK_PHOTO' | 'STORY_PHOTO';
        replaceAssetId?: string;
      },
    ) {
      return requestJson(
        context,
        `/api/author/works/${workId}/images`,
        mediaMutationSchema,
        {
          method: 'POST',
          asFormData: true,
          body: {
            image,
            kind: options.kind,
            expectedVersion: options.expectedVersion,
            ...(options.replaceAssetId
              ? { replaceAssetId: options.replaceAssetId }
              : {}),
          },
          headers: { 'Idempotency-Key': options.idempotencyKey },
          ...signalRequestOptions(options),
        },
      );
    },
    removeWorkImage(workId: string, assetId: string, expectedVersion: number) {
      return requestJson(
        context,
        `/api/author/works/${workId}/images/${assetId}`,
        mediaMutationSchema,
        {
          method: 'DELETE',
          query: { expectedVersion },
        },
      );
    },
    reorderWorkImages(
      workId: string,
      assetIds: string[],
      expectedVersion: number,
    ) {
      return requestJson(
        context,
        `/api/author/works/${workId}/images/order`,
        mediaReorderSchema,
        {
          method: 'PATCH',
          body: { assetIds, expectedVersion },
        },
      );
    },
  };
}
