import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@bidplace/database';
import { PrismaService } from '../../core/database';

export type CounterWindow = {
  count: number;
  windowStart: Date;
  expiresAt: Date;
  blockedUntil: Date | null;
};

@Injectable()
export class RateLimitService {
  constructor(private readonly prisma: PrismaService) {}

  async consume(
    scope: string,
    subjectKey: string,
    limit: number,
    windowMs: number,
    db: Pick<Prisma.TransactionClient, '$queryRaw'> = this.prisma,
  ): Promise<boolean> {
    this.validateKey(scope, subjectKey);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit >= 2147483647 || !Number.isSafeInteger(windowMs) || windowMs < 1) {
      throw new RangeError('Invalid rate limit parameters');
    }
    const hashedSubject = createHash('sha256').update(subjectKey).digest('hex');
    const [counter] = await db.$queryRaw<{ count: number; blockedUntil: Date | null }[]>`
      INSERT INTO rate_limit_counters (scope, subject_key, window_start, expires_at, count)
      VALUES (${scope}, ${hashedSubject}, statement_timestamp(), statement_timestamp() + ${windowMs} * interval '1 millisecond', 1)
      ON CONFLICT (scope, subject_key) DO UPDATE SET
        window_start = CASE WHEN rate_limit_counters.expires_at <= statement_timestamp() AND COALESCE(rate_limit_counters.blocked_until <= statement_timestamp(), true) THEN statement_timestamp() ELSE rate_limit_counters.window_start END,
        expires_at = CASE WHEN rate_limit_counters.expires_at <= statement_timestamp() AND COALESCE(rate_limit_counters.blocked_until <= statement_timestamp(), true) THEN statement_timestamp() + ${windowMs} * interval '1 millisecond' ELSE rate_limit_counters.expires_at END,
        count = CASE WHEN rate_limit_counters.expires_at <= statement_timestamp() AND COALESCE(rate_limit_counters.blocked_until <= statement_timestamp(), true) THEN 1 ELSE LEAST(rate_limit_counters.count::bigint + 1, 2147483647)::integer END,
        blocked_until = CASE WHEN rate_limit_counters.blocked_until <= statement_timestamp() THEN NULL ELSE rate_limit_counters.blocked_until END
      RETURNING count, blocked_until AS "blockedUntil"
    `;
    if (!counter) throw new Error('Rate limit counter was not returned');
    return counter.count <= limit && counter.blockedUntil === null;
  }

  // Auth policies atomically check multiple windows under their short DB advisory lock.
  async readWindow(tx: Prisma.TransactionClient, scope: string, subjectKey: string, now: Date, expiresAt: Date): Promise<CounterWindow> {
    this.validateKey(scope, subjectKey);
    const row = await tx.rateLimitCounter.findUnique({ where: { scope_subjectKey: { scope, subjectKey } } });
    if (row && (row.expiresAt > now || (row.blockedUntil && row.blockedUntil > now))) {
      return { count: row.count, windowStart: row.windowStart, expiresAt: row.expiresAt, blockedUntil: row.blockedUntil };
    }
    return { count: 0, windowStart: now, expiresAt, blockedUntil: null };
  }

  async saveWindow(tx: Prisma.TransactionClient, scope: string, subjectKey: string, window: CounterWindow): Promise<void> {
    this.validateKey(scope, subjectKey);
    await tx.rateLimitCounter.upsert({
      where: { scope_subjectKey: { scope, subjectKey } },
      create: { scope, subjectKey, ...window },
      update: window,
    });
  }

  private validateKey(scope: string, subjectKey: string): void {
    if (!/^[a-zA-Z0-9:_-]{1,64}$/.test(scope) || !subjectKey || subjectKey.length > 200) {
      throw new RangeError('Invalid rate limit key');
    }
  }
}
