// Manual locally isolated browser test server. Not included in automatic test suites.
import { access, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Module, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { legalDocumentsResponseSchema } from '@bidplace/contracts';
import { AuthModule } from '../../src/auth/auth.module';
import { SocialAuthModule } from '../../src/auth/social-auth.module';
import { OtpModule } from '../../src/otp/otp.module';
import { PasswordResetModule } from '../../src/password-reset/password-reset.module';
import { configureHttpApp } from '../../src/bootstrap';
import { PasswordHasherService } from '../../src/auth/password-hasher.service';
import { ServerEnvModule } from '../../src/core/config';
import { syntheticServerEnv } from '../../src/core/config/synthetic-server-env';
import { ApiExceptionFilter } from '../../src/core/errors';
import { TickService } from '../../src/core/tick/tick.service';
import { createIntegrationDatabaseContext } from '../integration/test-database';
import {
  createHttpTestApp,
  type HttpTestApp,
} from '../integration/http-test-app';

// Redirect ONLY the legal loader's packaged directory to scratch files. The real loader
// still checks complete editions, unresolved placeholders and content digest; no public
// legal file is edited and no service/business logic is mocked.
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  const path = await import('node:path');
  const redirect = (filename: unknown) => {
    if (
      typeof filename === 'string' &&
      filename.includes('/apps/api/src/auth/legal/')
    ) {
      return path.join(
        process.env.BIDPLACE_BROWSER_HARNESS_DIR!,
        'legal',
        path.basename(filename),
      );
    }
    return filename;
  };
  return {
    ...actual,
    existsSync: (filename: Parameters<typeof actual.existsSync>[0]) =>
      actual.existsSync(redirect(filename) as typeof filename),
    readFileSync: ((
      filename: Parameters<typeof actual.readFileSync>[0],
      options?: Parameters<typeof actual.readFileSync>[1],
    ) =>
      actual.readFileSync(
        redirect(filename) as typeof filename,
        options,
      )) as typeof actual.readFileSync,
  };
});

describe('manual isolated browser harness', () => {
  it(
    'serves identity or portfolio routes against a disposable PostgreSQL schema until a stop file arrives',
    async () => {
      const directory = process.env.BIDPLACE_BROWSER_HARNESS_DIR;
      const scope = process.env.BIDPLACE_BROWSER_HARNESS_SCOPE ?? 'identity';
      if (scope !== 'identity' && scope !== 'portfolio')
        throw new Error('Choose identity or portfolio browser harness');
      if (
        !directory ||
        !process.env.INTEGRATION_DATABASE_URL ||
        process.env.NODE_ENV !== 'test'
      ) {
        throw new Error(
          'Explicit local test harness directory and isolated test database required',
        );
      }
      const url = new URL(process.env.INTEGRATION_DATABASE_URL);
      if (
        !['localhost', '127.0.0.1'].includes(url.hostname) ||
        !url.port ||
        url.port === '5432'
      )
        throw new Error(
          'Explicit loopback task DB on a non-default port required',
        );
      const mailbox = resolve(directory, 'mail.jsonl');
      const ready = resolve(directory, 'ready.json');
      const stop = resolve(directory, 'stop');
      await writeFile(mailbox, '', { flag: 'wx', mode: 0o600 });
      const legalDirectory = resolve(directory, 'legal');
      await mkdir(legalDirectory);
      for (const filename of [
        '01-user-agreement.md',
        '02-privacy-policy.md',
        '03-pd-consent.md',
        '04-author-rules.md',
        '06-prohibited.md',
      ]) {
        await writeFile(
          resolve(legalDirectory, filename),
          'Редакция: `portfolio-legal-2030-01-01`\n\n# Тестовый документ\n\nТолько для изолированного тестирования.\n',
          { flag: 'wx', mode: 0o600 },
        );
      }
      const database = await createIntegrationDatabaseContext('auth_browser_');
      const previous = process.env.DATABASE_URL;
      process.env.DATABASE_URL = database.databaseUrl;
      let app: INestApplication | undefined;
      let http: HttpTestApp | undefined;
      try {
        const envOverrides = {
          DATABASE_URL: database.databaseUrl,
          CORS_ORIGIN: 'http://127.0.0.1:48181',
          TRUST_PROXY: 'true',
          INTERNAL_TICK_SECRET: 'synthetic-internal-tick-test-key-32',
          TURNSTILE_VERIFIER: 'test',
          TURNSTILE_HOSTNAME: 'localhost',
          AUTH_MAIL_RESEND_DELAYS_SECONDS: '2,4,6',
          PASSWORD_RESET_URL_BASE: 'http://127.0.0.1:48181',
          TEST_EMAIL_FILE: mailbox,
        };
        if (scope === 'portfolio') {
          // A test actor in this random schema only; the browser still authenticates through HTTP.
          await database.prisma.user.create({
            data: {
              role: 'ADMIN',
              email: 'moderator@bidplace.test',
              displayName: 'Synthetic moderator',
              slug: 'portfolio-moderator',
              emailVerifiedAt: new Date(),
              passwordHash: await new PasswordHasherService().hash(
                'synthetic-portfolio-moderator-2030',
              ),
            },
          });
          http = await createHttpTestApp(
            database.databaseUrl,
            envOverrides.CORS_ORIGIN,
            {
              env: envOverrides,
              port: 48184,
              logErrors: true,
            },
          );
          // Keep this manual test independent of the production 30-second timer.
          // Browser scenarios explicitly invoke the real, authenticated tick route.
          http.app.get(TickService).onModuleDestroy();
          expect((await fetch(`${http.baseUrl}/api/health/ready`)).status).toBe(
            200,
          );
          expect((await fetch(`${http.baseUrl}/api/categories`)).status).toBe(
            200,
          );
        } else {
          const env = syntheticServerEnv(envOverrides);
          class IdentityBrowserHarness {}
          Module({
            imports: [
              ServerEnvModule.forRoot(env),
              AuthModule,
              SocialAuthModule,
              OtpModule,
              PasswordResetModule,
            ],
          })(IdentityBrowserHarness);
          app = await NestFactory.create(IdentityBrowserHarness, {
            logger: ['error'],
            abortOnError: false,
          });
          app.useGlobalFilters(new ApiExceptionFilter());
          configureHttpApp(app, env);
          await app.listen(48184, '127.0.0.1');
        }
        const source = legalDocumentsResponseSchema.parse(
          await (await fetch('http://127.0.0.1:48184/api/auth/legal')).json(),
        );
        expect(source.version).toMatch(
          /^portfolio-legal-2030-01-01\+[a-f0-9]{32}$/,
        );
        await writeFile(
          ready,
          JSON.stringify({
            apiUrl: 'http://127.0.0.1:48184',
            databaseUrl: database.databaseUrl,
            mailbox,
            scope,
          }),
          { flag: 'wx', mode: 0o600 },
        );
        const deadline = Date.now() + 25 * 60_000;
        while (Date.now() < deadline) {
          try {
            await access(stop);
            return;
          } catch {
            await new Promise((resolve) => setTimeout(resolve, 300));
          }
        }
        throw new Error('Browser harness reached time limit; cleanup follows');
      } finally {
        try {
          if (http) await http.close();
          else await app?.close();
        } finally {
          if (previous === undefined) delete process.env.DATABASE_URL;
          else process.env.DATABASE_URL = previous;
          await database.cleanup();
        }
      }
    },
    26 * 60_000,
  );
});
