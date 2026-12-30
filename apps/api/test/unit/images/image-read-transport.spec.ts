import { expect, it, vi } from 'vitest';
import { ImagesController } from '../../../src/images/images.controller';
import type { ImagesService } from '../../../src/images/images.service';

const id = '11111111-1111-4111-8111-111111111111';

function harness() {
  const get = vi
    .fn()
    .mockResolvedValue({
      bytes: new Uint8Array([1, 2, 3]),
      mimeType: 'image/webp',
    });
  const controller = new ImagesController({ get } as unknown as ImagesService);
  const response = { setHeader: vi.fn(), type: vi.fn(), send: vi.fn() };
  return { get, controller, response };
}

it.each(['1', '2', '3', '4', '2147483647'])(
  'validates media retry %s without forwarding it to image selection',
  async (media_retry) => {
    const { get, controller, response } = harness();
    await controller.get(
      undefined,
      id,
      { variant: 'PREVIEW', generation: '7', media_retry },
      response,
    );
    expect(get).toHaveBeenCalledExactlyOnceWith(id, undefined, {
      source: false,
      variant: 'PREVIEW',
      generation: 7,
    });
    expect(response.setHeader).toHaveBeenCalledWith(
      'Cache-Control',
      'private, no-store',
    );
    expect(response.type).toHaveBeenCalledWith('image/webp');
    expect(response.send).toHaveBeenCalledWith(Buffer.from([1, 2, 3]));
  },
);

it('keeps the original source selector for an authenticated retry', async () => {
  const { get, controller, response } = harness();
  const actor = { sub: id, sessionVersion: 3 } as Parameters<
    ImagesController['get']
  >[0];
  await controller.get(
    actor,
    id,
    { source: 'true', media_retry: '1' },
    response,
  );
  expect(get).toHaveBeenCalledExactlyOnceWith(id, actor, {
    source: true,
    variant: undefined,
    generation: undefined,
  });
});

it.each([
  { media_retry: '0' },
  { media_retry: '-1' },
  { media_retry: '1.2' },
  { media_retry: '01' },
  { media_retry: '1e2' },
  { media_retry: '2147483648' },
  { media_retry: ['1', '2'] },
  { media_retry: '1', arbitrary: '1' },
  { media_retry: '1', variant: 'PREVIEW', generation: '7', source: 'true' },
])(
  'rejects invalid retry or selection query %j before image selection',
  async (query) => {
    const { get, controller, response } = harness();
    await expect(
      controller.get(undefined, id, query, response),
    ).rejects.toMatchObject({ status: 400 });
    expect(get).not.toHaveBeenCalled();
  },
);
