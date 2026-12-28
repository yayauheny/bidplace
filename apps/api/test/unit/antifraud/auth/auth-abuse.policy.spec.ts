import { describe, expect, it } from 'vitest';
import { authAbuseConfig, delayAfter, normalizeEmail, utcDayEnd, utcMonthEnd } from '../../../../src/antifraud';
import { syntheticServerEnv } from '../../../../src/core/config/synthetic-server-env';

describe('auth abuse policy', () => {
  it('uses configured delays and saturates rather than overflowing', () => {
    const config = authAbuseConfig(syntheticServerEnv({ AUTH_MAIL_RESEND_DELAYS_SECONDS: '10,20,30', AUTH_OTP_TTL_SECONDS: '90' }));
    expect([0, 1, 2, 3, 10].map(count => delayAfter(count, config.mailResendDelaysMs))).toEqual([0, 10_000, 20_000, 30_000, 30_000]);
    expect(config.otpTtlMs).toBe(90_000);
  });
  it('normalizes email without trusting browser casing', () => {
    expect(normalizeEmail('  Person@Example.COM ')).toBe('person@example.com');
  });
  it('aligns cost windows to UTC calendar boundaries', () => {
    const time = new Date('2026-12-31T23:59:59.999Z');
    expect(utcDayEnd(time)).toEqual(new Date('2027-01-01T00:00:00.000Z'));
    expect(utcMonthEnd(time)).toEqual(new Date('2027-01-01T00:00:00.000Z'));
  });
});
