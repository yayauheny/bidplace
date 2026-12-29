import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  loadServerEnv,
  resolveCorsOrigin,
  resolveServerEnvFilePath,
} from '../../../../src/core/config/env';
import { ENV_PROFILE_ERROR, requiresProductionSecurity } from '../../../../src/core/config/env-profile';

afterEach(() => {
  vi.unstubAllEnvs();
});

const DATABASE_URL = 'postgres://user:pass@localhost:5432/bidplace';
const LOCAL_SESSION_SECRET = 'secret';
const PRODUCTION_SESSION_SECRET = 'test-only-production-jwt-secret-32';

const localEnv = {
  DATABASE_URL,
  SESSION_SECRET: LOCAL_SESSION_SECRET,
  OTP_HASH_SECRET: 'synthetic-otp-hash-key-for-tests-only',
} as const;

const productionSecurityEnv = {
  DATABASE_URL,
  SESSION_SECRET: PRODUCTION_SESSION_SECRET,
  INTERNAL_TICK_SECRET: 'synthetic-internal-tick-test-key-32',
  OTP_HASH_SECRET: 'synthetic-otp-hash-key-for-tests-only',
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: '465',
  SMTP_SECURE: 'true',
  SMTP_AUTH_MODE: 'none',
  SMTP_FROM: 'no-reply@example.com',
  PASSWORD_RESET_URL_BASE: 'http://localhost:8081',
  TURNSTILE_SECRET_KEY: 'synthetic-turnstile-secret',
  TURNSTILE_HOSTNAME: 'localhost',
  SERVICE_RULES_OWNER: 'Bidplace',
  SERVICE_RULES_CONTACT: 'support@example.com',
  SERVICE_RULES_TEXT: 'Rules text',
  TEST_EMAIL_BYPASS: 'false',
  MEDIA_STORAGE_PROVIDER: 's3',
  S3_ENDPOINT: 'http://minio.local',
  S3_REGION: 'us-east-1',
  S3_BUCKET: 'bidplace-media',
  S3_PUBLIC_BUCKET: 'bidplace-public',
  MEDIA_PUBLIC_BASE_URL: 'https://media.example.com',
  CLOUDFLARE_ZONE_ID: 'a'.repeat(32),
  CLOUDFLARE_CACHE_TOKEN: 'test',
  S3_ACCESS_KEY_ID: 'test-access-key',
  S3_SECRET_ACCESS_KEY: 'test-secret-key',
} as const;

function stubMissingEnvFile(): void {
  vi.stubEnv('BIDPLACE_ENV_FILE', '/repo/missing.env');
}

describe('resolveServerEnvFilePath', () => {
  it('prefers BIDPLACE_ENV_FILE override', () => {
    expect(
      resolveServerEnvFilePath({
        envOverride: '/tmp/bidplace.env',
      }),
    ).toBe('/tmp/bidplace.env');
  });

  it('finds the repository env file from a src directory', () => {
    vi.stubEnv('BIDPLACE_ENV_FILE', undefined);
    const envPath = '/repo/.env';

    expect(
      resolveServerEnvFilePath({
        moduleDir: '/repo/apps/api/src/core/config',
        fileExists: (filePath) => filePath === envPath,
      }),
    ).toBe(envPath);
  });

  it('finds the repository env file from a dist directory', () => {
    vi.stubEnv('BIDPLACE_ENV_FILE', undefined);
    const envPath = '/repo/.env';

    expect(
      resolveServerEnvFilePath({
        moduleDir: '/repo/apps/api/dist/core/config',
        fileExists: (filePath) => filePath === envPath,
      }),
    ).toBe(envPath);
  });
});

describe('NODE_ENV × APP_ENV matrix', () => {
  it('defaults to isolated local media storage in local development', () => {
    stubMissingEnvFile();

    expect(loadServerEnv(localEnv).MEDIA_STORAGE_PROVIDER).toBe('local');
  });

  it('keeps new commerce modes off unless enabled independently', () => {
    stubMissingEnvFile();
    const defaults = loadServerEnv(localEnv);
    expect(defaults.COMMERCE_AUCTIONS_ENABLED).toBe(false);
    expect(defaults.COMMERCE_FIXED_ENABLED).toBe(false);
    const pilot = loadServerEnv({
      ...localEnv,
      COMMERCE_AUCTIONS_ENABLED: 'true',
      COMMERCE_FIXED_ENABLED: 'false',
    });
    expect(pilot.COMMERCE_AUCTIONS_ENABLED).toBe(true);
    expect(pilot.COMMERCE_FIXED_ENABLED).toBe(false);
    expect(() =>
      loadServerEnv({ ...localEnv, COMMERCE_FIXED_ENABLED: 'yes' }),
    ).toThrow(/COMMERCE_FIXED_ENABLED/);
  });

  it('requires complete S3 configuration when the S3 provider is selected', () => {
    stubMissingEnvFile();

    expect(() =>
      loadServerEnv({ ...localEnv, MEDIA_STORAGE_PROVIDER: 's3' }),
    ).toThrow('S3_ENDPOINT is required when MEDIA_STORAGE_PROVIDER=s3');
  });

  it.each([
    { NODE_ENV: 'development', APP_ENV: 'local' },
    { NODE_ENV: 'test', APP_ENV: 'local' },
  ] as const)(
    'accepts $NODE_ENV/$APP_ENV without production SMTP or rules',
    ({ NODE_ENV, APP_ENV }) => {
      stubMissingEnvFile();

      expect(() =>
        loadServerEnv({
          ...localEnv,
          NODE_ENV,
          APP_ENV,
        }),
      ).not.toThrow();
    },
  );

  it.each(['development', 'test'] as const)(
    'requires S3 for staging (%s)',
    (NODE_ENV) => {
      stubMissingEnvFile();
      expect(() => loadServerEnv({
        ...localEnv, NODE_ENV, APP_ENV: 'staging', MEDIA_STORAGE_PROVIDER: 'local',
      })).toThrow(/MEDIA_STORAGE_PROVIDER.*s3|s3.*required/);
      expect(() => loadServerEnv({
        ...productionSecurityEnv, NODE_ENV, APP_ENV: 'staging',
      })).not.toThrow();
    },
  );

  it.each([
    { NODE_ENV: 'production', APP_ENV: 'production' },
    { NODE_ENV: 'production', APP_ENV: 'staging' },
  ] as const)(
    'accepts $NODE_ENV/$APP_ENV when production security config is present',
    ({ NODE_ENV, APP_ENV }) => {
      stubMissingEnvFile();

      expect(() =>
        loadServerEnv({
          ...productionSecurityEnv,
          NODE_ENV,
          APP_ENV,
        }),
      ).not.toThrow();
    },
  );

  it.each([
    {
      NODE_ENV: 'development',
      APP_ENV: 'production',
      message: ENV_PROFILE_ERROR.productionAppRequiresProductionNode,
    },
    {
      NODE_ENV: 'test',
      APP_ENV: 'production',
      message: ENV_PROFILE_ERROR.productionAppRequiresProductionNode,
    },
    {
      NODE_ENV: 'production',
      APP_ENV: 'local',
      message: ENV_PROFILE_ERROR.productionNodeForbidsLocalApp,
    },
  ] as const)(
    'rejects $NODE_ENV/$APP_ENV with a field-specific combination error',
    ({ NODE_ENV, APP_ENV, message }) => {
      stubMissingEnvFile();

      expect(() =>
        loadServerEnv({
          ...productionSecurityEnv,
          NODE_ENV,
          APP_ENV,
        }),
      ).toThrow(message);
    },
  );

  it('rejects NODE_ENV=production when APP_ENV defaults to local', () => {
    stubMissingEnvFile();

    expect(() =>
      loadServerEnv({
        ...productionSecurityEnv,
        NODE_ENV: 'production',
      }),
    ).toThrow(ENV_PROFILE_ERROR.productionNodeForbidsLocalApp);
  });

  it('requires production SMTP and rules configuration', () => {
    stubMissingEnvFile();

    expect(() =>
      loadServerEnv({
        ...productionSecurityEnv,
        NODE_ENV: 'production',
        APP_ENV: 'production',
      }),
    ).not.toThrow();
  });

  it('rejects local media storage in production', () => {
    stubMissingEnvFile();

    expect(() =>
      loadServerEnv({
        ...productionSecurityEnv,
        NODE_ENV: 'production',
        APP_ENV: 'production',
        MEDIA_STORAGE_PROVIDER: 'local',
      }),
    ).toThrow('MEDIA_STORAGE_PROVIDER=s3 is required in production');
  });

  it('fails closed when production S3 configuration is incomplete', () => {
    stubMissingEnvFile();

    expect(() =>
      loadServerEnv({
        ...productionSecurityEnv,
        NODE_ENV: 'production',
        APP_ENV: 'production',
        S3_SECRET_ACCESS_KEY: '',
      }),
    ).toThrow(
      'S3_SECRET_ACCESS_KEY is required when MEDIA_STORAGE_PROVIDER=s3',
    );
  });

  it('rejects production builds without required SMTP config', () => {
    stubMissingEnvFile();

    expect(() =>
      loadServerEnv({
        NODE_ENV: 'production',
        APP_ENV: 'production',
        DATABASE_URL,
        SESSION_SECRET: PRODUCTION_SESSION_SECRET,
        OTP_HASH_SECRET: 'synthetic-otp-hash-key-for-tests-only',
        SMTP_PORT: '465',
        SMTP_SECURE: 'true',
        SMTP_FROM: 'no-reply@example.com',
        PASSWORD_RESET_URL_BASE: 'http://localhost:8081',
        SERVICE_RULES_OWNER: 'Bidplace',
        SERVICE_RULES_CONTACT: 'support@example.com',
        SERVICE_RULES_TEXT: 'Rules text',
        TEST_EMAIL_BYPASS: 'false',
      }),
    ).toThrow(/SMTP_HOST/);
  });

  it('requires an explicit SMTP auth mode in production', () => {
    stubMissingEnvFile();

    expect(() =>
      loadServerEnv({
        NODE_ENV: 'production',
        APP_ENV: 'production',
        DATABASE_URL,
        SESSION_SECRET: PRODUCTION_SESSION_SECRET,
        OTP_HASH_SECRET: 'synthetic-otp-hash-key-for-tests-only',
        SMTP_HOST: 'smtp.example.com',
        SMTP_PORT: '587',
        SMTP_SECURE: 'false',
        SMTP_FROM: 'no-reply@example.com',
        PASSWORD_RESET_URL_BASE: 'http://localhost:8081',
        SERVICE_RULES_OWNER: 'Bidplace',
        SERVICE_RULES_CONTACT: 'support@example.com',
        SERVICE_RULES_TEXT: 'Rules text',
        TEST_EMAIL_BYPASS: 'false',
      }),
    ).toThrow(/SMTP_AUTH_MODE/);
  });

  it('rejects a short production JWT secret without printing it', () => {
    stubMissingEnvFile();

    const shortSecret = 'short-secret';

    expect(() =>
      loadServerEnv({
        ...productionSecurityEnv,
        NODE_ENV: 'production',
        APP_ENV: 'production',
        SESSION_SECRET: shortSecret,
      }),
    ).toThrow(ENV_PROFILE_ERROR.sessionSecretTooShortInProduction);

    try {
      loadServerEnv({
        ...productionSecurityEnv,
        NODE_ENV: 'production',
        APP_ENV: 'production',
        SESSION_SECRET: shortSecret,
      });
    } catch (error) {
      expect(String(error)).not.toContain(shortSecret);
    }
  });

  it('rejects TEST_EMAIL_BYPASS on the production profile', () => {
    stubMissingEnvFile();

    expect(() =>
      loadServerEnv({
        ...productionSecurityEnv,
        NODE_ENV: 'production',
        APP_ENV: 'production',
        TEST_EMAIL_BYPASS: 'true',
      }),
    ).toThrow(ENV_PROFILE_ERROR.testEmailBypassForbiddenInProduction);
  });

  it.each([
    { NODE_ENV: 'development', APP_ENV: 'local' },
    { NODE_ENV: 'test', APP_ENV: 'staging' },
    { NODE_ENV: 'development', APP_ENV: 'staging' },
  ] as const)(
    'rejects TEST_EMAIL_BYPASS for $NODE_ENV/$APP_ENV',
    ({ NODE_ENV, APP_ENV }) => {
      stubMissingEnvFile();

      expect(() =>
        loadServerEnv({
          ...localEnv,
          NODE_ENV,
          APP_ENV,
          TEST_EMAIL_BYPASS: 'true',
        }),
      ).toThrow(ENV_PROFILE_ERROR.testEmailBypassRequiresLocalTest);
    },
  );

  it('allows TEST_EMAIL_BYPASS only for NODE_ENV=test and APP_ENV=local', () => {
    stubMissingEnvFile();

    expect(
      loadServerEnv({
        ...localEnv,
        NODE_ENV: 'test',
        APP_ENV: 'local',
        TEST_EMAIL_BYPASS: 'true',
      }).TEST_EMAIL_BYPASS,
    ).toBe(true);
  });

  it('rejects partially configured SMTP credentials', () => {
    stubMissingEnvFile();

    expect(() =>
      loadServerEnv({
        ...productionSecurityEnv,
        NODE_ENV: 'production',
        APP_ENV: 'production',
        SMTP_PORT: '587',
        SMTP_SECURE: 'false',
        SMTP_AUTH_MODE: 'login',
        SMTP_USERNAME: 'user',
      }),
    ).toThrow(/SMTP_USERNAME and SMTP_PASSWORD/);
  });

  it('accepts empty local relay credentials as unauthenticated SMTP config', () => {
    stubMissingEnvFile();

    expect(() =>
      loadServerEnv({
        NODE_ENV: 'development',
        APP_ENV: 'local',
        DATABASE_URL,
        SESSION_SECRET: LOCAL_SESSION_SECRET,
        OTP_HASH_SECRET: 'synthetic-otp-hash-key-for-tests-only',
        SMTP_HOST: 'mailpit',
        SMTP_PORT: '1025',
        SMTP_SECURE: 'false',
        SMTP_USERNAME: '',
        SMTP_PASSWORD: '',
      }),
    ).not.toThrow();
  });
});

describe('resolveCorsOrigin', () => {
  it('uses localhost only for local development without explicit CORS', () => {
    expect(
      resolveCorsOrigin({
        NODE_ENV: 'development',
        APP_ENV: 'local',
        CORS_ORIGIN: undefined,
      }),
    ).toBe('http://localhost:8081');
  });

  it('does not enable the localhost fallback in production', () => {
    expect(
      resolveCorsOrigin({
        NODE_ENV: 'production',
        APP_ENV: 'production',
        CORS_ORIGIN: undefined,
      }),
    ).toBeUndefined();
  });

  it('does not enable the localhost fallback for staging', () => {
    expect(
      resolveCorsOrigin({
        NODE_ENV: 'development',
        APP_ENV: 'staging',
        CORS_ORIGIN: undefined,
      }),
    ).toBeUndefined();
  });
});

describe('ANALYTICS_INGEST_ENABLED', () => {
  it('defaults to false in test and true otherwise', () => {
    stubMissingEnvFile();

    expect(
      loadServerEnv({
        ...localEnv,
        NODE_ENV: 'test',
        APP_ENV: 'local',
      }).ANALYTICS_INGEST_ENABLED,
    ).toBe(false);

    expect(
      loadServerEnv({
        ...localEnv,
        NODE_ENV: 'development',
        APP_ENV: 'local',
      }).ANALYTICS_INGEST_ENABLED,
    ).toBe(true);
  });

  it('honors an explicit false outside test', () => {
    stubMissingEnvFile();

    expect(
      loadServerEnv({
        ...localEnv,
        NODE_ENV: 'development',
        APP_ENV: 'local',
        ANALYTICS_INGEST_ENABLED: 'false',
      }).ANALYTICS_INGEST_ENABLED,
    ).toBe(false);
  });
});

const syntheticDirectories: string[] = [];

afterEach(() => {
  for (const directory of syntheticDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function writeSyntheticServerEnv(contents: string): string {
  const directory = mkdtempSync(join(tmpdir(), 'bidplace-server-env-'));
  syntheticDirectories.push(directory);
  const filePath = join(directory, 'synthetic.env');
  writeFileSync(filePath, contents);
  return filePath;
}

function loadSyntheticServerEnv(
  contents: string,
  env: NodeJS.ProcessEnv = {},
): ReturnType<typeof loadServerEnv> {
  const before = new Set(Object.keys(process.env));
  vi.stubEnv('BIDPLACE_ENV_FILE', writeSyntheticServerEnv(contents));

  try {
    return loadServerEnv({
      OTP_HASH_SECRET: 'synthetic-otp-hash-key-for-tests-only',
      ...env,
    });
  } finally {
    for (const key of Object.keys(process.env)) {
      if (!before.has(key)) {
        delete process.env[key];
      }
    }
  }
}

const syntheticDatabaseUrl =
  'postgresql://synthetic:synthetic@127.0.0.1:5432/synthetic';
const shortJwtSecret = 'synthetic-short-jwt';

const productionProfileLines = [
  'NODE_ENV=production',
  'APP_ENV=production',
  `DATABASE_URL=${syntheticDatabaseUrl}`,
  'SESSION_SECRET=synthetic-production-jwt-secret-32',
  'INTERNAL_TICK_SECRET=synthetic-internal-tick-test-key-32',
  'SMTP_HOST=smtp.example.com',
  'SMTP_PORT=465',
  'SMTP_SECURE=true',
  'SMTP_AUTH_MODE=none',
  'SMTP_FROM=no-reply@example.com',
  'PASSWORD_RESET_URL_BASE=http://localhost:8081',
  'TURNSTILE_SECRET_KEY=synthetic-turnstile-secret',
  'TURNSTILE_HOSTNAME=localhost',
  'SERVICE_RULES_OWNER=Bidplace',
  'SERVICE_RULES_CONTACT=support@example.com',
  'SERVICE_RULES_TEXT=Rules text',
  'TEST_EMAIL_BYPASS=false',
  'MEDIA_STORAGE_PROVIDER=s3',
  'S3_ENDPOINT=http://127.0.0.1:9000',
  'S3_REGION=us-east-1',
  'S3_BUCKET=synthetic-media',
  'S3_PUBLIC_BUCKET=synthetic-public',
  'MEDIA_PUBLIC_BASE_URL=https://media.example.com',
  `CLOUDFLARE_ZONE_ID=${'a'.repeat(32)}`,
  'CLOUDFLARE_CACHE_TOKEN=test',
  'S3_ACCESS_KEY_ID=synthetic-access-key',
  'S3_SECRET_ACCESS_KEY=synthetic-secret-key',
];

describe('leading env-file BOM', () => {
  it('rejects production NODE_ENV when APP_ENV is absent', () => {
    const contents = [
      'NODE_ENV=production',
      `DATABASE_URL=${syntheticDatabaseUrl}`,
      `SESSION_SECRET=${shortJwtSecret}`,
    ].join('\n');

    expect(() => loadSyntheticServerEnv(contents)).toThrow(
      ENV_PROFILE_ERROR.productionNodeForbidsLocalApp,
    );
    expect(() => loadSyntheticServerEnv(`\uFEFF${contents}`)).toThrow(
      ENV_PROFILE_ERROR.productionNodeForbidsLocalApp,
    );
  });

  it('rejects production APP_ENV when NODE_ENV is absent', () => {
    const contents = [
      'APP_ENV=production',
      `DATABASE_URL=${syntheticDatabaseUrl}`,
      `SESSION_SECRET=${shortJwtSecret}`,
    ].join('\n');

    expect(() => loadSyntheticServerEnv(contents)).toThrow(
      ENV_PROFILE_ERROR.productionAppRequiresProductionNode,
    );
    expect(() => loadSyntheticServerEnv(`\uFEFF${contents}`)).toThrow(
      ENV_PROFILE_ERROR.productionAppRequiresProductionNode,
    );
  });

  it('keeps a complete production profile when the file starts with a BOM', () => {
    const env = loadSyntheticServerEnv(
      `\uFEFF${productionProfileLines.join('\n')}`,
    );

    expect(env.NODE_ENV).toBe('production');
    expect(env.APP_ENV).toBe('production');
    expect(requiresProductionSecurity(env)).toBe(true);
    expect(Object.isFrozen(env)).toBe(true);
  });

  it('lets the explicit env override a BOM-prefixed production file', () => {
    const env = loadSyntheticServerEnv(
      [
        '\uFEFFNODE_ENV=production',
        `DATABASE_URL=${syntheticDatabaseUrl}`,
        `SESSION_SECRET=${shortJwtSecret}`,
      ].join('\n'),
      {
        NODE_ENV: 'test',
        APP_ENV: 'local',
        DATABASE_URL: syntheticDatabaseUrl,
        SESSION_SECRET: shortJwtSecret,
      },
    );

    expect(env.NODE_ENV).toBe('test');
    expect(env.APP_ENV).toBe('local');
    expect(requiresProductionSecurity(env)).toBe(false);
  });
});

describe('public media deployment configuration', () => {
  it.each([
    'S3_PUBLIC_BUCKET',
    'MEDIA_PUBLIC_BASE_URL',
    'CLOUDFLARE_ZONE_ID',
    'CLOUDFLARE_CACHE_TOKEN',
  ] as const)('requires %s in production', (key) => {
    stubMissingEnvFile();
    expect(() =>
      loadServerEnv({
        ...productionSecurityEnv,
        NODE_ENV: 'production',
        APP_ENV: 'production',
        [key]: undefined,
      }),
    ).toThrow(key);
  });
  it('rejects shared private/public buckets and development public domains', () => {
    stubMissingEnvFile();
    expect(() =>
      loadServerEnv({
        ...productionSecurityEnv,
        S3_PUBLIC_BUCKET: productionSecurityEnv.S3_BUCKET,
      }),
    ).toThrow('must differ');
    expect(() =>
      loadServerEnv({
        ...productionSecurityEnv,
        MEDIA_PUBLIC_BASE_URL: 'https://example.r2.dev',
      }),
    ).toThrow('custom-domain');
  });
});

describe('ANALYTICS_WEB_ENABLED', () => {
  it.each([undefined, 'false', 'true'])(
    'requires explicit true for the new collection boundary: %s',
    (flag) => {
      stubMissingEnvFile();
      const settings = {
        ...localEnv,
        NODE_ENV: 'test',
        APP_ENV: 'local',
        ...(flag ? { ANALYTICS_WEB_ENABLED: flag } : {}),
      };
      expect(loadServerEnv(settings).ANALYTICS_WEB_ENABLED).toBe(
        flag === 'true',
      );
    },
  );
});

describe('internal tick configuration', () => {
  it.each([undefined, '', 'too-short'])(
    'rejects absent or short production tick secret (%s)',
    (secret) => {
      stubMissingEnvFile();
      expect(() =>
        loadServerEnv({
          ...productionSecurityEnv,
          NODE_ENV: 'production',
          APP_ENV: 'production',
          INTERNAL_TICK_SECRET: secret,
        }),
      ).toThrow('INTERNAL_TICK_SECRET');
    },
  );
  it('allows local operation without a tick secret', () => {
    stubMissingEnvFile();
    expect(
      loadServerEnv({ ...localEnv, INTERNAL_TICK_SECRET: undefined })
        .INTERNAL_TICK_SECRET,
    ).toBeUndefined();
  });
  it('rejects a short tick secret outside production too', () => {
    stubMissingEnvFile();
    expect(() =>
      loadServerEnv({ ...localEnv, INTERNAL_TICK_SECRET: 'short' }),
    ).toThrow('INTERNAL_TICK_SECRET');
  });
});

describe('auth abuse configuration', () => {
  it('parses safe defaults, including the two initial zero login delays', () => {
    stubMissingEnvFile();
    const env = loadServerEnv(localEnv);
    expect(env.AUTH_MAIL_RESEND_DELAYS_SECONDS).toEqual([60, 120, 300]);
    expect(env.AUTH_OTP_TTL_SECONDS).toBe(600);
    expect(env.AUTH_LOGIN_INPUT_DELAYS_SECONDS).toEqual([0, 0, 5, 15, 30]);
  });

  it('parses explicit overrides rather than falling back to defaults', () => {
    stubMissingEnvFile();
    const env = loadServerEnv({ ...localEnv, AUTH_OTP_TTL_SECONDS: '90', AUTH_MAIL_DAILY_BUDGET: '12', AUTH_OTP_INPUT_DELAYS_SECONDS: '0,1,2' });
    expect(env.AUTH_OTP_TTL_SECONDS).toBe(90);
    expect(env.AUTH_MAIL_DAILY_BUDGET).toBe(12);
    expect(env.AUTH_OTP_INPUT_DELAYS_SECONDS).toEqual([0, 1, 2]);
  });

  it.each([
    { AUTH_MAIL_DAILY_BUDGET: '0' },
    { AUTH_MAIL_DAILY_BUDGET: '9999', AUTH_MAIL_MONTHLY_BUDGET: '1' },
    { AUTH_MAIL_IP_HOURLY_LIMIT: '-1' },
    { AUTH_MAIL_RESEND_DELAYS_SECONDS: '3,0' },
    { AUTH_OTP_INPUT_DELAYS_SECONDS: '0,10,5' },
    { AUTH_OTP_TTL_SECONDS: 'Infinity' },
    { AUTH_OTP_TTL_SECONDS: '901' },
    { AUTH_OTP_MAX_ATTEMPTS: '11' },
    { AUTH_LOGIN_PAUSE_AFTER: '31' },
    { AUTH_MAIL_BUDGET_ALERT_PERCENT: '100' },
    { AUTH_LOGIN_TURNSTILE_AFTER: '11', AUTH_LOGIN_PAUSE_AFTER: '10' },
  ])('fails closed on invalid auth settings %j', (overrides) => {
    stubMissingEnvFile();
    expect(() => loadServerEnv({ ...localEnv, ...overrides })).toThrow();
  });
});

it('validates source-byte budgets for both author and entire application', () => {
  stubMissingEnvFile();
  const defaults = loadServerEnv(localEnv);
  expect(defaults.MEDIA_AUTHOR_SOURCE_BYTES_LIMIT).toBe(268435456);
  expect(defaults.MEDIA_TOTAL_SOURCE_BYTES_LIMIT).toBe(2147483648);
  expect(loadServerEnv({
    ...localEnv, MEDIA_AUTHOR_SOURCE_BYTES_LIMIT: '1024', MEDIA_TOTAL_SOURCE_BYTES_LIMIT: '2048',
  }).MEDIA_AUTHOR_SOURCE_BYTES_LIMIT).toBe(1024);
  for (const invalid of [
    { MEDIA_AUTHOR_SOURCE_BYTES_LIMIT: '0' },
    { MEDIA_TOTAL_SOURCE_BYTES_LIMIT: 'Infinity' },
    { MEDIA_TOTAL_SOURCE_BYTES_LIMIT: '9007199254740992' },
    { MEDIA_AUTHOR_SOURCE_BYTES_LIMIT: '2048', MEDIA_TOTAL_SOURCE_BYTES_LIMIT: '1024' },
  ]) expect(() => loadServerEnv({ ...localEnv, ...invalid })).toThrow(/MEDIA_(?:AUTHOR|TOTAL)_SOURCE_BYTES_LIMIT/);
});
