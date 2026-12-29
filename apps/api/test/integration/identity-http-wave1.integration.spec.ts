import {
  Module,
  ServiceUnavailableException,
  type INestApplication,
} from '@nestjs/common';
import { SessionService } from '../../src/auth/session.service';
import { OidcProvidersService } from '../../src/auth/oidc-providers.service';
import { NestFactory } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@bidplace/database';
import { PasswordHasherService } from '../../src/auth/password-hasher.service';
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { AuthModule } from '../../src/auth/auth.module';
import { SocialAuthModule } from '../../src/auth/social-auth.module';
import {
  authResponseSchema,
  meResponseSchema,
  emailLoginStateSchema,
  onboardingResultSchema,
  providerStartResponseSchema,
  userContactsResponseSchema,
} from '@bidplace/contracts';
import { createTestIdentityProvider } from './test-identity-provider';
import { OtpModule } from '../../src/otp/otp.module';
import { PasswordResetModule } from '../../src/password-reset/password-reset.module';
import type { ServerEnv } from '../../src/core/config';
import { assertCurrentTradeRules } from '../../src/auth/legal-acceptance';
import { readPublishedTradeRules } from '../../src/auth/legal-documents';
import { configureHttpApp } from '../../src/bootstrap';
import { ServerEnvModule } from '../../src/core/config';
import { syntheticServerEnv } from '../../src/core/config/synthetic-server-env';
import { MailTransport } from '../../src/core/mail';
import { ApiExceptionFilter } from '../../src/core/errors';
import {
  lockTradeMutationGate,
  runTradeMutation,
} from '../../src/core/database';
import {
  createIntegrationDatabaseContext,
  type IntegrationDatabaseContext,
} from './test-database';
import { turnstileToken } from './abuse-request';

const LEGAL_VERSION = 'synthetic-identity-legal-v1';
const TRADE_VERSION = 'synthetic-trade-legal-v1';
const publication = vi.hoisted(() => ({ commerce: false }));
vi.mock('../../src/auth/legal-documents', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../src/auth/legal-documents')>();
  return {
    ...actual,
    readPublishedLegalDocuments: () => ({
      version: LEGAL_VERSION,
      documents: [
        'agreement',
        'privacy',
        'data-consent',
        'author-rules',
        'prohibited',
      ].map((id) => ({
        id,
        version: LEGAL_VERSION,
        title: 'Synthetic document',
        markdown: '# Synthetic content',
      })),
    }),
    readPublishedTradeRules: () =>
      publication.commerce
        ? { version: TRADE_VERSION, text: 'Synthetic trade rules' }
        : actual.readPublishedTradeRules(),
  };
});
const legal = {
  agreement: { version: LEGAL_VERSION, confirmed: true },
  privacy: { version: LEGAL_VERSION, confirmed: true },
  dataConsent: { version: LEGAL_VERSION, confirmed: true },
  age18Confirmed: true,
};
let database: IntegrationDatabaseContext;
let app: INestApplication;
let env: ServerEnv;
let identityProvider: Awaited<ReturnType<typeof createTestIdentityProvider>>;
let base: string;
let priorDatabaseUrl: string | undefined;
const mail: Array<{ to: string; text: string }> = [];
let holdMail:
  | { email: string; received: () => void; wait: Promise<void> }
  | undefined;
let counter = 0;
class Client {
  private cookiePair = '';
  private sessionBinding: string | null = null;
  private readonly ip = `198.51.100.${++counter}`;
  get rawCookie() {
    return this.cookiePair;
  }
  cloneSession(other: Client) {
    this.cookiePair = other.cookiePair;
    this.sessionBinding = other.sessionBinding;
  }
  async request(path: string, method = 'GET', body?: unknown, endpoint = base) {
    const headers: Record<string, string> = {
      origin: 'http://localhost:8081',
      'x-forwarded-for': this.ip,
    };
    if (this.cookiePair) headers.cookie = this.cookiePair;
    if (this.sessionBinding) headers['x-bidplace-session'] = this.sessionBinding;
    if (method !== 'GET') {
      headers['x-bidplace-request'] = '1';
      headers['content-type'] = 'application/json';
    }
    const result = await fetch(new URL(`/api${path}`, endpoint), {
      method,
      headers,
      redirect: 'manual',
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const sessionCookie = result.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith('bidplace_session='));
    if (sessionCookie) this.cookiePair = sessionCookie.split(';')[0] ?? '';
    if (result.ok || result.status === 302)
      this.sessionBinding = result.headers.get('x-bidplace-session') ?? this.sessionBinding;
    if (this.cookiePair === 'bidplace_session=' || (result.ok && path === '/auth/logout')) this.sessionBinding = null;
    return result;
  }
  get(path: string) {
    return this.request(path);
  }
  post(path: string, body?: unknown) {
    return this.request(path, 'POST', body);
  }
  put(path: string, body: unknown) {
    return this.request(path, 'PUT', body);
  }
}
const requestEmail = (email: string, action = 'register') => ({
  email,
  idempotencyKey: randomUUID(),
  turnstileToken: turnstileToken(action),
});
function codeFor(email: string): string {
  const text = [...mail]
    .reverse()
    .find((message) => message.to === email)?.text;
  const code = text?.match(/\b\d{6}\b/)?.[0];
  if (!code) throw new Error('No synthetic OTP was sent');
  return code;
}
const verify = (code: string) => ({ code, idempotencyKey: randomUUID() });
const password = 'synthetic-password';

async function launchIdentityApp(env: ServerEnv) {
  class IdentityHarness {}
  Module({
    imports: [
      ServerEnvModule.forRoot(env),
      AuthModule,
      SocialAuthModule,
      OtpModule,
      PasswordResetModule,
    ],
  })(IdentityHarness);
  const instance = await NestFactory.create(IdentityHarness, {
    logger: false,
    abortOnError: false,
  });
  instance.useGlobalFilters(new ApiExceptionFilter());
  configureHttpApp(instance, env);
  await instance.listen(0, '127.0.0.1');
  return instance;
}

beforeAll(async () => {
  // Never use the helper's default DB; caller must select a disposable explicit test database.
  if (!process.env.INTEGRATION_DATABASE_URL)
    throw new Error('Explicit isolated test database URL required');
  database = await createIntegrationDatabaseContext();
  priorDatabaseUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = database.databaseUrl;
  identityProvider = await createTestIdentityProvider();
  env = syntheticServerEnv({
    DATABASE_URL: database.databaseUrl,
    CORS_ORIGIN: 'http://localhost:8081',
    TRUST_PROXY: 'true',
    TURNSTILE_VERIFIER: 'test',
    TURNSTILE_HOSTNAME: 'localhost',
    AUTH_MAIL_RESEND_DELAYS_SECONDS: '1,1,1',
    GOOGLE_CLIENT_ID: 'google-synthetic',
    GOOGLE_CLIENT_SECRET: 'synthetic-provider-secret',
    OIDC_TEST_ISSUER: identityProvider.issuer,
    GOOGLE_REDIRECT_URI:
      'http://localhost:8081/api/auth/providers/google/callback',
    TELEGRAM_CLIENT_ID: 'telegram-synthetic',
    TELEGRAM_CLIENT_SECRET: 'synthetic-provider-secret',
    TELEGRAM_REDIRECT_URI:
      'http://localhost:8081/api/auth/providers/telegram/callback',
  });
  app = await launchIdentityApp(env);
  vi.spyOn(app.get(MailTransport), 'send').mockImplementation(
    async (message) => {
      mail.push({ to: message.to, text: message.text });
      const holding = holdMail;
      if (holding && message.to === holding.email) {
        holding.received();
        await holding.wait;
      }
    },
  );
  base = await app.getUrl();
}, 60_000);
afterAll(async () => {
  if (app) await app.close();
  if (identityProvider) await identityProvider.close();
  if (priorDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = priorDatabaseUrl;
  if (database) await database.cleanup();
});

async function providerStart(
  client: Client,
  provider: 'google' | 'telegram',
  intent: 'login' | 'link',
) {
  const started = await client.post(`/auth/providers/${provider}/start`, {
    intent,
    returnPath: '/account',
  });
  expect(started.status).toBe(201);
  return providerStartResponseSchema.parse(await started.json()).url;
}

async function callback(client: Client, url: URL) {
  return client.get(`${url.pathname.replace(/^\/api/, '')}${url.search}`);
}

describe('wave 1 isolated identity HTTP', () => {
  const email = 'alice@example.test';
  let userId: string;
  const client = new Client();
  it('requires bound verified proof and actual legal version; creates one account and four immutable evidence rows', async () => {
    expect(
      (
        await client.post('/auth/register', {
          email,
          password,
          slug: 'alice-test',
          legal,
        })
      ).status,
    ).toBe(401);
    const documents = await client.get('/auth/legal');
    expect(documents.status).toBe(200);
    expect(documents.headers.get('cache-control')).toBe('no-store');
    expect(
      (await client.post('/auth/register/email/request', requestEmail(email)))
        .status,
    ).toBe(201);
    const otp = codeFor(email);
    expect(
      (await new Client().post('/auth/register/email/verify', verify(otp)))
        .status,
    ).toBe(401);
    expect(
      (await client.post('/auth/register/email/verify', verify(otp))).status,
    ).toBe(201);
    for (const invalid of [
      { ...legal, agreement: { ...legal.agreement, version: 'stale-version' } },
      { ...legal, agreement: { confirmed: true } },
    ]) {
      expect(
        (
          await client.post('/auth/register', {
            email,
            password,
            slug: 'alice-test',
            legal: invalid,
          })
        ).status,
      ).toBe(409);
      expect(await database.prisma.user.count({ where: { email } })).toBe(0);
      expect(
        await database.prisma.authChallenge.findFirstOrThrow({
          where: { email, purpose: 'REGISTER_EMAIL' },
        }),
      ).toMatchObject({ verifiedAt: expect.any(Date), consumedAt: null });
    }
    const result = await client.post('/auth/register', {
      email,
      password,
      slug: 'alice-test',
      legal,
    });
    expect(result.status).toBe(201);
    const body = authResponseSchema.parse(await result.json());
    userId = body.user.id;
    expect(body.user).toMatchObject({
      email,
      role: 'user',
      status: 'active',
      phone: null,
    });
    const proof = await database.prisma.authChallenge.findFirstOrThrow({
      where: { email, purpose: 'REGISTER_EMAIL' },
    });
    expect(proof.verifiedAt).not.toBeNull();
    expect(proof.consumedAt).not.toBeNull();
    const rows = await database.prisma.legalAcceptance.findMany({
      where: { userId },
    });
    expect(rows.length).toBe(4);
    expect(new Set(rows.map((row) => row.documentKind))).toEqual(
      new Set([
        'AGREEMENT',
        'PRIVACY_NOTICE',
        'DATA_CONSENT',
        'AGE_CONFIRMATION',
      ]),
    );
    expect(new Set(rows.map((row) => row.documentVersion))).toEqual(
      new Set([LEGAL_VERSION]),
    );
    expect(new Set(rows.map((row) => row.operationKey)).size).toBe(1);
    expect((await client.get('/auth/me')).status).toBe(200);
  });
  it('fences private reads, writes and logout to the exact installed browser session', async () => {
    const user = await database.prisma.user.create({ data: {
      email: 'session-fence@example.test', emailVerifiedAt: new Date(),
      passwordHash: await app.get(PasswordHasherService).hash(password),
    } });
    const oldTab = new Client();
    const newTab = new Client();
    const login = async (target: Client) => target.post('/auth/login', { email: user.email, password });
    const a = await login(oldTab);
    expect(a.status).toBe(201);
    const b = await login(newTab);
    expect(b.status).toBe(201);
    const oldBinding = a.headers.get('x-bidplace-session') ?? 'stale-session';
    const newBinding = b.headers.get('x-bidplace-session');
    const headers = {
      origin: 'http://localhost:8081', 'x-bidplace-request': '1',
      'content-type': 'application/json', cookie: newTab.rawCookie,
      'x-bidplace-session': oldBinding,
    };
    // Cookie changed in the shared browser, but the old tab still expects its previous session.
    const wrong = await fetch(new URL('/api/auth/slug', base), {
      method: 'POST', headers, body: JSON.stringify({ slug: 'wrong-session' }),
    });
    expect(wrong.status).toBe(401);
    expect(await wrong.json()).toMatchObject({ code: 'SESSION_CHANGED' });
    expect(await database.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({ slug: null });
    expect((await fetch(new URL('/api/auth/connections', base), { headers })).status).toBe(401);
    expect((await fetch(new URL('/api/auth/logout', base), { method: 'POST', headers })).status).toBe(401);
    expect((await fetch(new URL('/api/auth/connections', base), { headers: { cookie: newTab.rawCookie } })).status).toBe(401);
    expect(newBinding).toBeTruthy();
    expect(oldBinding).not.toBe(newBinding);
    const staleLogin = await fetch(new URL('/api/auth/login', base), {
      method: 'POST', headers, body: JSON.stringify({ email: user.email, password }),
    });
    expect(staleLogin.status).toBe(401);
    expect(staleLogin.headers.getSetCookie()).toHaveLength(0);
    const me = await newTab.get('/auth/me');
    expect(me.status).toBe(200);
    expect(me.headers.get('x-bidplace-session')).toBe(newBinding);
    expect(me.headers.get('access-control-expose-headers')?.toLowerCase()).toContain('x-bidplace-session');
    const allowed = await fetch(new URL('/api/auth/slug', base), {
      method: 'POST', headers: { ...headers, 'x-bidplace-session': newBinding! },
      body: JSON.stringify({ slug: 'correct-session' }),
    });
    expect(allowed.status).toBe(201);
    expect(await database.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({ slug: 'correct-session', sessionVersion: user.sessionVersion });
    const loggedOut = await newTab.post('/auth/logout');
    expect(loggedOut.status).toBe(201);
    // A delayed logout response must not erase a later login cookie in another tab.
    expect(loggedOut.headers.getSetCookie()).toHaveLength(0);
    expect((await newTab.get('/auth/me')).status).toBe(401);
    // A stale authenticated tab must not cancel a newer anonymous continuation either.
    const guest = new Client();
    const freshEmail = 'fresh-session-continuation@example.test';
    expect((await guest.post('/auth/register/email/request', requestEmail(freshEmail))).status).toBe(201);
    const staleCancel = await fetch(new URL('/api/auth/onboarding/cancel', base), {
      method: 'POST', headers: { ...headers, cookie: guest.rawCookie },
    });
    expect(staleCancel.status).toBe(401);
    expect(await staleCancel.json()).toMatchObject({ code: 'SESSION_CHANGED' });
    expect((await guest.post('/auth/register/email/verify', verify(codeFor(freshEmail)))).status).toBe(201);
  });
  it('checks durable login pause and Turnstile admission before password hashing', async () => {
    const email = 'login-admission@example.test';
    const hash = app.get(PasswordHasherService);
    await database.prisma.user.create({ data: {
      email, emailVerifiedAt: new Date(), passwordHash: await hash.hash(password),
    } });
    const verified = vi.spyOn(hash, 'verify');
    try {
      const sameIp = new Client();
      for (let attempt = 0; attempt < 3; attempt++) {
        expect((await sameIp.post('/auth/login', { email, password: 'wrong-password' })).status).toBe(401);
      }
      verified.mockClear();
      expect((await sameIp.post('/auth/login', { email, password })).status).toBe(429);
      expect(verified.mock.calls.length).toBe(0);
      for (let attempt = 0; attempt < 2; attempt++) {
        expect((await new Client().post('/auth/login', { email, password: 'wrong-password' })).status).toBe(401);
      }
      verified.mockClear();
      expect((await new Client().post('/auth/login', { email, password })).status).toBe(403);
      expect(verified.mock.calls.length).toBe(0);
      expect((await new Client().post('/auth/login', { email, password, turnstileToken: turnstileToken('login') })).status).toBe(201);
      expect(verified.mock.calls.length).toBe(1);
    } finally { verified.mockRestore(); }
  });
  it('returns the durable OTP pause when an email login form is reloaded', async () => {
    const target = 'otp-reload@example.test';
    await database.prisma.user.create({ data: { email: target, emailVerifiedAt: new Date() } });
    const guest = new Client();
    expect((await guest.post('/auth/email-login/request', requestEmail(target, 'email_login'))).status).toBe(201);
    const actualCode = codeFor(target);
    const wrongCode = actualCode === '000000' ? '111111' : '000000';
    expect((await guest.post('/auth/email-login/verify', verify(wrongCode))).status).toBe(403);
    expect((await guest.post('/auth/email-login/verify', verify(wrongCode))).status).toBe(403);
    const reload = await guest.get('/auth/email-login/state');
    expect(reload.status).toBe(200);
    const state = emailLoginStateSchema.parse(await reload.json());
    expect(state.pausedUntil).not.toBeNull();
    expect(Date.parse(state.pausedUntil!)).toBeGreaterThan(Date.parse(state.serverNow));
  });
  it('rejects malformed, cross-origin and unmarked HTTP credentials; permits only the agreed preflight', async () => {
    const url = new URL('/api/auth/me', base);
    for (const headers of [
      { cookie: 'bidplace_session=%E0%A4%A' },
      { cookie: 'bidplace_session=' },
      { cookie: `${client.rawCookie}.extra` },
      { authorization: 'Bearer invalid extra' },
    ]) {
      const denied = await fetch(url, { headers });
      expect(denied.status).toBe(401);
    }
    expect((await client.get('/auth/me')).status).toBe(200);
    const versionBefore = (
      await database.prisma.user.findUniqueOrThrow({ where: { id: userId } })
    ).sessionVersion;
    for (const headers of [
      {
        origin: 'https://forbidden.example.test',
        'x-bidplace-request': '1',
        cookie: client.rawCookie,
      },
      { origin: 'http://localhost:8081', cookie: client.rawCookie },
    ]) {
      const denied = await fetch(new URL('/api/auth/logout', base), {
        method: 'POST',
        headers,
      });
      expect(denied.status).toBe(403);
    }
    const cleared = await fetch(new URL('/api/auth/logout', base), {
      method: 'POST',
      headers: {
        origin: 'http://localhost:8081',
        'x-bidplace-request': '1',
        cookie: 'bidplace_session=%E0%A4%A',
      },
    });
    expect(cleared.status).toBe(201);
    expect(
      cleared.headers
        .getSetCookie()
        .some((c) => c.startsWith('bidplace_session=;')),
    ).toBe(true);
    expect(
      (await database.prisma.user.findUniqueOrThrow({ where: { id: userId } }))
        .sessionVersion,
    ).toBe(versionBefore);
    const allowed = await fetch(url, {
      method: 'OPTIONS',
      headers: {
        origin: 'http://localhost:8081',
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'cookie',
      },
    });
    expect(allowed.status).toBe(204);
    expect(allowed.headers.get('access-control-allow-origin')).toBe(
      'http://localhost:8081',
    );
    expect(allowed.headers.get('access-control-allow-credentials')).toBe(
      'true',
    );
    const forbidden = await fetch(url, {
      method: 'OPTIONS',
      headers: {
        origin: 'https://forbidden.example.test',
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'cookie',
      },
    });
    expect(forbidden.headers.get('access-control-allow-origin')).not.toBe(
      'https://forbidden.example.test',
    );
  });
  it('requires proof/key and accepted legal flags without creating unverified users or sending on malformed requests', async () => {
    const guest = new Client();
    const candidate = 'negative-registration@example.test';
    const before = mail.length;
    const evidenceBefore = await database.prisma.legalAcceptance.count();
    for (const input of [
      { email: candidate, idempotencyKey: randomUUID() },
      { email: candidate, turnstileToken: turnstileToken('register') },
    ]) {
      expect(
        (await guest.post('/auth/register/email/request', input)).status,
      ).toBe(400);
    }
    expect(mail).toHaveLength(before);
    expect(
      (
        await guest.post(
          '/auth/register/email/request',
          requestEmail(candidate),
        )
      ).status,
    ).toBe(201);
    const code = codeFor(candidate);
    expect(
      (await guest.post('/auth/register/email/verify', { code })).status,
    ).toBe(400);
    expect(
      (
        await guest.post(
          '/auth/register/email/verify',
          verify(code === '111111' ? '222222' : '111111'),
        )
      ).status,
    ).toBeGreaterThanOrEqual(400);
    expect(
      (await guest.post('/auth/register/email/verify', verify(code))).status,
    ).toBe(201);
    for (const invalid of [
      { ...legal, age18Confirmed: false },
      { ...legal, dataConsent: { version: LEGAL_VERSION, confirmed: false } },
    ]) {
      expect(
        (
          await guest.post('/auth/register', {
            email: candidate,
            slug: 'negative-register',
            password,
            legal: invalid,
          })
        ).status,
      ).toBe(400);
    }
    expect(
      await database.prisma.user.count({ where: { email: candidate } }),
    ).toBe(0);
    const proof = await database.prisma.authChallenge.findFirstOrThrow({
      where: { email: candidate, purpose: 'REGISTER_EMAIL' },
    });
    expect(proof.verifiedAt).toBeInstanceOf(Date);
    expect(proof.consumedAt).toBeNull();
    // Retire the valid proof before finalization; a stale continuation must not create an account or legal evidence.
    await database.prisma.authChallenge.update({
      where: { id: proof.id },
      data: { consumedAt: new Date() },
    });
    expect(
      (
        await guest.post('/auth/register', {
          email: candidate,
          slug: 'negative-register',
          password,
          legal,
        })
      ).status,
    ).toBe(401);
    expect(
      await database.prisma.user.count({ where: { email: candidate } }),
    ).toBe(0);
    expect(await database.prisma.legalAcceptance.count()).toBe(evidenceBefore);
  });
  it('fails trade rules closed for portfolio docs; accepts only a published synthetic version and does not overwrite evidence', async () => {
    expect((await client.get('/auth/rules')).status).toBe(503);
    expect(() => readPublishedTradeRules()).toThrow(ServiceUnavailableException);
    publication.commerce = true;
    try {
      const { version } = readPublishedTradeRules();
      await expect(
        database.prisma.$transaction((tx) =>
          assertCurrentTradeRules(tx, userId, version),
        ),
      ).rejects.toMatchObject({ status: 403 });
      expect(
        (await client.post('/auth/rules/accept', { rulesVersion: 'stale' }))
          .status,
      ).toBe(409);
      expect(
        (
          await client.post('/auth/rules/accept', {
            rulesVersion: TRADE_VERSION,
          })
        ).status,
      ).toBe(201);
      const first = await database.prisma.legalAcceptance.findFirstOrThrow({
        where: { userId, documentKind: 'COMMERCE_RULES' },
      });
      expect(
        (
          await client.post('/auth/rules/accept', {
            rulesVersion: TRADE_VERSION,
          })
        ).status,
      ).toBe(201);
      const again = await database.prisma.legalAcceptance.findMany({
        where: { userId, documentKind: 'COMMERCE_RULES' },
      });
      expect(again).toHaveLength(1);
      expect(again[0]?.occurredAt).toEqual(first.occurredAt);
      await expect(
        database.prisma.$transaction((tx) =>
          assertCurrentTradeRules(tx, userId, version),
        ),
      ).resolves.toBeUndefined();
      const other = await database.prisma.user.create({
        data: { email: 'unaccepted-trade@example.test' },
      });
      await expect(
        database.prisma.$transaction((tx) =>
          assertCurrentTradeRules(tx, userId, version, other.id),
        ),
      ).rejects.toMatchObject({ status: 409, apiCode: 'LISTING_NOT_OPEN' });
      await expect(
        database.prisma.$transaction((tx) =>
          assertCurrentTradeRules(tx, other.id, version, userId),
        ),
      ).rejects.toMatchObject({ status: 403, apiCode: 'DEAL_RULES_NOT_ACCEPTED' });
      await database.prisma.legalAcceptance.create({
        data: {
          userId: other.id,
          documentKind: 'COMMERCE_RULES',
          action: 'ACCEPTED',
          documentVersion: version,
          operationKey: `commerce:${version}`,
        },
      });
      await expect(
        database.prisma.$transaction((tx) =>
          assertCurrentTradeRules(tx, userId, version, other.id),
        ),
      ).resolves.toBeUndefined();
    } finally {
      publication.commerce = false;
    }
  });
  it('changes own contacts after freshness/current-version checks, records audit without outbox event', async () => {
    await database.prisma.author.create({ data: { userId } });
    const result = await client.put('/me/contacts', {
      phone: '+12025550123',
      showToBuyer: false,
    });
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({
      phone: '+12025550123',
      showToBuyer: false,
    });
    expect(
      await database.prisma.auditEvent.count({
        where: { actorUserId: userId, action: 'CONTACTS_CHANGED' },
      }),
    ).toBe(1);
    expect(await database.prisma.notificationOutbox.count()).toBe(0);
    await database.prisma.user.update({
      where: { id: userId },
      data: { sessionVersion: { increment: 1 } },
    });
    expect(
      (await client.put('/me/contacts', { showToBuyer: true })).status,
    ).toBe(401);
    expect((await client.post('/auth/login', { email, password })).status).toBe(
      201,
    );
    expect((await client.get('/me/contacts')).status).toBe(200);
  });
  it('retains a reachable buyer contact until all standing bids and active orders are resolved', async () => {
    const buyer = await database.prisma.user.create({
      data: {
        email: 'committed-buyer@example.test',
        slug: 'committed-buyer',
        emailVerifiedAt: new Date(),
        passwordHash: await app.get(PasswordHasherService).hash(password),
        contactPhone: '+12025550129',
      },
    });
    const seller = await database.prisma.user.create({
      data: { email: 'contact-seller@example.test' },
    });
    const otherBuyer = await database.prisma.user.create({
      data: { email: 'contact-other-buyer@example.test' },
    });
    const author = await database.prisma.author.create({
      data: { userId: seller.id },
    });
    const work = await database.prisma.work.create({
      data: {
        authorId: author.id,
        publicId: 'contactWork',
        title: 'Synthetic work',
      },
    });
    const endsAt = new Date(Date.now() - 1000);
    const listing = await database.prisma.listing.create({
      data: {
        workId: work.id,
        type: 'AUCTION',
        status: 'LIVE',
        currency: 'BYN',
        priceMinor: 1000,
        startsAt: new Date(Date.now() - 86400_000),
        originalEndsAt: endsAt,
        endsAt,
        stepRuleVersion: 'BYN_V1',
        currentPriceMinor: 1100,
        bidCount: 2,
      },
    });
    const buyerBid = await database.prisma.bid.create({
      data: {
        listingId: listing.id,
        bidderUserId: buyer.id,
        amountMinor: 1000,
        idempotencyKey: randomUUID(),
      },
    });
    const leadingBid = await database.prisma.bid.create({
      data: {
        listingId: listing.id,
        bidderUserId: otherBuyer.id,
        amountMinor: 1100,
        idempotencyKey: randomUUID(),
      },
    });
    const c = new Client();
    expect(
      (await c.post('/auth/login', { email: buyer.email, password })).status,
    ).toBe(201);
    const blocked = await c.put('/me/contacts', { phone: null });
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toMatchObject({
      code: 'BUYER_CONTACTS_REQUIRED',
    });
    expect(
      userContactsResponseSchema.parse(
        await (await c.get('/me/contacts')).json(),
      ).phone,
    ).toBe('+12025550129');
    expect(
      (await c.put('/me/contacts', { phone: null, telegram: '@replacement' }))
        .status,
    ).toBe(200);
    await database.prisma.bid.update({
      where: { id: leadingBid.id },
      data: { voidedAt: new Date(), voidReason: 'ACCOUNT_BANNED' },
    });
    await database.prisma.listing.update({
      where: { id: listing.id },
      data: {
        status: 'ENDED',
        endedAt: new Date(),
        bidCount: 1,
        currentPriceMinor: 1000,
      },
    });
    const order = await database.prisma.order.create({
      data: {
        publicId: 'contactOrd1',
        dealCode: '123456',
        listingId: listing.id,
        workId: work.id,
        sellerUserId: seller.id,
        buyerUserId: buyer.id,
        source: 'AUCTION_WIN',
        sourceBidId: buyerBid.id,
        currency: 'BYN',
        amountMinor: 1000,
        contactDeadlineAt: new Date(Date.now() + 86400_000),
        workTitleSnapshot: 'Synthetic work',
        workPublicIdSnapshot: work.publicId,
        sellerNameSnapshot: 'Synthetic seller',
      },
    });
    expect((await c.put('/me/contacts', { telegram: null })).status).toBe(409);
    await database.prisma.order.update({
      where: { id: order.id },
      data: {
        status: 'FAILED',
        failedAt: new Date(),
        failReason: 'BUYER_REFUSED',
      },
    });
    expect((await c.put('/me/contacts', { telegram: null })).status).toBe(200);
    expect(
      userContactsResponseSchema.parse(
        await (await c.get('/me/contacts')).json(),
      ).telegram,
    ).toBeNull();
  });
  it('revokes an already-issued email-login code on logout and allows a newly issued code', async () => {
    const pending = new Client();
    expect(
      (
        await pending.post(
          '/auth/email-login/request',
          requestEmail(email, 'email_login'),
        )
      ).status,
    ).toBe(201);
    const old = codeFor(email);
    expect((await client.post('/auth/logout')).status).toBe(201);
    const oldResult = await pending.post(
      '/auth/email-login/verify',
      verify(old),
    );
    expect(oldResult.status).toBeGreaterThanOrEqual(400);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    expect(
      (
        await pending.post(
          '/auth/email-login/request',
          requestEmail(email, 'email_login'),
        )
      ).status,
    ).toBe(201);
    expect(mail.filter((message) => message.to === email).length).toBe(3);
    expect(
      (await pending.post('/auth/email-login/verify', verify(codeFor(email))))
        .status,
    ).toBe(201);
    expect(
      meResponseSchema.parse(await (await pending.get('/auth/me')).json()).user
        .id,
    ).toBe(userId);
    expect((await client.post('/auth/login', { email, password })).status).toBe(
      201,
    );
  });
  it('fails safely on first ready-save outage, and resumes only a durably saved ready continuation if final rotation save fails', async () => {
    const user = await database.prisma.user.create({
      data: {
        email: 'recovery-store-outage@example.test',
        slug: 'recovery-store-outage',
        emailVerifiedAt: new Date(),
        passwordHash: await app.get(PasswordHasherService).hash(password),
      },
    });
    const guest = new Client();
    const sessionService = app.get(SessionService);
    const originalSave = sessionService.save.bind(sessionService);
    let failOn: 'ready' | 'principal' | null = 'ready';
    const spy = vi
      .spyOn(sessionService, 'save')
      .mockImplementation(async (request) => {
        if (
          (failOn === 'ready' &&
            request.session.authFlow?.kind === 'ready' &&
            !request.session.principal) ||
          (failOn === 'principal' && request.session.principal)
        ) {
          failOn = null;
          throw new ServiceUnavailableException(
            'Synthetic session store outage',
          );
        }
        return originalSave(request);
      });
    try {
      expect(
        (
          await guest.post(
            '/auth/email-login/request',
            requestEmail(user.email, 'email_login'),
          )
        ).status,
      ).toBe(201);
      const first = verify(codeFor(user.email));
      expect((await guest.post('/auth/email-login/verify', first)).status).toBe(
        503,
      );
      expect((await guest.get('/auth/me')).status).toBe(401);
      // The proof transaction committed but first ready session save failed. No verify replay ledger:
      // the only safe recovery is a fresh challenge, enforcing the normal resend cooldown.
      expect(
        (await guest.post('/auth/email-login/verify', first)).status,
      ).toBeGreaterThanOrEqual(400);
      await new Promise((resolve) => setTimeout(resolve, 1100));
      expect(
        (
          await guest.post(
            '/auth/email-login/request',
            requestEmail(user.email, 'email_login'),
          )
        ).status,
      ).toBe(201);
      const next = verify(codeFor(user.email));
      failOn = 'principal';
      expect((await guest.post('/auth/email-login/verify', next)).status).toBe(
        503,
      );
      expect((await guest.get('/auth/me')).status).toBe(401);
      expect(
        (await new Client().post('/auth/email-login/verify', next)).status,
      ).toBe(401);
      // Same browser's durable ready continuation is the sole authority, not the consumed raw OTP.
      expect((await guest.post('/auth/email-login/verify', next)).status).toBe(
        201,
      );
      expect(
        meResponseSchema.parse(await (await guest.get('/auth/me')).json()).user
          .id,
      ).toBe(user.id);
      expect(
        await database.prisma.user.count({ where: { email: user.email } }),
      ).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });
  it('links only an explicitly authenticated provider; signs in the same account, rejects unlinked email auto-link', async () => {
    const claims = {
      sub: 'alice-linked',
      email,
      email_verified: true,
      hd: 'example.test',
    };
    const authorization = await providerStart(client, 'google', 'link');
    expect(
      (
        await callback(
          client,
          identityProvider.authorize(authorization, claims),
        )
      ).headers.get('location'),
    ).toBe('/account');
    expect(
      await database.prisma.externalIdentity.count({ where: { userId } }),
    ).toBe(1);
    expect((await client.post('/auth/logout')).status).toBe(201);
    const login = new Client();
    const loginUrl = await providerStart(login, 'google', 'login');
    expect(
      (
        await callback(login, identityProvider.authorize(loginUrl, claims))
      ).headers.get('location'),
    ).toBe('/account');
    expect(
      meResponseSchema.parse(await (await login.get('/auth/me')).json()).user
        .id,
    ).toBe(userId);
    const stranger = new Client();
    const unlinked = await providerStart(stranger, 'google', 'login');
    expect(
      (
        await callback(
          stranger,
          identityProvider.authorize(unlinked, {
            ...claims,
            sub: 'unlinked-subject',
          }),
        )
      ).headers.get('location'),
    ).toContain('authError=link_required');
    expect(
      await database.prisma.externalIdentity.count({ where: { userId } }),
    ).toBe(1);
  });
  it('does not create an unverified social user or pending persistent identity; creates both only after OTP and consent', async () => {
    const other = 'telegram@example.test';
    const guest = new Client();
    const telegramUrl = await providerStart(guest, 'telegram', 'login');
    expect(
      (
        await callback(
          guest,
          identityProvider.authorize(telegramUrl, { sub: 'telegram-new' }),
        )
      ).headers.get('location'),
    ).toBe('/auth/complete');
    expect(
      (
        await guest.post('/auth/onboarding', {
          email: other,
          slug: 'telegram-new',
          legal,
        })
      ).status,
    ).toBe(201);
    expect(await database.prisma.user.count({ where: { email: other } })).toBe(
      0,
    );
    expect(
      await database.prisma.externalIdentity.count({
        where: { subject: 'telegram-new' },
      }),
    ).toBe(0);
    expect(
      (
        await guest.post('/auth/onboarding/email/request', {
          idempotencyKey: randomUUID(),
          turnstileToken: turnstileToken('email_verification'),
        })
      ).status,
    ).toBe(201);
    const finish = await guest.post(
      '/auth/onboarding/email/verify',
      verify(codeFor(other)),
    );
    expect(finish.status).toBe(201);
    const data = onboardingResultSchema.parse(await finish.json());
    expect(data.next).toBe('authenticated');
    if (data.next !== 'authenticated')
      throw new Error('Onboarding did not authenticate');
    expect(
      await database.prisma.externalIdentity.count({
        where: { userId: data.user.id, subject: 'telegram-new' },
      }),
    ).toBe(1);
    expect(
      await database.prisma.legalAcceptance.count({
        where: { userId: data.user.id },
      }),
    ).toBe(4);
  });
  it('rejects invalid real OIDC signature, audience, issuer, nonce, expiry and PKCE without creating accounts', async () => {
    const before = await database.prisma.externalIdentity.count();
    const badClaims = [
      { iss: 'https://wrong.example.test' },
      { aud: 'wrong-client' },
      { nonce: 'wrong-nonce' },
      { exp: 1 },
    ];
    for (const overrides of badClaims) {
      const guest = new Client();
      const url = identityProvider.authorize(
        await providerStart(guest, 'google', 'login'),
        overrides,
      );
      expect((await callback(guest, url)).headers.get('location')).toContain(
        'authError=failed',
      );
      expect((await guest.get('/auth/me')).status).toBe(401);
    }
    for (const invalid of ['signature', 'pkce'] as const) {
      const guest = new Client();
      const start = new URL(await providerStart(guest, 'google', 'login'));
      if (invalid === 'pkce')
        start.searchParams.set('code_challenge', 'another-challenge');
      const url = identityProvider.authorize(
        start.href,
        {},
        invalid === 'signature',
      );
      expect((await callback(guest, url)).headers.get('location')).toContain(
        'authError=failed',
      );
      expect((await guest.get('/auth/me')).status).toBe(401);
    }
    expect(await database.prisma.externalIdentity.count()).toBe(before);
  });
  it('rejects wrong state, cancelled or superseded attempts and replay; accepts only one concurrent callback', async () => {
    const guest = new Client();
    const initial = identityProvider.authorize(
      await providerStart(guest, 'google', 'login'),
    );
    const wrong = new URL(initial);
    wrong.searchParams.set('state', 'wrong');
    expect((await callback(guest, wrong)).headers.get('location')).toContain(
      'authError=failed',
    );
    expect((await guest.post('/auth/onboarding/cancel')).status).toBe(201);
    expect((await callback(guest, initial)).headers.get('location')).toContain(
      'authError=failed',
    );
    const earlier = identityProvider.authorize(
      await providerStart(guest, 'google', 'login'),
    );
    const newest = identityProvider.authorize(
      await providerStart(guest, 'google', 'login'),
    );
    expect((await callback(guest, earlier)).headers.get('location')).toContain(
      'authError=failed',
    );
    const copy = new Client();
    copy.cloneSession(guest);
    const responses = await Promise.all([
      callback(guest, newest),
      callback(copy, newest),
    ]);
    expect(
      responses.filter((r) => r.headers.get('location') === '/auth/complete'),
    ).toHaveLength(1);
    expect(
      responses.filter((r) =>
        r.headers.get('location')?.includes('authError=failed'),
      ),
    ).toHaveLength(1);
    expect((await callback(guest, newest)).headers.get('location')).toContain(
      'authError=failed',
    );
    expect((await guest.get('/auth/me')).status).toBe(401);
  });
  it('requires explicit linking, prevents reuse by another owner, and does not trust an edited or non-authoritative Google email', async () => {
    const other = await database.prisma.user.create({
      data: {
        email: 'other-link-owner@example.test',
        slug: 'other-link-owner',
        emailVerifiedAt: new Date(),
        passwordHash: await app.get(PasswordHasherService).hash(password),
      },
    });
    const account = new Client();
    expect(
      (await account.post('/auth/login', { email: other.email, password }))
        .status,
    ).toBe(201);
    const collision = identityProvider.authorize(
      await providerStart(account, 'google', 'link'),
      { sub: 'alice-linked' },
    );
    expect(
      (await callback(account, collision)).headers.get('location'),
    ).toContain('authError=failed');
    expect(
      await database.prisma.externalIdentity.count({
        where: { userId: other.id },
      }),
    ).toBe(0);
    const link = identityProvider.authorize(
      await providerStart(account, 'telegram', 'link'),
      { sub: 'late-link-new' },
    );
    expect((await account.post('/auth/logout')).status).toBe(201);
    expect(
      (await account.post('/auth/login', { email, password })).status,
    ).toBe(201);
    expect((await callback(account, link)).headers.get('location')).toContain(
      'authError=failed',
    );
    expect(
      await database.prisma.externalIdentity.count({
        where: { subject: 'late-link-new' },
      }),
    ).toBe(0);
    for (const [providerEmail, requestedEmail] of [
      ['outside@example.test', 'outside@example.test'],
      ['authoritative@gmail.com', 'edited@example.test'],
    ] as const) {
      const g = new Client();
      const callbackUrl = identityProvider.authorize(
        await providerStart(g, 'google', 'login'),
        { email: providerEmail, email_verified: true },
      );
      expect((await callback(g, callbackUrl)).headers.get('location')).toBe(
        '/auth/complete',
      );
      const result = await g.post('/auth/onboarding', {
        email: requestedEmail,
        slug: `draft-${requestedEmail.split('@')[0]}`,
        legal,
      });
      expect(onboardingResultSchema.parse(await result.json())).toEqual({
        next: 'email',
      });
      expect(
        await database.prisma.user.count({ where: { email: requestedEmail } }),
      ).toBe(0);
      expect((await g.get('/auth/me')).status).toBe(401);
    }
    const google = new Client();
    const gmail = 'trusted-google@gmail.com';
    const url = identityProvider.authorize(
      await providerStart(google, 'google', 'login'),
      { email: gmail, email_verified: true, sub: 'trusted-google' },
    );
    expect((await callback(google, url)).headers.get('location')).toBe(
      '/auth/complete',
    );
    expect(await database.prisma.user.count({ where: { email: gmail } })).toBe(
      0,
    );
    const complete = onboardingResultSchema.parse(
      await (
        await google.post('/auth/onboarding', {
          email: gmail,
          slug: 'trusted-google',
          legal,
        })
      ).json(),
    );
    expect(complete.next).toBe('authenticated');
    expect(await database.prisma.user.count({ where: { email: gmail } })).toBe(
      1,
    );
    expect(
      await database.prisma.externalIdentity.count({
        where: { subject: 'trusted-google' },
      }),
    ).toBe(1);
  });
  it('does not restore an old signed session when an external provider start returns after password login', async () => {
    const guest = new Client();
    expect(
      (
        await guest.post(
          '/auth/register/email/request',
          requestEmail('delayed-provider@example.test'),
        )
      ).status,
    ).toBe(201);
    const other = new Client();
    other.cloneSession(guest);
    const service = app.get(OidcProvidersService);
    const authorize = service.authorization.bind(service);
    let received!: () => void;
    let release!: () => void;
    const arrived = new Promise<void>((resolve) => {
      received = resolve;
    });
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    const spy = vi
      .spyOn(service, 'authorization')
      .mockImplementationOnce(async (...args) => {
        received();
        await wait;
        return authorize(...args);
      });
    const late = guest.post('/auth/providers/google/start', {
      intent: 'login',
      returnPath: '/account',
    });
    try {
      await Promise.race([
        arrived,
        late.then((r) => {
          throw new Error(`Provider start did not pause: ${r.status}`);
        }),
      ]);
      expect(
        (await other.post('/auth/login', { email, password })).status,
      ).toBe(201);
    } finally {
      release();
      spy.mockRestore();
    }
    expect((await late).status).toBe(401);
    expect((await guest.get('/auth/me')).status).toBe(401);
    expect(
      meResponseSchema.parse(await (await other.get('/auth/me')).json()).user
        .id,
    ).toBe(userId);
  });
  it('repairs unverified account email through actual protected routes and retains proof/key validation', async () => {
    const oldEmail = 'http-unverified@example.test';
    const updatedEmail = 'http-corrected@example.test';
    const user = await database.prisma.user.create({
      data: {
        email: oldEmail,
        slug: 'http-unverified',
        passwordHash: await app.get(PasswordHasherService).hash(password),
      },
    });
    const browser = new Client();
    expect(
      (await browser.post('/auth/login', { email: oldEmail, password })).status,
    ).toBe(201);
    for (const input of [
      { idempotencyKey: randomUUID() },
      { turnstileToken: turnstileToken('email_verification') },
    ])
      expect((await browser.post('/auth/email/request', input)).status).toBe(
        400,
      );
    expect(
      (
        await browser.post('/auth/email/request', {
          idempotencyKey: randomUUID(),
          turnstileToken: turnstileToken('email_verification'),
        })
      ).status,
    ).toBe(201);
    const old = codeFor(oldEmail);
    expect(
      (await browser.post('/auth/email/verify', { code: old })).status,
    ).toBe(400);
    expect(
      (await browser.post('/auth/email/address', { email: updatedEmail }))
        .status,
    ).toBe(201);
    expect(
      (await browser.post('/auth/email/verify', verify(old))).status,
    ).toBeGreaterThanOrEqual(400);
    // Same user cooldown survives address correction; wait in test profile only.
    await new Promise((resolve) => setTimeout(resolve, 1100));
    expect(
      (
        await browser.post('/auth/email/request', {
          idempotencyKey: randomUUID(),
          turnstileToken: turnstileToken('email_verification'),
        })
      ).status,
    ).toBe(201);
    expect(
      (await browser.post('/auth/email/verify', verify(codeFor(updatedEmail))))
        .status,
    ).toBe(201);
    expect(
      (await database.prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
        .emailVerifiedAt,
    ).toBeInstanceOf(Date);
    expect(
      (
        await browser.post('/auth/email/address', {
          email: 'again@example.test',
        })
      ).status,
    ).toBe(409);
  });
  it('does not deadlock three concurrent distinct sessions, or resurrect an older flow after deferred mail completes', async () => {
    const clients = [new Client(), new Client(), new Client()];
    const starts = await Promise.all(
      clients.map((c, i) =>
        c.post(
          '/auth/register/email/request',
          requestEmail(`parallel${i}@example.test`),
        ),
      ),
    );
    expect(starts.map((response) => response.status)).toEqual([201, 201, 201]);
    const guest = new Client();
    expect(
      (
        await guest.post(
          '/auth/register/email/request',
          requestEmail('begin@example.test'),
        )
      ).status,
    ).toBe(201);
    const copy = new Client();
    copy.cloneSession(guest);
    let release!: () => void;
    let received!: () => void;
    const arrived = new Promise<void>((resolve) => {
      received = resolve;
    });
    holdMail = {
      email: 'slow@example.test',
      received,
      wait: new Promise<void>((resolve) => {
        release = resolve;
      }),
    };
    const slow = guest.post(
      '/auth/register/email/request',
      requestEmail('slow@example.test'),
    );
    try {
      await Promise.race([
        arrived,
        slow.then((response) => {
          throw new Error(`Mail did not pause: ${response.status}`);
        }),
      ]);
      expect(
        (
          await copy.post(
            '/auth/register/email/request',
            requestEmail('latest@example.test'),
          )
        ).status,
      ).toBe(201);
      // Same SID contenders must use a separate lease pool from the store pool.
      const clones = [new Client(), new Client(), new Client()];
      clones.forEach((c) => c.cloneSession(copy));
      const concurrent = await Promise.all(
        clones.map((c) =>
          c.post(
            '/auth/register/email/verify',
            verify(codeFor('latest@example.test')),
          ),
        ),
      );
      expect(concurrent.every((response) => response.status === 201)).toBe(
        true,
      );
    } finally {
      release();
      holdMail = undefined;
    }
    expect((await slow).status).toBe(201);
    // A slow response must not re-save its older session over the latest proof.
    expect(
      (
        await copy.post('/auth/register', {
          email: 'latest@example.test',
          slug: 'latest-proof',
          password,
          legal,
        })
      ).status,
    ).toBe(201);
    expect(
      await database.prisma.user.count({
        where: { email: 'slow@example.test' },
      }),
    ).toBe(0);
  });
  it('does not send an older session cookie after deferred mail and concurrent login rotation or cancel', async () => {
    for (const action of ['rotate', 'cancel'] as const) {
      const guest = new Client();
      const initialEmail = `cookie-before-${action}@example.test`;
      expect(
        (
          await guest.post(
            '/auth/register/email/request',
            requestEmail(initialEmail),
          )
        ).status,
      ).toBe(201);
      const concurrent = new Client();
      concurrent.cloneSession(guest);
      let release!: () => void;
      let received!: () => void;
      const arrived = new Promise<void>((resolve) => {
        received = resolve;
      });
      const delayedEmail = `cookie-slow-${action}@example.test`;
      holdMail = {
        email: delayedEmail,
        received,
        wait: new Promise<void>((resolve) => {
          release = resolve;
        }),
      };
      const slow = guest.post(
        '/auth/register/email/request',
        requestEmail(delayedEmail),
      );
      let outcome: Response | undefined;
      try {
        await Promise.race([
          arrived,
          slow.then((response) => {
            throw new Error(`Mail did not pause: ${response.status}`);
          }),
        ]);
        outcome =
          action === 'rotate'
            ? await concurrent.post('/auth/login', { email, password })
            : await concurrent.post('/auth/onboarding/cancel');
        expect(outcome.status).toBe(201);
        if (action === 'rotate')
          expect(
            outcome.headers
              .getSetCookie()
              .some((c) => c.startsWith('bidplace_session=')),
          ).toBe(true);
      } finally {
        release();
        holdMail = undefined;
      }
      const late = await slow;
      expect(late.status).toBe(201);
      expect(
        late.headers
          .getSetCookie()
          .some((c) => c.startsWith('bidplace_session=')),
      ).toBe(false);
      if (action === 'rotate')
        expect((await concurrent.get('/auth/me')).status).toBe(200);
      else
        expect(
          (
            await concurrent.post(
              '/auth/register/email/verify',
              verify(codeFor(delayedEmail)),
            )
          ).status,
        ).toBe(401);
    }
  });
  it('rejects malformed recovery requests at the HTTP validation boundary', async () => {
    const guest = new Client();
    const before = mail.length;
    expect(
      (
        await guest.post('/auth/password/forgot', {
          email,
          idempotencyKey: randomUUID(),
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await guest.post('/auth/password/forgot', {
          email,
          turnstileToken: turnstileToken('password_reset'),
        })
      ).status,
    ).toBe(400);
    expect(mail).toHaveLength(before);
  });
  it('preserves a stored login over an actual NestJS restart, rejects a simulated late save after revocation', async () => {
    const session = new Client();
    expect(
      (await session.post('/auth/login', { email, password })).status,
    ).toBe(201);
    const cookie = session.rawCookie;
    const stored = await database.prisma.authSession.findFirstOrThrow({
      where: { sess: { path: ['principal', 'userId'], equals: userId } },
    });
    await app.close();
    app = await launchIdentityApp(env);
    base = await app.getUrl();
    expect(
      meResponseSchema.parse(await (await session.get('/auth/me')).json()).user
        .id,
    ).toBe(userId);
    expect((await session.post('/auth/logout')).status).toBe(201);
    await database.prisma.authSession.upsert({
      where: { sid: stored.sid },
      create: { ...stored, sess: stored.sess as Prisma.InputJsonValue },
      update: { sess: stored.sess as Prisma.InputJsonValue },
    });
    expect(
      (await fetch(new URL('/api/auth/me', base), { headers: { cookie } }))
        .status,
    ).toBe(401);
  });
  it('returns a bounded 409 when another transaction holds the shared trade gate', async () => {
    let release!: () => void;
    let locked!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const acquired = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const blocking = database.prisma.$transaction(
      async (tx) => {
        await lockTradeMutationGate(tx);
        locked();
        await hold;
      },
      { timeout: 15_000 },
    );
    await acquired;
    const start = Date.now();
    let entered = false;
    try {
      await expect(
        runTradeMutation(database.prisma, async () => {
          entered = true;
        }),
      ).rejects.toMatchObject({ status: 409 });
      expect(entered).toBe(false);
      expect(Date.now() - start).toBeLessThan(8000);
    } finally {
      release();
      await blocking;
    }
  }, 15_000);
});
