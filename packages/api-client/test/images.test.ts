import { describe, expect, it, vi } from 'vitest';
import { createImagesClient } from '../src/images';
import { createRequestContext } from '../src/request';

const id = '81111111-1111-4111-8111-111111111111';
const result = {
  contentVersion: 4,
  asset: {
    id,
    kind: 'STORY_PHOTO',
    state: 'READY',
    position: null,
    previewUrl: '/api/images/' + id,
    fullUrl: null,
    width: 640,
    height: 480,
  },
};
const response = () =>
  new Response(JSON.stringify(result), {
    headers: { 'Content-Type': 'application/json' },
  });
describe('media client request identity', () => {
  it('sends a single image with the same idempotency key and CAS after an unknown response', async () => {
    const seen: RequestInit[] = [];
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementation(async (url, init) => {
        expect(String(url)).toBe(
          'https://api.example.test/api/author/works/' + id + '/images',
        );
        seen.push(init!);
        if (seen.length === 1) throw new Error('response lost');
        return response();
      });
    const client = createImagesClient(
      createRequestContext({ baseUrl: 'https://api.example.test', fetchImpl }),
    );
    const file = new Blob(['photo'], { type: 'image/png' });
    const options = {
      expectedVersion: 3,
      kind: 'STORY_PHOTO' as const,
      idempotencyKey: 'one-upload',
    };
    await expect(client.uploadWorkImage(id, file, options)).rejects.toThrow();
    expect(await client.uploadWorkImage(id, file, options)).toEqual(result);
    for (const request of seen) {
      expect(new Headers(request.headers).get('Idempotency-Key')).toBe(
        'one-upload',
      );
      expect(request.body).toBeInstanceOf(FormData);
      const form = request.body as FormData;
      expect(form.getAll('image')).toHaveLength(1);
      expect(form.get('expectedVersion')).toBe('3');
      expect(form.get('kind')).toBe('STORY_PHOTO');
    }
  });
  it('forwards cancellation without converting it to a transport failure', async () => {
    const controller = new AbortController();
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementation(async (_url, init) => {
        expect(init?.signal).toBe(controller.signal);
        throw new DOMException('Upload aborted', 'AbortError');
      });
    const client = createImagesClient(
      createRequestContext({ baseUrl: 'https://api.example.test', fetchImpl }),
    );
    await expect(
      client.uploadWorkImage(id, new Blob(['photo']), {
        expectedVersion: 0,
        kind: 'WORK_PHOTO',
        idempotencyKey: 'one-upload',
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});
