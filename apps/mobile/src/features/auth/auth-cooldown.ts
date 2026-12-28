import { useState } from 'react';
import { ApiClientError } from '@bidplace/api-client';
import { ApiErrorCode } from '@bidplace/contracts';
import { useNow } from '../../lib/use-now';

function instant(details: unknown, key: string): number | null {
  if (typeof details !== 'object' || details === null || !Object.hasOwn(details, key)) {
    return null;
  }
  const value = Reflect.get(details, key);
  if (typeof value !== 'string') return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

export function authRetryDeadline(error: unknown, localNow: number, offset = 0): number | null {
  if (!(error instanceof ApiClientError)) return null;
  const retryAt = instant(error.details, 'retryAt');
  const pausedUntil = instant(error.details, 'pausedUntil');
  const deadline = Math.max(retryAt ?? 0, pausedUntil ?? 0);
  if (deadline === 0) return null;
  const serverNow = instant(error.details, 'serverNow');
  const localDeadline = deadline + (serverNow === null ? offset : localNow - serverNow);
  return localDeadline > localNow ? localDeadline : null;
}

export function retrySeconds(deadline: number | null, now: number): number {
  return Math.max(0, Math.ceil(((deadline ?? 0) - now) / 1000));
}

// The server enforces the limit. The current form only reflects its deadline.
export function useAuthCooldown(scope: string) {
  const [blocked, setBlocked] = useState<{ scope: string; deadline: number } | null>(null);
  const deadline = blocked?.scope === scope ? blocked.deadline : null;
  const now = useNow(1000, deadline !== null && deadline > Date.now());
  return {
    seconds: retrySeconds(deadline, Math.max(now, Date.now())),
    pending: () => retrySeconds(deadline, Date.now()) > 0,
    apply: (error: unknown, offset?: number) => {
      const next = authRetryDeadline(error, Date.now(), offset);
      if (next !== null) {
        setBlocked((current) => ({
          scope,
          deadline: Math.max(next, current?.scope === scope ? current.deadline : 0),
        }));
      }
      return next !== null;
    },
  };
}

export function uncertainAuthOutcome(error: unknown): boolean {
  if (!(error instanceof ApiClientError)) return true;
  if (error.code === ApiErrorCode.MAIL_BUDGET || error.code === ApiErrorCode.MAIL_REJECTED) return false;
  return error.kind === 'network' || error.kind === 'server' || error.kind === 'unexpected_response';
}

// Admission can reject a replay before it looks up the original send. It is
// not proof that the original request failed to reach SMTP.
export function retainMailRequestKey(error: unknown): boolean {
  if (uncertainAuthOutcome(error)) return true;
  if (!(error instanceof ApiClientError) || error.code === ApiErrorCode.MAIL_REJECTED) return false;
  return error.kind === 'rate_limited' ||
    error.code === ApiErrorCode.MAIL_BUDGET ||
    error.code === ApiErrorCode.MAIL_COOLDOWN ||
    error.code === ApiErrorCode.MAIL_QUOTA ||
    error.code === ApiErrorCode.TURNSTILE_REQUIRED ||
    error.code === ApiErrorCode.TURNSTILE_FAILED ||
    error.code === ApiErrorCode.TURNSTILE_UNAVAILABLE;
}

export function legalVersionStale(error: unknown): boolean {
  return error instanceof ApiClientError && error.code === ApiErrorCode.CONFLICT &&
    typeof error.details === 'object' && error.details !== null &&
    Reflect.get(error.details, 'reason') === 'legal_version_stale';
}
