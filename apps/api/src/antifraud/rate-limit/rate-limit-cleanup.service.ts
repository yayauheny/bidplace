import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../core/database';
import { TickService } from '../../core/tick/tick.service';

const RETENTION_MS = 24 * 60 * 60 * 1_000;

@Injectable()
export class RateLimitCleanupService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService, private readonly tick: TickService) {}
  onModuleInit(): void {
    this.tick.register({ name: 'antifraud-cleanup', run: async (now, budget) => Date.now() >= budget.deadline ? 0 : this.cleanup(now) });
  }
  cleanup(now: Date): Promise<number> {
    const cutoff = new Date(now.getTime() - RETENTION_MS);
    return this.prisma.$executeRaw`
      DELETE FROM rate_limit_counters WHERE (scope, subject_key) IN (
        SELECT scope, subject_key FROM rate_limit_counters
        WHERE window_start < ${cutoff} AND expires_at <= ${now}
          AND (blocked_until IS NULL OR blocked_until <= ${now})
        ORDER BY window_start LIMIT 1000 FOR UPDATE SKIP LOCKED
      )
    `;
  }
}
