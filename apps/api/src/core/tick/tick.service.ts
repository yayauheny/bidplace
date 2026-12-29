import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { PrismaService } from '../database';
import { Clock } from '../time';

const TICK_BUDGET_MS = 20_000;

export type RevocationHealth = {
  pending: number;
  overdue: number;
  oldestAgeMs: number | null;
};

type TickJobOutcome = { processed: number; revocationHealth: RevocationHealth };
export type TickJob = {
  name: string;
  window?: 'first-half';
  run(
    now: Date,
    budget: { deadline: number },
  ): Promise<number | TickJobOutcome>;
};
export type TickResult = {
  skipped: boolean;
  completed: boolean;
  jobs: {
    name: string;
    processed: number;
    failed: boolean;
    revocationHealth?: RevocationHealth;
  }[];
};

@Injectable()
export class TickService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(TickService.name);
  private readonly firstHalfJobs: TickJob[] = [];
  private readonly regularJobs: TickJob[] = [];
  private running = false;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  register(job: TickJob): void {
    if (job.window === 'first-half') this.firstHalfJobs.push(job);
    else this.regularJobs.push(job);
  }

  onApplicationBootstrap(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.run().catch(() => this.logger.error('Scheduled tick failed'));
    }, 30_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  async run(now = this.clock.now()): Promise<TickResult> {
    if (this.running) return { skipped: true, completed: false, jobs: [] };
    this.running = true;
    const deadline = this.clock.now().getTime() + TICK_BUDGET_MS;
    let windowExhausted = false;
    const jobs: TickResult['jobs'] = [];
    try {
      for (const job of [...this.firstHalfJobs, ...this.regularJobs]) {
        const jobDeadline =
          job.window === 'first-half'
            ? deadline - TICK_BUDGET_MS / 2
            : deadline;
        if (this.clock.now().getTime() >= jobDeadline) {
          windowExhausted = true;
          jobs.push({ name: job.name, processed: 0, failed: false });
          continue;
        }
        try {
          const outcome = await job.run(now, { deadline: jobDeadline });
          if (typeof outcome === 'number') {
            jobs.push({ name: job.name, processed: outcome, failed: false });
          } else {
            const { processed, revocationHealth } = outcome;
            const failed = revocationHealth.overdue > 0;
            jobs.push({ name: job.name, processed, failed, revocationHealth });
            if (failed)
              this.logger.warn(
                `Tick job overdue revocations: ${job.name} pending=${revocationHealth.pending} overdue=${revocationHealth.overdue} oldestAgeMs=${revocationHealth.oldestAgeMs}`,
              );
          }
        } catch {
          // Provider and database errors may contain private payloads or credentials.
          this.logger.error(`Tick job failed: ${job.name}`);
          jobs.push({ name: job.name, processed: 0, failed: true });
        }
        if (this.clock.now().getTime() >= jobDeadline) windowExhausted = true;
      }
      const deadlineExhausted = this.clock.now().getTime() >= deadline;
      const completed =
        !jobs.some((job) => job.failed) &&
        !deadlineExhausted &&
        !windowExhausted;
      if (deadlineExhausted) this.logger.warn('Tick deadline exhausted');
      else if (windowExhausted) this.logger.warn('Tick job budget exhausted');
      if (completed) {
        await this.prisma.$executeRaw`
          INSERT INTO system_heartbeats (name, at) VALUES ('tick', now())
          ON CONFLICT (name) DO UPDATE SET at = now()
        `;
      }
      return { skipped: false, completed, jobs };
    } finally {
      this.running = false;
    }
  }

  async lastSucceededAt(): Promise<Date | null> {
    const heartbeat = await this.prisma.systemHeartbeat.findUnique({
      where: { name: 'tick' },
    });
    return heartbeat?.at ?? null;
  }
}
