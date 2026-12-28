import sharp from 'sharp';
import { randomBytes } from 'node:crypto';
import { LocalMediaObjectStore } from '../../../../src/core/media/media-object-store';
import { describe, expect, it } from 'vitest';
import { SharpImageProcessor } from '../../../../src/core/media/media-pipeline';
import { publicMediaUrl } from '../../../../src/core/media/public-media-cache';

describe('MVP media pipeline', () => {
  it('keeps a metadata-free private source, a small preview and a deterministic full derivative', async () => {
    const input = await sharp({
      create: {
        width: 3000,
        height: 1700,
        channels: 4,
        background: '#11559980',
      },
    })
      .png()
      .withMetadata({ orientation: 6 })
      .withExif({ IFD0: { Artist: 'Private author' } })
      .toBuffer();
    const [source, preview] = await new SharpImageProcessor().process(
      { buffer: input, mimetype: 'image/png' },
      'WORK_PHOTO',
    );
    const master = await sharp(source!.bytes).metadata();
    expect(master.exif).toBeUndefined();
    expect(master.icc).toBeUndefined();
    expect(master.orientation).toBeUndefined();
    expect(master.height).toBeGreaterThan(master.width!);
    expect(master.hasAlpha).toBe(true);
    expect(source!.bytes.length).toBeLessThanOrEqual(5 * 1024 * 1024);
    expect(Math.max(preview!.width, preview!.height)).toBe(640);
    const full = await new SharpImageProcessor().derivative(
      source!.bytes,
      'FULL',
    );
    expect(Math.max(full.width, full.height)).toBe(2560);
    expect(full.sha256).toBe(
      (await new SharpImageProcessor().derivative(source!.bytes, 'FULL'))
        .sha256,
    );
  });

  it('does not re-use an old publicly cached key or accept source paths', () => {
    const id = '11111111-1111-4111-a111-111111111111';
    expect(
      publicMediaUrl(
        'https://media.example.test',
        `assets/${id}/g2/p2/preview.webp`,
      ),
    ).toBe(`https://media.example.test/assets/${id}/g2/p2/preview.webp`);
    expect(() =>
      publicMediaUrl(
        'https://media.example.test',
        `assets/${id}/p2/preview.webp`,
      ),
    ).toThrow();
    expect(() =>
      publicMediaUrl('https://media.example.test', `assets/${id}/source.jpeg`),
    ).toThrow();
  });
});

describe('upload input limits', () => {
  it('compresses oversized noisy artwork and preserves alpha within byte budgets', async () => {
    const processor = new SharpImageProcessor();
    const edge = 1800;
    const input = await sharp(randomBytes(edge * edge * 4), {
      raw: { width: edge, height: edge, channels: 4 },
    })
      .png()
      .toBuffer();
    expect(input.length).toBeGreaterThan(5 * 1024 * 1024);
    expect(input.length).toBeLessThan(25 * 1024 * 1024);
    const [source, preview] = await processor.process(
      { buffer: input, mimetype: 'image/png' },
      'WORK_PHOTO',
    );
    const full = await processor.derivative(source!.bytes, 'FULL');
    expect(source!.bytes.length).toBeLessThanOrEqual(5 * 1024 * 1024);
    expect(source!.width).toBeGreaterThanOrEqual(1600);
    expect(await sharp(source!.bytes).metadata()).toMatchObject({
      hasAlpha: true,
    });
    expect(preview!.bytes.length).toBeLessThanOrEqual(512 * 1024);
    expect(full.bytes.length).toBeLessThanOrEqual(3 * 1024 * 1024);
  }, 20_000);

  it('rejects attempts to use a private key in the local public tier or escape its directory', async () => {
    const store = new LocalMediaObjectStore(
      '/tmp/unreachable-media-test-directory',
    );
    await expect(
      store.get(
        'PUBLIC',
        'assets/11111111-1111-4111-a111-111111111111/source.jpeg',
      ),
    ).rejects.toThrow();
    await expect(
      store.get('PRIVATE', '../other/source.jpeg'),
    ).rejects.toThrow();
  });

  it('accepts only actual JPEG, PNG and WebP bytes when the declared type agrees', async () => {
    const processor = new SharpImageProcessor();
    for (const format of ['jpeg', 'png', 'webp'] as const) {
      const buffer = await sharp({
        create: { width: 12, height: 10, channels: 3, background: 'red' },
      })
        .toFormat(format)
        .toBuffer();
      const mimetype = 'image/' + format;
      const result = await processor.process(
        { buffer, mimetype },
        'WORK_PHOTO',
      );
      expect(result.map((image) => image.variant)).toEqual([
        'SOURCE',
        'PREVIEW',
      ]);
      await expect(
        processor.process(
          { buffer, mimetype: format === 'png' ? 'image/webp' : 'image/png' },
          'WORK_PHOTO',
        ),
      ).rejects.toThrow();
    }
  });

  it('rejects MIME deception, corrupt and animated images, and the story size ceiling', async () => {
    const processor = new SharpImageProcessor();
    const png = await sharp({
      create: { width: 10, height: 10, channels: 3, background: 'red' },
    })
      .png()
      .toBuffer();
    const animatedWebp = Buffer.from(
      'UklGRroAAABXRUJQVlA4WAoAAAACAAAAAQAAAQAAQU5JTQYAAAD/////AABBTk1GRgAAAAAAAAAAAAEAAAEAAEYAAAJWUDggLgAAAPABAJ0BKgIAAgABQCYliAJ0ugADCQb7gAD++5bCe9sfP8OVPp2d36FGyiXzAABBTk1GQAAAAAAAAAAAAAAAAAAAAAIDAABWUDggKAAAAJQBAJ0BKgEAAQAAACYliAJ0ugADmAD+8iJf1difCfoPxW+oGaQAAAA=',
      'base64',
    );
    await expect(
      processor.process({ buffer: png, mimetype: 'image/jpeg' }, 'WORK_PHOTO'),
    ).rejects.toThrow();
    await expect(
      processor.process(
        { buffer: png.subarray(0, 20), mimetype: 'image/png' },
        'WORK_PHOTO',
      ),
    ).rejects.toThrow();
    await expect(
      processor.process(
        { buffer: animatedWebp, mimetype: 'image/webp' },
        'STORY_PHOTO',
      ),
    ).rejects.toThrow();
    await expect(
      processor.process(
        { buffer: Buffer.alloc(10 * 1024 * 1024 + 1), mimetype: 'image/png' },
        'STORY_PHOTO',
      ),
    ).rejects.toThrow('bytes');
  });
});
