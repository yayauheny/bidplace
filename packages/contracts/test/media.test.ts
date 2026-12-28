import { describe, expect, it } from 'vitest';
import { publicMediaUrlSchema, mediaAssetSchema } from '../src/media';

describe('public derivative identity', () => {
  const id = '11111111-1111-4111-a111-111111111111';
  const path = `/assets/${id}/g3/p2/preview.webp`;
  it('accepts versioned HTTPS URLs, forbidding old, raw, credential and token URLs', () => {
    expect(
      publicMediaUrlSchema.safeParse('https://media.example.test' + path)
        .success,
    ).toBe(true);
    for (const url of [
      'http://media.example.test' + path,
      'https://private.r2.dev' + path,
      'https://media.example.test' + path + '?token=private',
      `https://media.example.test/assets/${id}/p2/preview.webp`,
      `https://media.example.test/assets/${id}/source.jpeg`,
      'https://user:pass@media.example.test' + path,
    ])
      expect(publicMediaUrlSchema.safeParse(url).success).toBe(false);
  });
  it('allows guarded relative local/private previews, never source URLs in descriptors', () => {
    const dto = {
      id,
      kind: 'WORK_PHOTO',
      state: 'READY',
      position: 0,
      width: 20,
      height: 30,
      previewUrl: '/api/images/' + id,
      fullUrl: null,
    };
    expect(mediaAssetSchema.safeParse(dto).success).toBe(true);
    expect(
      mediaAssetSchema.safeParse({
        ...dto,
        previewUrl: `/api/images/${id}?variant=PREVIEW&generation=3`,
      }).success,
    ).toBe(true);
    expect(
      mediaAssetSchema.safeParse({
        ...dto,
        previewUrl: dto.previewUrl + '?source=true',
      }).success,
    ).toBe(false);
  });
});
