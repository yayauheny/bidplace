import { createEnvInput, parseEnv } from '@bidplace/config';
import { existsSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { z } from 'zod';

import {
  ENV_PROFILE_ERROR,
  PRODUCTION_SESSION_SECRET_MIN_LENGTH,
  isExplicitLocalDevelopmentProfile,
  isExplicitLocalTestProfile,
  requiresProductionSecurity,
} from './env-profile';

const booleanEnvSchema = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => value === 'true');

const optionalNonEmptyStringEnvSchema = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.string().min(1).optional(),
);

// Empty deployment variables retain safe defaults; explicit malformed values fail startup.
const positiveAuthEnv = (fallback: number, max: number) => z.preprocess(
  (value) => value === '' ? undefined : value,
  z.coerce.number().int().positive().max(max).default(fallback),
);

const authDelayEnv = (defaults: number[], allowInitialZero: boolean) => z.preprocess(
  (value) => value === '' || value === undefined
    ? undefined
    : typeof value === 'string' && /^\d+(?:,\d+)*$/.test(value)
      ? value.split(',').map(Number)
      : value,
  z.array(z.number().int().min(allowInitialZero ? 0 : 1).max(3600))
    .min(1).max(12)
    .refine((values) => values.every((value, index) => index === 0 || value >= values[index - 1]!), 'Delay list must be nondecreasing')
    .refine((values) => values.some((value) => value > 0), 'Delay list must include a positive delay')
    .default(defaults),
);

const serverEnvSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    APP_ENV: z.enum(['local', 'staging', 'production']).default('local'),
    DATABASE_URL: z.string().min(1),
    API_PORT: z.coerce.number().int().positive().default(3001),
    API_URL: z.string().url().optional(),
    CORS_ORIGIN: z.string().url().optional(),
    TRUST_PROXY: booleanEnvSchema,
    COMMERCE_AUCTIONS_ENABLED: z.preprocess(
      (value) => (value === '' ? undefined : value),
      booleanEnvSchema,
    ),
    COMMERCE_FIXED_ENABLED: z.preprocess(
      (value) => (value === '' ? undefined : value),
      booleanEnvSchema,
    ),
    LOT_IMAGE_MAX_FILES: z.coerce.number().int().positive().default(8),
    LOT_IMAGE_MAX_FILE_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(5 * 1024 * 1024),
    LOT_IMAGE_MAX_TOTAL_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(40 * 1024 * 1024),
    MEDIA_AUTHOR_SOURCE_BYTES_LIMIT: z.coerce
      .number()
      .int()
      .positive()
      .max(4 * 1024 ** 3)
      .default(256 * 1024 ** 2),
    MEDIA_TOTAL_SOURCE_BYTES_LIMIT: z.coerce
      .number()
      .int()
      .positive()
      .max(64 * 1024 ** 3)
      .default(2 * 1024 ** 3),
    SESSION_SECRET: z.string().min(1),
    OTP_HASH_SECRET: z.string().min(32),
    INTERNAL_TICK_SECRET: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.string().min(32).optional(),
    ),
    TICK_CRON: z.preprocess(
      (value) =>
        typeof value === 'string' && value.trim() === '' ? undefined : value,
      z.string().min(1).optional(),
    ),
    GOOGLE_CLIENT_ID: optionalNonEmptyStringEnvSchema,
    GOOGLE_CLIENT_SECRET: optionalNonEmptyStringEnvSchema,
    GOOGLE_REDIRECT_URI: z.string().url().optional(),
    TELEGRAM_CLIENT_ID: optionalNonEmptyStringEnvSchema,
    TELEGRAM_CLIENT_SECRET: optionalNonEmptyStringEnvSchema,
    TELEGRAM_REDIRECT_URI: z.string().url().optional(),
    OIDC_TEST_ISSUER: z.string().url().optional(),
    SMTP_HOST: optionalNonEmptyStringEnvSchema,
    SMTP_PORT: z.coerce.number().int().positive().optional(),
    SMTP_SECURE: booleanEnvSchema.optional(),
    SMTP_AUTH_MODE: z.enum(['none', 'login']).optional(),
    SMTP_USERNAME: optionalNonEmptyStringEnvSchema,
    SMTP_PASSWORD: optionalNonEmptyStringEnvSchema,
    SMTP_FROM: optionalNonEmptyStringEnvSchema,
    SERVICE_RULES_OWNER: z.string().min(1).optional(),
    SERVICE_RULES_CONTACT: z.string().min(1).optional(),
    SERVICE_RULES_TEXT: z.string().min(1).optional(),
    TEST_EMAIL_FILE: z.string().min(1).optional(),
    TEST_EMAIL_BYPASS: booleanEnvSchema,
    PASSWORD_RESET_URL_BASE: z.string().url().optional(),
    TURNSTILE_SECRET_KEY: optionalNonEmptyStringEnvSchema,
    TURNSTILE_HOSTNAME: optionalNonEmptyStringEnvSchema,
    TURNSTILE_VERIFIER: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.enum(['cloudflare', 'test']).optional(),
    ),
    AUTH_MAIL_DAILY_BUDGET: positiveAuthEnv(200, 1_000_000),
    AUTH_MAIL_MONTHLY_BUDGET: positiveAuthEnv(3000, 10_000_000),
    AUTH_MAIL_ADDRESS_DAILY_LIMIT: positiveAuthEnv(10, 1000),
    AUTH_MAIL_IP_HOURLY_LIMIT: positiveAuthEnv(20, 10_000),
    AUTH_MAIL_RESEND_DELAYS_SECONDS: authDelayEnv([60, 120, 300], false),
    AUTH_MAIL_BUDGET_ALERT_PERCENT: positiveAuthEnv(80, 99),
    AUTH_OTP_TTL_SECONDS: positiveAuthEnv(600, 900),
    AUTH_OTP_MAX_ATTEMPTS: positiveAuthEnv(5, 10),
    AUTH_OTP_INPUT_DELAYS_SECONDS: authDelayEnv([0, 2, 10, 30], true),
    AUTH_OTP_PAUSE_SECONDS: positiveAuthEnv(300, 3600),
    AUTH_LOGIN_WINDOW_SECONDS: positiveAuthEnv(900, 86400),
    AUTH_LOGIN_INPUT_DELAYS_SECONDS: authDelayEnv([0, 0, 5, 15, 30], true),
    AUTH_LOGIN_TURNSTILE_AFTER: positiveAuthEnv(5, 30),
    AUTH_LOGIN_PAUSE_AFTER: positiveAuthEnv(10, 30),
    AUTH_LOGIN_PAUSE_SECONDS: positiveAuthEnv(300, 3600),
    TELEGRAM_BOT_TOKEN: z.string().optional(),
    TELEGRAM_WEBAPP_URL: z.string().url().optional(),
    ANALYTICS_WEB_ENABLED: z.enum(['true', 'false']).optional(),
    ANALYTICS_INGEST_ENABLED: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.enum(['true', 'false']).optional(),
    ),
    MEDIA_STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
    S3_ENDPOINT: z.string().url().optional(),
    S3_REGION: z.string().min(1).optional(),
    S3_BUCKET: z.string().min(1).optional(),
    S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    S3_PUBLIC_BUCKET: z.string().min(1).optional(),
    MEDIA_PUBLIC_BASE_URL: z.string().url().optional(),
    CLOUDFLARE_ZONE_ID: z
      .string()
      .regex(/^[a-f0-9]{32}$/)
      .optional(),
    CLOUDFLARE_CACHE_TOKEN: z.string().min(1).optional(),
  })
  .passthrough()
  .refine(
    (env) => env.LOT_IMAGE_MAX_TOTAL_BYTES >= env.LOT_IMAGE_MAX_FILE_BYTES,
    {
      message:
        'LOT_IMAGE_MAX_TOTAL_BYTES must be at least LOT_IMAGE_MAX_FILE_BYTES',
      path: ['LOT_IMAGE_MAX_TOTAL_BYTES'],
    },
  )
  .superRefine((env, context) => {
    if (
      env.MEDIA_AUTHOR_SOURCE_BYTES_LIMIT > env.MEDIA_TOTAL_SOURCE_BYTES_LIMIT
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['MEDIA_AUTHOR_SOURCE_BYTES_LIMIT'],
        message:
          'Author source byte budget must not exceed the application source byte budget',
      });
    }
    if (env.AUTH_MAIL_DAILY_BUDGET > env.AUTH_MAIL_MONTHLY_BUDGET) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['AUTH_MAIL_DAILY_BUDGET'],
        message: 'Daily mail budget must not exceed monthly budget',
      });
    }
    if (env.AUTH_LOGIN_TURNSTILE_AFTER > env.AUTH_LOGIN_PAUSE_AFTER) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['AUTH_LOGIN_TURNSTILE_AFTER'],
        message: 'Turnstile threshold must not exceed login pause threshold',
      });
    }
    if (
      env.AUTH_OTP_PAUSE_SECONDS <
      Math.max(...env.AUTH_OTP_INPUT_DELAYS_SECONDS)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['AUTH_OTP_PAUSE_SECONDS'],
        message: 'OTP pause must not be shorter than its input delays',
      });
    }
    if (
      env.AUTH_LOGIN_PAUSE_SECONDS <
      Math.max(...env.AUTH_LOGIN_INPUT_DELAYS_SECONDS)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['AUTH_LOGIN_PAUSE_SECONDS'],
        message: 'Login pause must not be shorter than its input delays',
      });
    }
    for (const provider of ['GOOGLE', 'TELEGRAM'] as const) {
      const values = [
        env[`${provider}_CLIENT_ID`],
        env[`${provider}_CLIENT_SECRET`],
        env[`${provider}_REDIRECT_URI`],
      ];
      if (values.some(Boolean) && !values.every(Boolean))
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [`${provider}_CLIENT_ID`],
          message: `${provider} configuration must be complete`,
        });
      const redirect = env[`${provider}_REDIRECT_URI`];
      if (
        redirect &&
        requiresProductionSecurity(env) &&
        new URL(redirect).protocol !== 'https:'
      )
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [`${provider}_REDIRECT_URI`],
          message: 'Provider redirect must use HTTPS',
        });
    }
    if (
      env.OIDC_TEST_ISSUER &&
      (!isExplicitLocalTestProfile(env) ||
        !['127.0.0.1', 'localhost'].includes(
          new URL(env.OIDC_TEST_ISSUER).hostname,
        ))
    )
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['OIDC_TEST_ISSUER'],
        message:
          'Test issuer requires explicit local test profile and loopback',
      });
    const hasUsername = env.SMTP_USERNAME !== undefined;
    const hasPassword = env.SMTP_PASSWORD !== undefined;

    if (env.SMTP_AUTH_MODE === 'login' && (!hasUsername || !hasPassword)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SMTP_AUTH_MODE'],
        message: 'SMTP_USERNAME and SMTP_PASSWORD must be configured together',
      });
    }

    if (env.SMTP_AUTH_MODE === 'none' && (hasUsername || hasPassword)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SMTP_AUTH_MODE'],
        message: 'SMTP_USERNAME and SMTP_PASSWORD require SMTP_AUTH_MODE=login',
      });
    }

    if (env.SMTP_AUTH_MODE === undefined && (hasUsername || hasPassword)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SMTP_AUTH_MODE'],
        message:
          'SMTP_AUTH_MODE must be explicit when SMTP credentials are configured',
      });
    }

    if (env.APP_ENV === 'production' && env.NODE_ENV !== 'production') {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['APP_ENV'],
        message: ENV_PROFILE_ERROR.productionAppRequiresProductionNode,
      });
    }

    if (env.NODE_ENV === 'production' && env.APP_ENV === 'local') {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['APP_ENV'],
        message: ENV_PROFILE_ERROR.productionNodeForbidsLocalApp,
      });
    }

    if (requiresProductionSecurity(env)) {
      const requiredKeys: Array<keyof ServerEnv> = [
        'INTERNAL_TICK_SECRET',
        'SMTP_HOST',
        'SMTP_PORT',
        'SMTP_SECURE',
        'SMTP_AUTH_MODE',
        'SMTP_FROM',
        'PASSWORD_RESET_URL_BASE',
        'TURNSTILE_SECRET_KEY',
        'TURNSTILE_HOSTNAME',
        'SERVICE_RULES_OWNER',
        'SERVICE_RULES_CONTACT',
        'SERVICE_RULES_TEXT',
      ];

      for (const key of requiredKeys) {
        if (env[key] === undefined || env[key] === null) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${key} is required in production`,
          });
        }
      }

      if (env.SESSION_SECRET.length < PRODUCTION_SESSION_SECRET_MIN_LENGTH) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SESSION_SECRET'],
          message: ENV_PROFILE_ERROR.sessionSecretTooShortInProduction,
        });
      }

      if (env.TEST_EMAIL_BYPASS) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['TEST_EMAIL_BYPASS'],
          message: ENV_PROFILE_ERROR.testEmailBypassForbiddenInProduction,
        });
      }

      if (env.TURNSTILE_VERIFIER === 'test') {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['TURNSTILE_VERIFIER'],
          message: ENV_PROFILE_ERROR.turnstileTestVerifierRequiresLocalTest,
        });
      }

      if (env.MEDIA_STORAGE_PROVIDER !== 's3') {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['MEDIA_STORAGE_PROVIDER'],
          message: 'MEDIA_STORAGE_PROVIDER=s3 is required in production',
        });
      }
    } else {
      if (env.APP_ENV !== 'local' && env.MEDIA_STORAGE_PROVIDER !== 's3') {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['MEDIA_STORAGE_PROVIDER'],
          message:
            'MEDIA_STORAGE_PROVIDER=s3 is required outside local development and tests',
        });
      }
      if (
        env.TURNSTILE_VERIFIER === 'test' &&
        !isExplicitLocalTestProfile(env)
      ) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['TURNSTILE_VERIFIER'],
          message: ENV_PROFILE_ERROR.turnstileTestVerifierRequiresLocalTest,
        });
      }

      if (env.TEST_EMAIL_BYPASS && !isExplicitLocalTestProfile(env)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['TEST_EMAIL_BYPASS'],
          message: ENV_PROFILE_ERROR.testEmailBypassRequiresLocalTest,
        });
      }
    }

    if (
      env.S3_PUBLIC_BUCKET ||
      env.MEDIA_PUBLIC_BASE_URL ||
      requiresProductionSecurity(env) ||
      env.APP_ENV === 'staging'
    ) {
      for (const key of [
        'S3_PUBLIC_BUCKET',
        'MEDIA_PUBLIC_BASE_URL',
        'CLOUDFLARE_ZONE_ID',
        'CLOUDFLARE_CACHE_TOKEN',
      ] as const) {
        if (!env[key])
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${key} is required for public media delivery`,
          });
      }
      if (env.S3_PUBLIC_BUCKET === env.S3_BUCKET)
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['S3_PUBLIC_BUCKET'],
          message: 'Private and public media buckets must differ',
        });
      if (env.MEDIA_STORAGE_PROVIDER !== 's3')
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['MEDIA_STORAGE_PROVIDER'],
          message: 'Public media requires S3 storage',
        });
      if (env.MEDIA_PUBLIC_BASE_URL) {
        const url = new URL(env.MEDIA_PUBLIC_BASE_URL);
        if (
          url.protocol !== 'https:' ||
          url.username ||
          url.password ||
          url.search ||
          url.hash ||
          url.pathname !== '/' ||
          url.hostname.endsWith('.r2.dev')
        ) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['MEDIA_PUBLIC_BASE_URL'],
            message: 'Public media requires an HTTPS custom-domain origin',
          });
        }
      }
    }

    if (env.MEDIA_STORAGE_PROVIDER === 's3') {
      for (const key of [
        'S3_ENDPOINT',
        'S3_REGION',
        'S3_BUCKET',
        'S3_ACCESS_KEY_ID',
        'S3_SECRET_ACCESS_KEY',
      ] as const) {
        if (!env[key]) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${key} is required when MEDIA_STORAGE_PROVIDER=s3`,
          });
        }
      }
    }
  })
  .transform((env) => ({
    ...env,
    ANALYTICS_WEB_ENABLED: env.ANALYTICS_WEB_ENABLED === 'true',
    ANALYTICS_INGEST_ENABLED:
      env.ANALYTICS_INGEST_ENABLED === undefined
        ? env.NODE_ENV !== 'test'
        : env.ANALYTICS_INGEST_ENABLED === 'true',
  }));

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export const SERVER_ENV = Symbol('SERVER_ENV');

export function parseServerEnv(env: NodeJS.ProcessEnv): ServerEnv {
  const parsed: ServerEnv = parseEnv(serverEnvSchema, env);
  Object.freeze(parsed);
  return parsed;
}

export function resolveCorsOrigin(
  env: Pick<ServerEnv, 'NODE_ENV' | 'APP_ENV' | 'CORS_ORIGIN'>,
): string | undefined {
  if (env.CORS_ORIGIN) return env.CORS_ORIGIN;

  return isExplicitLocalDevelopmentProfile(env)
    ? 'http://localhost:8081'
    : undefined;
}

type ResolveServerEnvFilePathOptions = {
  moduleDir?: string;
  envOverride?: string | undefined;
  fileExists?: (filePath: string) => boolean;
};

export function resolveServerEnvFilePath(
  options: ResolveServerEnvFilePathOptions = {},
): string {
  const envOverride = options.envOverride ?? process.env.BIDPLACE_ENV_FILE;

  if (envOverride) {
    return isAbsolute(envOverride) ? envOverride : resolve(envOverride);
  }

  const fileExists = options.fileExists ?? existsSync;
  let currentDirectory = options.moduleDir ?? __dirname;
  let candidate = resolve(currentDirectory, '.env');

  while (!fileExists(candidate)) {
    const parentDirectory = dirname(currentDirectory);

    if (parentDirectory === currentDirectory) {
      return candidate;
    }

    currentDirectory = parentDirectory;
    candidate = resolve(currentDirectory, '.env');
  }

  return candidate;
}

export function loadServerEnv(env: NodeJS.ProcessEnv = process.env): ServerEnv {
  const envFilePath = resolveServerEnvFilePath();
  const envInput = createEnvInput(envFilePath, env);

  for (const key of Object.keys(envInput)) {
    if (process.env[key] === undefined) {
      process.env[key] = envInput[key];
    }
  }

  return parseServerEnv(envInput);
}
