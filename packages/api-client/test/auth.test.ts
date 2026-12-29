import { describe, expect, it } from 'vitest';

import { createApiClient } from '../src';

const proof = 'synthetic-turnstile-proof';
const key = 'idem-key-1';
const user = {
  id: '2c03a90b-4e8e-4a3c-8f5f-7cf4f7f3d7d1',
  email: 'seller@example.com',
  phone: '+375291234567',
  emailVerifiedAt: null,
  phoneVerifiedAt: null,
  acceptedRulesVersion: 'synthetic-commerce-legal-fixture',
  displayName: 'Seller',
  slug: null,
  role: 'user',
  status: 'active',
  createdAt: '2026-09-23T00:00:00.000Z',
  updatedAt: '2026-09-23T00:00:00.000Z',
};

describe('auth client', () => {
  it('captures only the expected session in private transport and discovery responses', async () => {
    const binding = '11111111-1111-4111-8111-111111111111';
    const seen: Array<string | null> = [];
    const fetchImpl: typeof fetch = async (_url, init) => {
      seen.push(new Headers(init?.headers).get('x-bidplace-session'));
      return new Response(JSON.stringify({ user }), {
        headers: {
          'content-type': 'application/json',
          'x-bidplace-session': binding,
        },
      });
    };
    const base = { baseUrl: 'https://api.example.test', fetchImpl };
    const discovery = createApiClient(base);
    const bound = createApiClient({ ...base, sessionBinding: binding });
    await expect(discovery.auth.me()).resolves.toMatchObject({
      sessionBinding: binding,
    });
    await expect(bound.auth.me()).resolves.toMatchObject({
      sessionBinding: binding,
    });
    await bound.auth.acceptRules({
      rulesVersion: 'synthetic-commerce-legal-fixture',
    });
    expect(seen).toEqual([null, binding, binding]);
    const missing = createApiClient({
      ...base,
      fetchImpl: async () =>
        new Response(JSON.stringify({ user }), {
          headers: { 'content-type': 'application/json' },
        }),
    });
    await expect(missing.auth.me()).rejects.toMatchObject({
      kind: 'unexpected_response',
    });
  });
  it('requires the session marker only when onboarding installs an authenticated session', async () => {
    const binding = '11111111-1111-4111-8111-111111111111';
    const make = (data: unknown, marker?: string) =>
      createApiClient({
        baseUrl: 'https://api.example.test',
        fetchImpl: async () =>
          new Response(JSON.stringify(data), {
            headers: {
              'content-type': 'application/json',
              ...(marker ? { 'x-bidplace-session': marker } : {}),
            },
          }),
      });
    const authenticated = { next: 'authenticated', user, returnPath: '/' };
    await expect(
      make(authenticated, binding).auth.resumeOnboarding(),
    ).resolves.toMatchObject({ sessionBinding: binding });
    await expect(
      make(authenticated).auth.resumeOnboarding(),
    ).rejects.toMatchObject({ kind: 'unexpected_response' });
    await expect(
      make({ next: 'email' }).auth.resumeOnboarding(),
    ).resolves.toEqual({ next: 'email' });
  });
  it('parses rules acceptance as the canonical authenticated user response', async () => {
    const client = createApiClient({
      baseUrl: 'https://api.example.test',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            user: {
              id: '2c03a90b-4e8e-4a3c-8f5f-7cf4f7f3d7d1',
              email: 'seller@example.com',
              phone: '+375291234567',
              emailVerifiedAt: null,
              phoneVerifiedAt: null,
              acceptedRulesVersion: 'synthetic-commerce-legal-fixture',
              displayName: 'Seller',
              slug: null,
              role: 'user',
              status: 'active',
              createdAt: '2026-09-23T00:00:00.000Z',
              updatedAt: '2026-09-23T00:00:00.000Z',
            },
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    });

    await expect(
      client.auth.acceptRules({
        rulesVersion: 'synthetic-commerce-legal-fixture',
      }),
    ).resolves.toMatchObject({
      user: { acceptedRulesVersion: 'synthetic-commerce-legal-fixture' },
    });
  });

  it('reads slug availability and does not request an invalid nickname', async () => {
    const calls: string[] = [];
    const client = createApiClient({
      baseUrl: 'https://api.example.test',
      fetchImpl: async (input) => {
        calls.push(String(input));
        return new Response(JSON.stringify({ available: true }), {
          headers: { 'content-type': 'application/json' },
        });
      },
    });

    await expect(client.auth.slugAvailability('author')).resolves.toEqual({
      available: true,
    });
    expect(calls).toEqual([
      'https://api.example.test/api/auth/slug-availability?slug=author',
    ]);
    for (const slug of ['Niko 631', 'ab', 'a'.repeat(21)]) {
      await expect(client.auth.slugAvailability(slug)).rejects.toMatchObject({
        kind: 'validation',
      });
    }
    expect(calls).toHaveLength(1);
  });

  it('forwards the caller abort signal on logout', async () => {
    const controller = new AbortController();
    let seen: AbortSignal | undefined;
    const client = createApiClient({
      baseUrl: 'https://api.example.test',
      fetchImpl: async (_input, init) => {
        if (init?.signal?.aborted) {
          throw new DOMException('The operation was aborted', 'AbortError');
        }
        seen = init?.signal ?? undefined;
        return new Response(JSON.stringify({ ok: true }), {
          headers: { 'content-type': 'application/json' },
        });
      },
    });

    await expect(
      client.auth.logout({ signal: controller.signal }),
    ).resolves.toEqual({
      ok: true,
    });
    expect(seen).toBe(controller.signal);

    controller.abort();
    await expect(
      client.auth.logout({ signal: controller.signal }),
    ).rejects.toMatchObject({
      name: 'AbortError',
    });
  });

  it('rejects a blank OTP or forgot proof and a short idempotency key before fetch', async () => {
    const calls: string[] = [];
    const client = createApiClient({
      baseUrl: 'https://api.example.test',
      fetchImpl: async (input) => {
        calls.push(String(input));
        return new Response(
          JSON.stringify({ ok: true, delivery: 'accepted' }),
          {
            headers: { 'content-type': 'application/json' },
          },
        );
      },
    });

    expect(() =>
      client.auth.requestEmailVerification({
        idempotencyKey: key,
        turnstileToken: '',
      }),
    ).toThrow(expect.objectContaining({ kind: 'validation' }));
    expect(() =>
      client.auth.requestEmailVerification({
        idempotencyKey: 'short',
        turnstileToken: proof,
      }),
    ).toThrow(expect.objectContaining({ kind: 'validation' }));
    expect(() =>
      client.auth.verifyEmailVerification({
        code: '123456',
        idempotencyKey: 'short',
      }),
    ).toThrow(expect.objectContaining({ kind: 'validation' }));
    expect(() =>
      client.auth.forgotPassword({
        email: 'author@example.com',
        idempotencyKey: key,
        turnstileToken: '',
      }),
    ).toThrow(expect.objectContaining({ kind: 'validation' }));
    expect(() =>
      client.auth.forgotPassword({
        email: 'author@example.com',
        idempotencyKey: 'short',
        turnstileToken: proof,
      }),
    ).toThrow(expect.objectContaining({ kind: 'validation' }));
    expect(calls).toEqual([]);
  });

  it('sends login without a Turnstile proof and forwards one when the caller has it', async () => {
    const bodies: unknown[] = [];
    const client = createApiClient({
      baseUrl: 'https://api.example.test',
      fetchImpl: async (_input, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ user }), {
          headers: {
            'content-type': 'application/json',
            'x-bidplace-session': '11111111-1111-4111-8111-111111111111',
          },
        });
      },
    });

    const credentials = {
      email: 'author@example.com',
      password: 'password123',
    };
    await expect(client.auth.login(credentials)).resolves.toMatchObject({
      user: { email: user.email },
    });
    await expect(
      client.auth.login({ ...credentials, turnstileToken: proof }),
    ).resolves.toMatchObject({ user: { email: user.email } });
    expect(bodies).toEqual([
      credentials,
      { ...credentials, turnstileToken: proof },
    ]);
  });

  it('keeps OTP delivery on the parsed send response', async () => {
    const client = createApiClient({
      baseUrl: 'https://api.example.test',
      fetchImpl: async () =>
        new Response(JSON.stringify({ ok: true, delivery: 'unknown' }), {
          headers: { 'content-type': 'application/json' },
        }),
    });

    await expect(
      client.auth.requestEmailVerification({
        idempotencyKey: key,
        turnstileToken: proof,
      }),
    ).resolves.toEqual({ ok: true, delivery: 'unknown' });
  });
});
