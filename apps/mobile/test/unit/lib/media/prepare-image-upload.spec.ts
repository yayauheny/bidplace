import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  containedDimensions,
  prepareImageUpload,
  prepareWorkPhotoInput,
  readImageUpload,
} from '../../../../src/lib/media/prepare-image-upload';
import {
  composePhotoEdit,
  originalPhotoEdit,
  photoPixelCrop,
  preparePhotoEdit,
  transformedPhotoSize,
} from '../../../../src/lib/media/photo-edit';

const renderer = vi.hoisted(() => ({
  resize: vi.fn(),
  flip: vi.fn(),
  rotate: vi.fn(),
  crop: vi.fn(),
  save: vi.fn(),
  renderRelease: vi.fn(),
  contextRelease: vi.fn(),
  manipulate: vi.fn(),
  removeTemporary: vi.fn(),
}));
vi.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
  FlipType: { Horizontal: 'horizontal', Vertical: 'vertical' },
  ImageManipulator: { manipulate: renderer.manipulate },
}));
vi.mock('../../../../src/lib/media/temporary-image', () => ({
  deleteGeneratedImage: renderer.removeTemporary,
}));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

const options = {
  maxDimension: 1600,
  maxBytes: 10,
  maxSourceBytes: 100,
  quality: 0.85,
};
const file = (format: string, value = 'source') =>
  new File([value], 'photo.' + format, { type: 'image/' + format });
const input = (source = file('png'), width = 4000, height = 3000) => ({
  uri: 'blob:source',
  file: source,
  width,
  height,
});
const encoded = (mime: string, value: string) =>
  new Response(new Blob([value], { type: mime }));

function stageEncoder() {
  renderer.manipulate.mockReturnValue({
    resize: renderer.resize,
    flip: renderer.flip,
    rotate: renderer.rotate,
    crop: renderer.crop,
    renderAsync: async () => ({
      saveAsync: renderer.save,
      release: renderer.renderRelease,
    }),
    release: renderer.contextRelease,
  });
}
function stageAttempts(uris: string[], sizes: number[]) {
  stageEncoder();
  const fetch = vi.spyOn(globalThis, 'fetch');
  for (const [index, uri] of uris.entries()) {
    renderer.save.mockResolvedValueOnce({ uri });
    fetch.mockResolvedValueOnce(
      encoded('image/png', 'x'.repeat(sizes[index]!)),
    );
  }
}

beforeEach(() => {
  vi.resetAllMocks();
  renderer.removeTemporary.mockResolvedValue(undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('device media policy', () => {
  it('preflights the actual story byte cap and normalizes HEIC before opening the editor, keeping only the prepared blob', async () => {
    const artwork = input(file('jpeg'), 4000, 3000);
    const work = await prepareWorkPhotoInput(artwork, 'WORK_PHOTO');
    expect(work.input.file).toBe(artwork.file);
    expect(renderer.manipulate).not.toHaveBeenCalled();
    const untyped = new Blob(['jpeg-contents']);
    const hinted = await prepareWorkPhotoInput(
      {
        uri: 'blob:untyped',
        file: untyped,
        mimeType: 'image/jpeg',
        width: 4000,
        height: 3000,
      },
      'WORK_PHOTO',
    );
    expect(hinted.input.file?.type).toBe('image/jpeg');
    expect(await hinted.input.file?.text()).toBe('jpeg-contents');
    expect(renderer.manipulate).not.toHaveBeenCalled();
    await hinted.dispose();
    const oversizedStory = input(
      new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'story.png', {
        type: 'image/png',
      }),
    );
    stageEncoder();
    renderer.save.mockResolvedValueOnce({
      uri: 'blob:story-ready',
      width: 3840,
      height: 2880,
    });
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(encoded('image/png', 'story-ready'));
    const story = await prepareWorkPhotoInput(oversizedStory, 'STORY_PHOTO');
    expect(fetch).toHaveBeenCalledExactlyOnceWith('blob:story-ready');
    expect(story.input).toMatchObject({
      uri: 'blob:story-ready',
      width: 3840,
      height: 2880,
      mimeType: 'image/png',
    });
    expect(await story.input.file?.text()).toBe('story-ready');
    expect((await preparePhotoEdit(story.input, originalPhotoEdit)).blob).toBe(
      story.input.file,
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    renderer.save.mockResolvedValueOnce({
      uri: 'blob:heic-ready',
      width: 3840,
      height: 2880,
    });
    fetch.mockResolvedValueOnce(encoded('image/jpeg', 'heic-ready'));
    const heic = await prepareWorkPhotoInput(input(file('heic')), 'WORK_PHOTO');
    expect(heic.input.mimeType).toBe('image/jpeg');
    expect(heic.input.file?.type).toBe('image/jpeg');
    await story.dispose();
    await heic.dispose();
    await work.dispose();
    expect(renderer.removeTemporary.mock.calls).toEqual([
      ['blob:story-ready'],
      ['blob:heic-ready'],
    ]);
  });

  it('crops the full private source at high resolution, retaining the encoded blob for the next upload without fetching it again', async () => {
    stageEncoder();
    renderer.save.mockResolvedValueOnce({
      uri: 'blob:cropped',
      width: 2000,
      height: 1500,
    });
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(encoded('image/jpeg', 'cropped'));
    const edited = await preparePhotoEdit(input(file('jpeg'), 4000, 3000), {
      ...originalPhotoEdit,
      crop: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 },
    });
    expect(renderer.crop).toHaveBeenCalledExactlyOnceWith({
      originX: 1000,
      originY: 750,
      width: 2000,
      height: 1500,
    });
    expect(edited.input.file).toBe(edited.blob);
    const upload = await prepareWorkPhotoInput(edited.input, 'WORK_PHOTO');
    expect(upload.input.file).toBe(edited.blob);
    expect(fetch).toHaveBeenCalledExactlyOnceWith('blob:cropped');
    await upload.dispose();
    edited.dispose();
  });

  it('keeps unedited artwork bytes and supported small uploads unchanged', async () => {
    // The Work source reader accepts the original even before dimensions are known.
    const original = file('heic');
    await expect(
      readImageUpload({ uri: 'blob:source', file: original }, original.size),
    ).resolves.toBe(original);
    const artwork = input(file('png'));
    const unedited = await preparePhotoEdit(artwork, originalPhotoEdit);
    expect(unedited.blob).toBe(artwork.file);
    expect(unedited.input).toBe(artwork);
    unedited.dispose();
    for (const format of ['jpeg', 'png', 'webp']) {
      const small = input(file(format), 800, 600);
      expect(await prepareImageUpload(small, options)).toEqual({
        uri: small.uri,
        blob: small.file,
        width: 800,
        height: 600,
      });
    }
    expect(renderer.manipulate).not.toHaveBeenCalled();
    expect(renderer.removeTemporary).not.toHaveBeenCalled();
  });

  it('rejects empty/oversized input, picker byte hints and invalid dimensions without processing', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    for (const [source, code] of [
      [file('png', ''), 'EMPTY_FILE'],
      [
        file('jpeg', 'x'.repeat(options.maxSourceBytes + 1)),
        'SOURCE_TOO_LARGE',
      ],
    ] as const) {
      await expect(
        readImageUpload(input(source), options.maxSourceBytes),
      ).rejects.toMatchObject({ code });
      await expect(
        prepareImageUpload(input(source), options),
      ).rejects.toMatchObject({ code });
    }
    const picker = {
      uri: 'blob:large',
      width: 500,
      height: 500,
      fileSize: options.maxSourceBytes + 1,
    };
    await expect(
      readImageUpload(picker, options.maxSourceBytes),
    ).rejects.toMatchObject({ code: 'SOURCE_TOO_LARGE' });
    await expect(prepareImageUpload(picker, options)).rejects.toMatchObject({
      code: 'SOURCE_TOO_LARGE',
    });
    await expect(
      prepareImageUpload(input(file('png'), 0, 600), options),
    ).rejects.toMatchObject({ code: 'INVALID_DIMENSIONS' });
    expect(fetch).not.toHaveBeenCalled();
    expect(renderer.manipulate).not.toHaveBeenCalled();
  });

  it('reports read failures and releases only a generated file when its output cannot be read', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('unavailable'));
    await expect(
      readImageUpload({ uri: 'blob:unavailable' }, options.maxSourceBytes),
    ).rejects.toMatchObject({ code: 'READ_FAILED' });
    expect(renderer.manipulate).not.toHaveBeenCalled();
    stageEncoder();
    renderer.save.mockResolvedValue({ uri: 'blob:unreadable' });
    await expect(prepareImageUpload(input(), options)).rejects.toMatchObject({
      code: 'READ_FAILED',
    });
    expect(fetch).toHaveBeenCalledWith('blob:unreadable');
    expect(renderer.removeTemporary).toHaveBeenCalledExactlyOnceWith(
      'blob:unreadable',
    );
    expect(renderer.contextRelease).toHaveBeenCalledOnce();
    expect(renderer.renderRelease).toHaveBeenCalledOnce();
  });

  it('maps crop coordinates into rotated bounds and never upscales contained dimensions', () => {
    expect(containedDimensions(6000, 4000, 1600)).toEqual({
      width: 1600,
      height: 1067,
    });
    expect(containedDimensions(200, 400, 1600)).toEqual({
      width: 200,
      height: 400,
    });
    for (const rotation of [0, 90, 180, 270]) {
      const size = transformedPhotoSize(801, 603, rotation);
      expect(size).toEqual(
        rotation % 180
          ? { width: 603, height: 801 }
          : { width: 801, height: 603 },
      );
      const crop = photoPixelCrop(
        { x: 0.1, y: 0.2, width: 0.9, height: 0.8 },
        size.width,
        size.height,
      );
      expect(crop.originX + crop.width).toBe(size.width);
      expect(crop.originY + crop.height).toBe(size.height);
      expect(crop.width).toBeGreaterThan(0);
    }
  });

  it('composes reopened edits from the original in the correct noncommutative order', () => {
    const first = { ...originalPhotoEdit, rotate: 90, flipHorizontal: true };
    const crop = { x: 0.2, y: 0.1, width: 0.5, height: 0.7 };
    const second = { ...originalPhotoEdit, rotate: 270, crop };
    expect(composePhotoEdit(first, second)).toEqual({
      ...originalPhotoEdit,
      flipHorizontal: true,
      crop,
    });
    expect(
      composePhotoEdit(originalPhotoEdit, {
        ...originalPhotoEdit,
        rotate: 180,
        flipHorizontal: true,
        flipVertical: true,
      }),
    ).toEqual(originalPhotoEdit);
  });

  it('passes the confirmed flip, rotate and crop into one Expo render and disposes temporary URLs', async () => {
    stageEncoder();
    const operations: unknown[] = [];
    for (const op of ['flip', 'rotate', 'crop'] as const) {
      renderer[op].mockImplementation((value) => operations.push([op, value]));
    }
    renderer.save.mockResolvedValue({
      uri: 'blob:rendered',
      width: 20,
      height: 40,
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      encoded('image/png', 'result'),
    );
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const result = await preparePhotoEdit(input(file('png'), 80, 40), {
      ...originalPhotoEdit,
      rotate: 90,
      flipHorizontal: true,
      crop: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 },
    });
    try {
      expect(operations).toEqual([
        ['flip', 'horizontal'],
        ['rotate', 90],
        ['crop', { originX: 10, originY: 20, width: 20, height: 40 }],
      ]);
      expect(renderer.manipulate).toHaveBeenCalledOnce();
      expect(renderer.save).toHaveBeenCalledExactlyOnceWith({
        format: 'png',
        compress: 1,
      });
      expect(result.input).toMatchObject({ width: 20, height: 40 });
      expect(await result.blob.text()).toBe('result');
      expect(renderer.removeTemporary).toHaveBeenCalledExactlyOnceWith(
        'blob:rendered',
      );
      expect(renderer.renderRelease).toHaveBeenCalledOnce();
      expect(renderer.contextRelease).toHaveBeenCalledOnce();
    } finally {
      result.dispose();
    }
    expect(revoke).toHaveBeenCalledWith(result.input.uri);
  });

  it('chooses the requested device encoder and bounds HEIC conversion / PNG resizing', async () => {
    stageEncoder();
    renderer.save.mockResolvedValue({ uri: 'blob:converted' });
    const fetch = vi.spyOn(globalThis, 'fetch');
    const cases = [
      {
        source: 'heic',
        width: 4000,
        height: 3000,
        format: 'jpeg',
        dimensions: { width: 1600, height: 1200 },
      },
      {
        source: 'png',
        width: 2500,
        height: 1600,
        format: 'png',
        dimensions: { width: 1600, height: 1024 },
      },
      {
        source: 'jpeg',
        width: 300,
        height: 200,
        format: 'png',
        requested: 'png',
        dimensions: { width: 300, height: 200 },
      },
      {
        source: 'heic',
        width: 2000,
        height: 1200,
        format: 'png',
        requested: 'png',
        dimensions: { width: 1600, height: 960 },
      },
    ] as const;
    for (const row of cases) {
      fetch.mockResolvedValueOnce(encoded('image/' + row.format, 'result'));
      const prepared = await prepareImageUpload(
        input(file(row.source), row.width, row.height),
        {
          ...options,
          ...('requested' in row ? { format: row.requested } : {}),
        },
      );
      expect(renderer.resize).toHaveBeenLastCalledWith(row.dimensions);
      expect(renderer.save).toHaveBeenLastCalledWith({
        format: row.format,
        compress: options.quality,
      });
      expect(prepared.blob.type).toBe('image/' + row.format);
      expect(prepared.uri).toBe('blob:converted');
    }
    // This verifies our format choice and resource ownership, not pixel quality inside Expo.
    expect(renderer.renderRelease).toHaveBeenCalledTimes(cases.length);
    expect(renderer.contextRelease).toHaveBeenCalledTimes(cases.length);
  });

  it('falls back within the byte budget and preserves the accepted upload and original', async () => {
    const uris = ['blob:try-0', 'blob:try-1', 'blob:try-2', 'blob:accepted'];
    stageAttempts(uris, [11, 11, 11, 7]);
    const original = input();
    const result = await prepareImageUpload(original, options);
    expect(result.uri).toBe('blob:accepted');
    expect(result.blob.size).toBe(7);
    expect(renderer.resize).toHaveBeenLastCalledWith({
      width: 640,
      height: 480,
    });
    expect(renderer.removeTemporary.mock.calls.map((call) => call[0])).toEqual(
      uris.slice(0, 3),
    );
    expect(renderer.contextRelease).toHaveBeenCalledTimes(4);
    expect(renderer.renderRelease).toHaveBeenCalledTimes(4);
  });

  it('stops after the bounded retries and removes every rejected encoding', async () => {
    const uris = ['blob:try-0', 'blob:try-1', 'blob:try-2', 'blob:try-3'];
    stageAttempts(uris, [11, 11, 11, 11]);
    await expect(prepareImageUpload(input(), options)).rejects.toMatchObject({
      code: 'OUTPUT_TOO_LARGE',
    });
    expect(renderer.removeTemporary.mock.calls.map((call) => call[0])).toEqual(
      uris,
    );
    expect(renderer.contextRelease).toHaveBeenCalledTimes(4);
    expect(renderer.renderRelease).toHaveBeenCalledTimes(4);
  });
});
