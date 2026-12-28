import { describe, expect, it, vi } from 'vitest';
import { routeRequest, runScheduledTick } from './router';

function harness(
  response = () => Response.json({ public: true }),
  release: { hold?: string; control?: string; image?: string } = {},
) {
  const entries = new Map<string, Response>();
  const pending: Promise<unknown>[] = [];
  const cache = {
    match: vi.fn(async (request: Request) => entries.get(request.url)?.clone()),
    put: vi.fn(async (request: Request, response: Response) => { entries.set(request.url, response); }),
  };
  const fetchApi = vi.fn<(request: Request) => Promise<Response>>(async () => response());
  const getByName = vi.fn(() => ({ fetch: fetchApi }));
  const assets = vi.fn(async () => new Response('SPA'));
  const env = {
    API: { getByName }, ASSETS: { fetch: assets }, INTERNAL_TICK_SECRET: 'synthetic-internal-tick',
    RELEASE_HOLD: release.hold, RELEASE_CONTROL: release.control,
    RELEASE_ID: 'a'.repeat(40), RELEASE_IMAGE: release.image ?? 'current',
  };
  const ctx = { waitUntil: (promise: Promise<unknown>) => { pending.push(promise); } };
  return { env, cache, fetchApi, getByName, assets, pending,
    request: (path: string, init?: RequestInit) => routeRequest(new Request('https://bid.place' + path, init), env, ctx, cache as unknown as Cache) };
}

describe('Cloudflare application boundary', () => {
  it.each(['GET', 'POST'])(
    'rejects external internal routes before the container (%s)',
    async (method) => {
      const h = harness();
      for (const path of [
        '/api/internal', '/api/internal/tick', '/api/internal/x',
        '/api/internal/tick?source=cron', '/api/%69nternal/tick',
        '/api/internal%2ftick', '/api//internal/tick',
        '/API/INTERNAL/tick', '/api/internal;x/tick',
        '/api/internal%252ftick', '/%61pi/internal/tick',
        '/api/other%2f..%2finternal/tick', '/api/internal%3ftick',
      ]) {
        const response = await h.request(path, { method, headers: { 'X-Internal-Tick': 'synthetic-internal-tick' } });
        expect(response.status).toBe(404);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
      }
      expect(h.getByName).not.toHaveBeenCalled();
      expect(h.assets).not.toHaveBeenCalled();
      expect(h.cache.match).not.toHaveBeenCalled();
    },
  );

  it.each(['GET', 'POST', 'HEAD', 'OPTIONS'])(
    'rejects sensitive-file API probes before the container (%s)',
    async (method) => {
      const h = harness();
      for (const path of [
        '/api/.env', '/api/.env.production', '/api/v2/.ENV',
        '/api/v2/%2eenv', '/api/v2/%252eenv',
        '/api/.git/config', '/api/%2egit/config',
        '/api/v3/db.sql', '/api/v3/dbase.zip',
        '/api/config/gcp-credentials.json', '/api/key.json',
        '/api/v1/.env;ignored/config',
        '/api/%E0%A4%A',
      ]) {
        const response = await h.request(path, { method });
        expect(response.status).toBe(404);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
      }
      expect(h.getByName).not.toHaveBeenCalled();
      expect(h.assets).not.toHaveBeenCalled();
      expect(h.cache.match).not.toHaveBeenCalled();
    },
  );

  it('sends one authenticated tick through the private container binding', async () => {
    const h = harness(() => Response.json({ skipped: false, completed: true, jobs: [{ name: 'media', processed: 1, failed: false }] }));
    const response = await runScheduledTick(h.env);
    expect(response.status).toBe(200);
    expect(h.getByName).toHaveBeenCalledExactlyOnceWith('portfolio-api');
    expect(h.fetchApi).toHaveBeenCalledTimes(1);
    const request = h.fetchApi.mock.calls[0][0];
    expect(request.url).toBe('http://container/api/internal/tick');
    expect(request.method).toBe('POST');
    expect(request.headers.get('X-Internal-Tick')).toBe('synthetic-internal-tick');
  });

  it.each([
    () => new Response('sensitive upstream body', { status: 500 }),
    () => Response.json({ skipped: false, completed: false, jobs: [{ name: 'sensitive job name', failed: true }] }),
    () => Response.json({ skipped: false, completed: false, jobs: [{ name: 'media', failed: false }] }),
    () => Response.json({ skipped: false, jobs: [{ name: 'media', failed: false }] }),
    () => Response.json({ skipped: false, completed: true, jobs: [] }),
    () => Response.json({ skipped: true, completed: true, jobs: [] }),
    () => Response.json({ skipped: true, completed: false, jobs: [{ name: 'media', failed: false }] }),
    () => new Response('invalid tick body'),
  ])('rejects failed scheduled ticks without exposing their response body', async (response) => {
    const h = harness(response);
    await expect(runScheduledTick(h.env)).rejects.toThrow(/^Scheduled tick failed$/);
  });

  it('accepts an explicit concurrent no-op without calling it a completed tick', async () => {
    const h = harness(() => Response.json({ skipped: true, completed: false, jobs: [] }));
    expect(await (await runScheduledTick(h.env)).json()).toEqual({ skipped: true, completed: false, jobs: [] });
  });

  it('sanitizes scheduled transport rejection', async () => {
    const h = harness();
    h.fetchApi.mockRejectedValue(new Error('sensitive transport details'));
    await expect(runScheduledTick(h.env)).rejects.toThrow(/^Scheduled tick failed$/);
  });

  it('does not wake the container during a release hold', async () => {
    const h = harness(undefined, { hold: 'closed' });
    expect((await runScheduledTick(h.env)).status).toBe(503);
    expect(h.getByName).not.toHaveBeenCalled();
  });

  it('rejects a missing tick secret before waking the container', async () => {
    const h = harness();
    h.env.INTERNAL_TICK_SECRET = '';
    await expect(runScheduledTick(h.env)).rejects.toThrow('INTERNAL_TICK_SECRET');
    expect(h.getByName).not.toHaveBeenCalled();
  });

  it('serves deep links through assets without starting the API', async () => {
    const h = harness();
    expect(await (await h.request('/works/example')).text()).toBe('SPA');
    expect(h.getByName).not.toHaveBeenCalled();
  });

  it('routes other unknown API paths to Nest rather than the SPA', async () => {
    const h = harness(() => new Response('missing', { status: 404 }));
    expect((await h.request('/api/unknown')).status).toBe(404);
    expect(h.assets).not.toHaveBeenCalled();
    expect(h.getByName).toHaveBeenCalledWith('portfolio-api');
  });

  it('does not cache a public lot nested under a cached work', async () => {
    const h = harness(() => Response.json({ public: true }, { headers: { Vary: 'Origin' } }));
    await h.request('/api/works/x/lot');
    await h.request('/api/works/x/lot');
    expect(h.fetchApi).toHaveBeenCalledTimes(2);
    expect(h.cache.match).not.toHaveBeenCalled();
    expect(h.cache.put).not.toHaveBeenCalled();
  });

  it('reuses anonymous category JSON without mixing query filters', async () => {
    const h = harness(() => Response.json({ public: true }, { headers: { Vary: 'Origin' } }));
    expect((await h.request('/api/categories?q=painting')).headers.get('X-Bidplace-Cache')).toBe('MISS');
    await Promise.all(h.pending);
    expect((await h.request('/api/categories?q=painting')).headers.get('X-Bidplace-Cache')).toBe('HIT');
    await h.request('/api/categories?q=drawing');
    expect(h.fetchApi).toHaveBeenCalledTimes(2);
  });

  it('never serves stale publication metadata from the edge after hide or ban', async () => {
    let visible = true;
    const h = harness(() => Response.json({ works: visible ? ['work'] : [] }));
    for (const path of [
      '/api/works?page=1', '/api/works/example', '/api/authors', '/api/authors/example',
      '/api/portfolio/home', '/api/portfolio/facets',
    ]) {
      // Simulate entries left by an older Worker, not only an empty cache.
      await h.cache.put(new Request('https://bid.place' + path), Response.json({ works: ['stale'] }));
      h.cache.put.mockClear();
      visible = true;
      const before = await h.request(path);
      expect(await before.json()).toEqual({ works: ['work'] });
      visible = false;
      const after = await h.request(path);
      expect(await after.json()).toEqual({ works: [] });
      expect(after.headers.get('Cache-Control')).toBe('no-store');
      expect(after.headers.get('X-Bidplace-Cache')).toBeNull();
      expect(h.cache.match).not.toHaveBeenCalled();
      expect(h.cache.put).not.toHaveBeenCalled();
    }
    expect(h.fetchApi).toHaveBeenCalledTimes(12);
  });

  it.each([
    ['/api/auth/me', {}], ['/api/admin/works', {}], ['/api/images/private', {}],
    ['/api/categories', { method: 'POST' }], ['/api/categories', { headers: { Cookie: 'session=opaque' } }],
    ['/api/categories', { headers: { Authorization: 'Bearer opaque' } }],
    ['/api/categories', { headers: { Range: 'bytes=0-9' } }],
    ['/api/categories', { headers: { Origin: 'https://other.invalid' } }],
  ])('never caches private or credentialed requests: %s %j', async (path, init) => {
    const h = harness();
    await h.request(path, init);
    await h.request(path, init);
    expect(h.fetchApi).toHaveBeenCalledTimes(2);
    expect(h.cache.match).not.toHaveBeenCalled();
    expect(h.cache.put).not.toHaveBeenCalled();
  });

  it.each([
    () => Response.json({}, { status: 500 }),
    () => Response.json({}, { headers: { 'Set-Cookie': 'session=opaque' } }),
    () => Response.json({}, { headers: { 'Cache-Control': 'private' } }),
    () => Response.json({}, { headers: { 'Cache-Control': 'no-store' } }),
    () => Response.json({}, { headers: { Vary: 'Authorization' } }),
    () => new Response('<html>error</html>', { headers: { 'Content-Type': 'text/html' } }),
  ])('does not store unsafe or failed public responses', async (response) => {
    const h = harness(response);
    await h.request('/api/categories');
    expect(h.cache.put).not.toHaveBeenCalled();
  });

  it('preserves sessions and bodies while replacing spoofed proxy headers', async () => {
    const h = harness();
    await h.request('/api/auth/login', { method: 'POST', body: 'payload', headers: {
      'X-Internal-Tick': 'synthetic-external-tick', Cookie: 'session=opaque', 'CF-Connecting-IP': '192.0.2.1', 'X-Forwarded-For': 'spoof',
      'X-Forwarded-Proto': 'http', 'X-Real-IP': 'spoof', Forwarded: 'for=spoof',
    } });
    const forwarded = h.fetchApi.mock.calls[0][0];
    expect(forwarded.headers.has('X-Internal-Tick')).toBe(false);
    expect(forwarded.headers.get('Cookie')).toBe('session=opaque');
    expect(forwarded.headers.get('X-Forwarded-For')).toBe('192.0.2.1');
    expect(forwarded.headers.get('X-Forwarded-Proto')).toBe('https');
    expect(forwarded.headers.has('Forwarded')).toBe(false);
    expect(forwarded.headers.has('X-Real-IP')).toBe(false);
    expect(await forwarded.text()).toBe('payload');
  });

  it('maintenance rejects every API path before cache or the container', async () => {
    const h = harness(() => Response.json({ public: true }), { hold: 'closed', control: 'local-release-control-value' });
    for (const path of ['/api', '/api/', '/api/auth/register', '/api/sellers/me']) {
      const response = await h.request(path, { method: 'POST', body: 'write' });
      expect(response.status).toBe(503);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
    expect(h.cache.match).not.toHaveBeenCalled();
    expect(h.cache.put).not.toHaveBeenCalled();
    expect(h.getByName).not.toHaveBeenCalled();
    expect(await (await h.request('/works/example')).text()).toBe('SPA');
    const again = await h.request('/api/works');
    expect(again.status).toBe(503);
    expect(h.getByName).not.toHaveBeenCalled();
  });

  it('does not stop the container from an unauthenticated request', async () => {
    const h = harness(() => Response.json({ status: 'stopped' }), { hold: 'closed', control: 'local-release-control-value' });
    expect((await h.request('/_release/stop', { method: 'POST' })).status).toBe(404);
    expect((await h.request('/_release/stop', {
      method: 'POST', headers: { Authorization: 'Bearer wrong-release-control-value' },
    })).status).toBe(404);
    expect((await h.request('/_release/state')).status).toBe(404);
    expect(h.getByName).not.toHaveBeenCalled();
    expect(h.cache.match).not.toHaveBeenCalled();
  });

  it('confirms stop by container state and keeps maintenance closed', async () => {
    const h = harness(() => Response.json({ status: 'stopping', lastChange: 1 }), {
      hold: 'closed', control: 'local-release-control-value', image: 'previous',
    });
    const stopping = await h.request('/_release/stop', {
      method: 'POST', headers: { Authorization: 'Bearer local-release-control-value' },
    });
    expect(stopping.status).toBe(409);
    expect(await stopping.json()).toMatchObject({ status: 'stopping', releaseImage: 'previous' });
    expect(h.cache.match).not.toHaveBeenCalled();
    const forwarded = h.fetchApi.mock.calls[0][0];
    expect(forwarded.headers.get('Authorization')).toBeNull();
    expect(new URL(forwarded.url).pathname).toBe('/__release/stop');
    expect((await h.request('/api/auth/slug', { method: 'POST' })).status).toBe(503);
    h.fetchApi.mockResolvedValueOnce(Response.json({ status: 'stopped', lastChange: 2 }));
    const stopped = await h.request('/_release/state', {
      headers: { Authorization: 'Bearer local-release-control-value' },
    });
    expect(stopped.status).toBe(200);
    expect(await stopped.json()).toMatchObject({ status: 'stopped', releaseId: 'a'.repeat(40) });
  });
});
