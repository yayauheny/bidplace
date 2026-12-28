import { describe, expect, it } from 'vitest';
import { ApiClientError } from '@bidplace/api-client';
import { ApiErrorCode } from '@bidplace/contracts';
import { authRetryDeadline, retrySeconds, uncertainAuthOutcome } from '../../../../src/features/auth/auth-cooldown';

const local = Date.parse('2026-10-10T12:00:00.000Z');

describe('authorization retry deadline', () => {
  it('uses the server clock instead of requiring a synchronized device', () => {
    const error = new ApiClientError('retry', {
      kind: 'rate_limited', status: 429,
      details: { serverNow: '2026-10-10T08:00:00.000Z', retryAt: '2026-10-10T08:00:30.000Z' },
    });
    expect(authRetryDeadline(error, local)).toBe(local + 30_000);
    expect(retrySeconds(authRetryDeadline(error, local), local + 1_500)).toBe(29);
  });

  it('uses current flow clock offset and honors the later of two deadlines', () => {
    const error = new ApiClientError('retry', {
      kind: 'rate_limited', status: 429,
      details: { retryAt: '2026-10-10T08:00:02.000Z', pausedUntil: '2026-10-10T08:00:10.000Z' },
    });
    expect(authRetryDeadline(error, local, 4 * 3_600_000)).toBe(local + 10_000);
  });

  it('does not impose a guessed delay on the first invalid attempt', () => {
    const error = new ApiClientError('invalid', {
      kind: 'forbidden', status: 403, code: ApiErrorCode.OTP_INVALID,
    });
    expect(authRetryDeadline(error, local)).toBeNull();
    expect(retrySeconds(null, local)).toBe(0);
  });

  it('does not treat a known mail refusal as an uncertain delivery', () => {
    expect(uncertainAuthOutcome(new ApiClientError('budget', {
      kind: 'server', status: 503, code: ApiErrorCode.MAIL_BUDGET,
    }))).toBe(false);
    expect(uncertainAuthOutcome(new ApiClientError('response lost', {
      kind: 'unexpected_response', status: 502,
    }))).toBe(true);
  });
});
