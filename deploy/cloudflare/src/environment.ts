export const requiredSecrets = [
  'DATABASE_URL',
  'SESSION_SECRET',
  'OTP_HASH_SECRET',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
  'SMTP_USERNAME',
  'SMTP_PASSWORD',
  'CLOUDFLARE_CACHE_TOKEN',
  'TURNSTILE_SECRET_KEY',
  'INTERNAL_TICK_SECRET',
] as const;

// Worker-only. Never copied into the API container.
export const workerOnlySecrets = ['RELEASE_CONTROL'] as const;

export const workerSecrets = [
  ...requiredSecrets,
  ...workerOnlySecrets,
] as const;

export const authMailBudgets = [
  'AUTH_MAIL_DAILY_BUDGET',
  'AUTH_MAIL_MONTHLY_BUDGET',
] as const;

// Missing overrides use the API's validated policy defaults.
export const optionalPolicySettings = [
  'COMMERCE_AUCTIONS_ENABLED',
  'COMMERCE_FIXED_ENABLED',
  'AUTH_MAIL_ADDRESS_DAILY_LIMIT',
  'AUTH_MAIL_IP_HOURLY_LIMIT',
  'AUTH_MAIL_RESEND_DELAYS_SECONDS',
  'AUTH_MAIL_BUDGET_ALERT_PERCENT',
  'AUTH_OTP_TTL_SECONDS',
  'AUTH_OTP_MAX_ATTEMPTS',
  'AUTH_OTP_INPUT_DELAYS_SECONDS',
  'AUTH_OTP_PAUSE_SECONDS',
  'AUTH_LOGIN_WINDOW_SECONDS',
  'AUTH_LOGIN_INPUT_DELAYS_SECONDS',
  'AUTH_LOGIN_TURNSTILE_AFTER',
  'AUTH_LOGIN_PAUSE_AFTER',
  'AUTH_LOGIN_PAUSE_SECONDS',
  'MEDIA_AUTHOR_SOURCE_BYTES_LIMIT',
  'MEDIA_TOTAL_SOURCE_BYTES_LIMIT',
] as const;

export const containerVariables = [
  'NODE_ENV',
  'APP_ENV',
  'API_PORT',
  'API_URL',
  'CORS_ORIGIN',
  'TRUST_PROXY',
  'LOT_IMAGE_MAX_FILES',
  'LOT_IMAGE_MAX_FILE_BYTES',
  'LOT_IMAGE_MAX_TOTAL_BYTES',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_SECURE',
  'SMTP_AUTH_MODE',
  'SMTP_FROM',
  'SERVICE_RULES_OWNER',
  'SERVICE_RULES_CONTACT',
  'SERVICE_RULES_TEXT',
  'PASSWORD_RESET_URL_BASE',
  'TURNSTILE_HOSTNAME',
  'TEST_EMAIL_BYPASS',
  ...authMailBudgets,
  'ANALYTICS_INGEST_ENABLED',
  'MEDIA_STORAGE_PROVIDER',
  'S3_ENDPOINT',
  'S3_REGION',
  'S3_BUCKET',
  'S3_PUBLIC_BUCKET',
  'MEDIA_PUBLIC_BASE_URL',
  'CLOUDFLARE_ZONE_ID',
] as const;

export const optionalContainerSettings = [
  'TICK_CRON',
  'ANALYTICS_WEB_ENABLED',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_REDIRECT_URI',
  'TELEGRAM_CLIENT_ID',
  'TELEGRAM_CLIENT_SECRET',
  'TELEGRAM_REDIRECT_URI',
] as const;

const optionalRuntimeSettings = [...optionalContainerSettings, ...optionalPolicySettings] as const;

export type RuntimeEnvironment = Partial<
  Record<(typeof optionalRuntimeSettings)[number], string>
> &
  Record<
    (typeof requiredSecrets)[number] | (typeof containerVariables)[number],
    string
  >;

export function containerEnvironment(
  env: RuntimeEnvironment,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const name of [...requiredSecrets, ...containerVariables]) {
    if (typeof env[name] !== 'string' || !env[name].trim()) {
      throw new Error(`Missing Container setting: ${name}`);
    }
    result[name] = env[name];
  }
  for (const name of optionalRuntimeSettings) {
    if (env[name]) result[name] = env[name];
  }
  return result;
}
