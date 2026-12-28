import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../core/database';
import { TickService } from '../core/tick/tick.service';

@Injectable()
export class SessionCleanupService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tick: TickService,
  ) {}

  onModuleInit(): void {
    this.tick.register({
      name: 'session-cleanup',
      run: () => this.cleanup(),
    });
  }

  // Match connect-pg-simple's expiration semantics; bound work per tick and
  // skip rows being touched by another active request.
  private cleanup(): Promise<number> {
    return this.prisma.$executeRaw`
      DELETE FROM auth_sessions WHERE sid IN (
        SELECT sid FROM auth_sessions
        WHERE expire < clock_timestamp()
        ORDER BY expire LIMIT 1000 FOR UPDATE SKIP LOCKED
      )
    `;
  }
}
