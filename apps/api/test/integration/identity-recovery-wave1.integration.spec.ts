import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AuthAbuseService,
  RateLimitService,
  AuthAbuseStore,
  DisposableEmailList,
  TurnstileVerifier,
} from '../../src/antifraud';
import { PasswordHasherService } from '../../src/auth/password-hasher.service';
import { AuthService } from '../../src/auth/auth.service';
import type { ServerEnv } from '../../src/core/config';
import { syntheticServerEnv } from '../../src/core/config/synthetic-server-env';
import type { PrismaService } from '../../src/core/database';
import { MailTransport, type MailMessage } from '../../src/core/mail';
import { OtpService } from '../../src/otp/otp.service';
import { PasswordResetService } from '../../src/password-reset/password-reset.service';
import {
  createIntegrationDatabaseContext,
  type IntegrationDatabaseContext,
} from './test-database';

class CapturedMail extends MailTransport {
  readonly messages: MailMessage[] = [];
  async send(message: MailMessage) {
    this.messages.push(message);
  }
}
class AcceptedTurnstile extends TurnstileVerifier {
  async verify() {
    return { outcome: 'accepted' as const };
  }
}
let context: IntegrationDatabaseContext;
let otp: OtpService;
let reset: PasswordResetService;
let mail: CapturedMail;
let abuse: AuthAbuseService;
let turnstile: AcceptedTurnstile;
let env: ServerEnv;
const hasher = new PasswordHasherService();
const password = 'synthetic-initial-password';
const baseRequest = { ip: '192.0.2.4', turnstileToken: 'synthetic-turnstile' };

beforeAll(async () => {
  if (!process.env.INTEGRATION_DATABASE_URL)
    throw new Error('Explicit disposable integration database URL required');
  context = await createIntegrationDatabaseContext();
  const prisma = context.prisma as PrismaService;
  env = syntheticServerEnv({ AUTH_MAIL_RESEND_DELAYS_SECONDS: '1,1,1' });
  const rate = new RateLimitService(prisma);
  mail = new CapturedMail();
  // Direct invocation deliberately doesn't start the app's unrelated commerce/portfolio modules or background tick.
  const store = new AuthAbuseStore(prisma, rate, env, {
    register: () => {},
  } as never);
  turnstile = new AcceptedTurnstile();
  abuse = new AuthAbuseService(
    store,
    mail,
    turnstile,
    new DisposableEmailList(),
    env,
  );
  otp = new OtpService(prisma, abuse, rate, env);
  reset = new PasswordResetService(prisma, hasher, env, abuse, rate);
});
afterAll(async () => {
  await context?.cleanup();
});

describe('identity recovery against the Wave 1 baseline', () => {
  it('issues a browser-bound verification and leaves email unverified until the correct proof is consumed', async () => {
    const user = await context.prisma.user.create({
      data: {
        email: 'unverified@example.com',
        status: 'ACTIVE',
        passwordHash: await hasher.hash(password),
      },
    });
    const auth = {
      sub: user.id,
      email: user.email,
      role: 'user' as const,
      sessionVersion: user.sessionVersion,
    };
    const browser = {
      ...baseRequest,
      sessionID: 'first-browser',
      idempotencyKey: 'verify-email-request-unique',
    };
    await otp.request(auth, browser);
    expect(
      (await context.prisma.user.findUniqueOrThrow({ where: { id: user.id } }))
        .emailVerifiedAt,
    ).toBeNull();
    const code = mail.messages.at(-1)?.text.match(/\b\d{6}\b/)?.[0];
    expect(code).toBeTruthy();
    await expect(
      otp.verify(auth, code!, { ...browser, sessionID: 'wrong-browser' }),
    ).rejects.toThrow();
    await otp.verify(auth, code!, browser);
    const current = await context.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(current.emailVerifiedAt).toBeInstanceOf(Date);
    const challenge = await context.prisma.authChallenge.findFirstOrThrow({
      where: { userId: user.id, purpose: 'VERIFY_EMAIL' },
    });
    expect(challenge.verifiedAt).toBeInstanceOf(Date);
    expect(challenge.consumedAt).toBeInstanceOf(Date);
    expect(await otp.state(auth, browser.sessionID)).toMatchObject({
      verified: true,
      email: user.email,
    });
  });
  it('does not reserve or send verification mail if logout commits while Turnstile is pending', async () => {
    const user = await context.prisma.user.create({
      data: { email: 'retired-verification@example.com' },
    });
    const principal = {
      sub: user.id,
      email: user.email,
      role: 'user' as const,
      sessionVersion: user.sessionVersion,
    };
    const browser = {
      ...baseRequest,
      sessionID: 'retired-verification-browser',
      idempotencyKey: 'retired-verification-request',
    };
    let entered!: () => void;
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const proof = vi
      .spyOn(turnstile, 'verify')
      .mockImplementationOnce(async () => {
        entered();
        await held;
        return { outcome: 'accepted' };
      });
    const before = mail.messages.length;
    const mailCounters = () =>
      context.prisma.rateLimitCounter.findMany({
        where: { scope: { startsWith: 'auth-mail-' } },
        orderBy: [{ scope: 'asc' }, { subjectKey: 'asc' }],
      });
    const budgetBefore = await mailCounters();
    const request = otp.request(principal, browser).then(
      () => ({ status: 'accepted' }),
      (error: unknown) => ({ status: 'refused', error }),
    );
    try {
      await Promise.race([
        waiting,
        request.then(() => {
          throw new Error('Verification did not wait for proof');
        }),
      ]);
      await new AuthService(
        context.prisma as PrismaService,
        hasher,
        abuse,
        env,
      ).logout(principal);
    } finally {
      release();
      await request;
      proof.mockRestore();
    }
    expect(mail.messages).toHaveLength(before);
    expect(
      await context.prisma.authChallenge.count({
        where: { userId: user.id, purpose: 'VERIFY_EMAIL' },
      }),
    ).toBe(0);
    expect(await request).toMatchObject({
      status: 'refused',
      error: { status: 403 },
    });
    expect(await mailCounters()).toEqual(budgetBefore);
    await otp.request(
      { ...principal, sessionVersion: user.sessionVersion + 1 },
      {
        ...browser,
        sessionID: 'current-verification-browser',
        idempotencyKey: 'current-verification-request',
      },
    );
    expect(mail.messages).toHaveLength(before + 1);
    expect(
      await context.prisma.authChallenge.count({
        where: { userId: user.id, purpose: 'VERIFY_EMAIL' },
      }),
    ).toBe(1);
  });
  it('sends only to a known account, consumes the reset once and revokes older sessions', async () => {
    const user = await context.prisma.user.create({
      data: {
        email: 'reset@example.com',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordHash: await hasher.hash(password),
      },
    });
    const count = mail.messages.length;
    await reset.requestReset('missing@example.net', {
      ...baseRequest,
      idempotencyKey: 'unknown-reset-request',
    });
    expect(mail.messages).toHaveLength(count);
    await reset.requestReset(user.email, {
      ...baseRequest,
      idempotencyKey: 'known-reset-request',
    });
    const token = mail.messages
      .at(-1)
      ?.text.match(/[?&]token=([a-f0-9]{64})/)?.[1];
    expect(token).toBeTruthy();
    await reset.resetPassword(token!, 'new-synthetic-password', baseRequest);
    await expect(
      reset.resetPassword(token!, 'other-synthetic-password', baseRequest),
    ).rejects.toThrow();
    const current = await context.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(current.sessionVersion).toBe(user.sessionVersion + 1);
    expect(
      await hasher.verify(current.passwordHash!, 'new-synthetic-password'),
    ).toBe(true);
    expect(await hasher.verify(current.passwordHash!, password)).toBe(false);
    const challenge = await context.prisma.authChallenge.findFirstOrThrow({
      where: { purpose: 'RESET_PASSWORD', userId: user.id },
    });
    expect(challenge.consumedAt).toBeInstanceOf(Date);
  });
  it('replaces older recovery tokens and rejects expiry without mutating credentials', async () => {
    const user = await context.prisma.user.create({
      data: {
        email: 'reset-replacement@example.com',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordHash: await hasher.hash(password),
      },
    });
    async function requestToken(key: string) {
      await reset.requestReset(user.email, {
        ...baseRequest,
        idempotencyKey: key,
      });
      const token = mail.messages
        .at(-1)
        ?.text.match(/[?&]token=([a-f0-9]{64})/)?.[1];
      if (!token) throw new Error('No synthetic reset token issued');
      return token;
    }
    const first = await requestToken('first-replacement-key');
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const second = await requestToken('second-replacement-key');
    expect(first).not.toBe(second);
    await expect(
      reset.resetPassword(first, 'new-synthetic-password', baseRequest),
    ).rejects.toMatchObject({ status: 400 });
    const active = await context.prisma.authChallenge.findFirstOrThrow({
      where: { userId: user.id, purpose: 'RESET_PASSWORD', consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    await context.prisma.authChallenge.update({
      where: { id: active.id },
      data: {
        expiresAt: new Date(Date.now() - 10),
      },
    });
    await expect(
      reset.resetPassword(second, 'new-synthetic-password', baseRequest),
    ).rejects.toMatchObject({ status: 400 });
    const unchanged = await context.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(unchanged.sessionVersion).toBe(user.sessionVersion);
    expect(await hasher.verify(unchanged.passwordHash!, password)).toBe(true);
  });
  it('invalidates an outstanding verification when an unverified account corrects its address', async () => {
    const user = await context.prisma.user.create({
      data: {
        email: 'mistyped@example.com',
        status: 'ACTIVE',
        passwordHash: await hasher.hash(password),
      },
    });
    const auth = {
      sub: user.id,
      email: user.email,
      role: 'user' as const,
      sessionVersion: user.sessionVersion,
    };
    const browser = {
      ...baseRequest,
      sessionID: 'correct-address-browser',
      idempotencyKey: 'correct-address-proof',
    };
    await otp.request(auth, browser);
    const code = mail.messages.at(-1)?.text.match(/\b\d{6}\b/)?.[0];
    expect(code).toBeTruthy();
    await otp.changeAddress(auth, 'updated@example.com');
    await expect(otp.verify(auth, code!, browser)).rejects.toThrow();
    const current = await context.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(current.email).toBe('updated@example.com');
    expect(current.emailVerifiedAt).toBeNull();
    expect(
      await context.prisma.authChallenge.findFirstOrThrow({
        where: { userId: user.id, purpose: 'VERIFY_EMAIL' },
      }),
    ).toMatchObject({ consumedAt: expect.any(Date) });
  });
});
