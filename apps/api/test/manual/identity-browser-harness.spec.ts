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
import { ServerEnvModule } from '../../src/core/config';
import { syntheticServerEnv } from '../../src/core/config/synthetic-server-env';
import { ApiExceptionFilter } from '../../src/core/errors';
import { createIntegrationDatabaseContext } from '../integration/test-database';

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

describe('manual wave 1 browser harness', () => {
  it(
    'serves real NestJS identity HTTP routes against disposable PostgreSQL schema until a stop file arrives',
    async () => {
      const directory = process.env.BIDPLACE_BROWSER_HARNESS_DIR;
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
      if (!['localhost', '127.0.0.1'].includes(url.hostname))
        throw new Error('Loopback test DB only');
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
      try {
        const env = syntheticServerEnv({
          DATABASE_URL: database.databaseUrl,
          CORS_ORIGIN: 'http://127.0.0.1:48181',
          TRUST_PROXY: 'true',
          TURNSTILE_VERIFIER: 'test',
          TURNSTILE_HOSTNAME: 'localhost',
          AUTH_MAIL_RESEND_DELAYS_SECONDS: '2,4,6',
          PASSWORD_RESET_URL_BASE: 'http://127.0.0.1:48181',
          TEST_EMAIL_FILE: mailbox,
        });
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
          await app?.close();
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
