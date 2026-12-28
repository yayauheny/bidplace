import { describe, expect, it } from 'vitest';
import { encodeAdminQueueCursor } from '@bidplace/contracts';
import { createApiClient } from '../src';

const id = '00000000-0000-4000-8000-000000000001';
const now = '2026-12-28T12:00:00.000Z';
const user = {
  id,
  email: 'artist@example.test',
  displayName: 'Artist',
  role: 'user',
  status: 'active',
  tradeBlockedAt: null,
  tradeBlockReason: null,
};
function clientFor(response: unknown, status = 200) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    credentials: 'include',
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), ...(init ? { init } : {}) });
      return new Response(JSON.stringify(response), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  return { client, calls };
}
describe('current admin client', () => {
  it('uses the single bounded queue and forwards the request signal', async () => {
    const cursor = encodeAdminQueueCursor({ updatedAt: now, id });
    const { client, calls } = clientFor({ items: [], nextCursor: cursor });
    const signal = new AbortController().signal;
    await expect(
      client.admin.listSellerSummaries(
        { limit: 20, cursor, search: 'Anna' },
        { signal },
      ),
    ).resolves.toEqual({ items: [], nextCursor: cursor });
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe('/api/admin/seller-profiles/summary');
    expect(url.searchParams.get('cursor')).toBe(cursor);
    expect(url.searchParams.get('limit')).toBe('20');
    expect(calls[0]?.init?.signal).toBe(signal);
  });
  it('sends the captured version instead of revision IDs', async () => {
    const { client, calls } = clientFor({ message: 'Conflict' }, 409);
    await expect(
      client.admin.updateProductStatus(id, {
        status: 'ARCHIVED',
        expectedVersion: 4,
        reason: 'Hide',
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(new URL(calls[0]!.url).pathname).toBe(
      `/api/admin/products/${id}/status`,
    );
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      status: 'ARCHIVED',
      expectedVersion: 4,
      reason: 'Hide',
    });
  });
  it('uses explicit trade-block and stable session-revoke key', async () => {
    const { client, calls } = clientFor(user);
    await expect(
      client.admin.updateTradeBlock(id, {
        blocked: true,
        reason: 'Manual review',
      }),
    ).resolves.toEqual(user);
    await expect(
      client.admin.revokeUserSessions(id, {
        reason: 'Incident',
        idempotencyKey: 'key-123456',
      }),
    ).resolves.toEqual(user);
    expect(new URL(calls[0]!.url).pathname).toBe(
      `/api/admin/users/${id}/trade-block`,
    );
    expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({
      reason: 'Incident',
      idempotencyKey: 'key-123456',
    });
  });
  it('fetches a private preview using the authenticated generic asset route', async () => {
    let url = '';
    let credentials: RequestCredentials | undefined;
    const client = createApiClient({
      baseUrl: 'https://api.example.test',
      credentials: 'include',
      fetchImpl: async (input, init) => {
        url = String(input);
        credentials = init?.credentials;
        return new Response(new Uint8Array([1, 2, 3]), {
          headers: { 'content-type': 'image/webp' },
        });
      },
    });
    await client.admin.getProductImage(id);
    expect(new URL(url).pathname).toBe(`/api/images/${id}`);
    expect(credentials).toBe('include');
  });
});
