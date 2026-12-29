import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadCover } from '../../../../src/lib/share-card/media';

vi.mock('../../../../src/lib/environment', () => ({
  getApiUrl: () => 'https://api.example.invalid',
}));
const path = '/api/images/11111111-1111-4111-8111-111111111111';
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('share card cover loading', () => {
  it('fetches public covers without session credentials', async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ 'Content-Type': 'image/png' }),
      blob: async () => new Blob(['img']),
    });
    vi.stubGlobal('fetch', fetch);
    await loadCover(path, 'public');
    expect(fetch).toHaveBeenCalledWith(`https://api.example.invalid${path}`, {
      credentials: 'omit',
      mode: 'cors',
      redirect: 'error',
    });
  });
  it('uses only the supplied session-bound image reader for a retained cover', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const read = vi.fn(async () => new Blob(['image'], { type: 'image/png' }));
    expect((await loadCover(path, read)).type).toBe('image/png');
    expect(read).toHaveBeenCalledWith(path.slice('/api/images/'.length));
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each([
    `${path}?source=true`,
    'https://evil.invalid' + path,
    '/api/products/x/story-images/y',
  ])(
    'rejects non-snapshot source %s before asking the authenticated reader',
    async (url) => {
      const read = vi.fn();
      await expect(loadCover(url, read)).rejects.toThrow();
      expect(read).not.toHaveBeenCalled();
    },
  );
  it('reports blocked, failed and non-image loads', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockRejectedValueOnce(new TypeError('CORS'))
        .mockResolvedValueOnce({ ok: false })
        .mockResolvedValueOnce({
          ok: true,
          headers: new Headers({ 'Content-Type': 'text/html' }),
        }),
    );
    await expect(loadCover(path, 'public')).rejects.toThrow();
    await expect(loadCover(path, 'public')).rejects.toThrow();
    await expect(loadCover(path, 'public')).rejects.toThrow();
  });
});
