import type { ServerEnv } from '../../core/config';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const HOUR_MS = 60 * 60 * 1000;
export const RESET_TOKEN_TTL_MS = HOUR_MS;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function authAbuseConfig(env: ServerEnv) {
  const ms = (seconds: number) => seconds * 1000;
  return {
    mailDailyBudget: env.AUTH_MAIL_DAILY_BUDGET,
    mailMonthlyBudget: env.AUTH_MAIL_MONTHLY_BUDGET,
    mailAddressDailyLimit: env.AUTH_MAIL_ADDRESS_DAILY_LIMIT,
    mailIpHourlyLimit: env.AUTH_MAIL_IP_HOURLY_LIMIT,
    mailResendDelaysMs: env.AUTH_MAIL_RESEND_DELAYS_SECONDS.map(ms),
    mailBudgetAlertPercent: env.AUTH_MAIL_BUDGET_ALERT_PERCENT,
    otpTtlMs: ms(env.AUTH_OTP_TTL_SECONDS),
    otpMaxAttempts: env.AUTH_OTP_MAX_ATTEMPTS,
    otpInputDelaysMs: env.AUTH_OTP_INPUT_DELAYS_SECONDS.map(ms),
    otpPauseMs: ms(env.AUTH_OTP_PAUSE_SECONDS),
    loginWindowMs: ms(env.AUTH_LOGIN_WINDOW_SECONDS),
    loginInputDelaysMs: env.AUTH_LOGIN_INPUT_DELAYS_SECONDS.map(ms),
    loginTurnstileAfter: env.AUTH_LOGIN_TURNSTILE_AFTER,
    loginPauseAfter: env.AUTH_LOGIN_PAUSE_AFTER,
    loginPauseMs: ms(env.AUTH_LOGIN_PAUSE_SECONDS),
  };
}

export type AuthAbuseConfig = ReturnType<typeof authAbuseConfig>;

/** First failure uses the first delay; further failures plateau at the final delay. */
export function delayAfter(count: number, delays: readonly number[]): number {
  if (count < 1) return 0;
  return delays[Math.min(count - 1, delays.length - 1)] ?? 0;
}

export function after(now: Date, ms: number): Date {
  return new Date(now.getTime() + ms);
}

export function utcDayEnd(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
}

export function utcMonthEnd(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

/** Coarse HTTP work limits (CPU/provider protection), not email or OTP policy. */
export const AUTH_HTTP_GUARDS = {
  registrationFinalize: { limit: 5, windowMs: 60_000 },
  passwordLogin: { limit: 10, windowMs: 60_000 },
  proofRequest: { limit: 60, windowMs: 60_000 },
  proofVerify: { limit: 60, windowMs: 60_000 },
  socialFlow: { limit: 60, windowMs: 60_000 },
} as const;
