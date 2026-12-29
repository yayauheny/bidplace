import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../../src/core/database';
import { SystemClock } from '../../../../src/core/time/clock';
import {
  TickService,
  type TickJob,
} from '../../../../src/core/tick/tick.service';

function setup() {
  const prisma = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    systemHeartbeat: { findUnique: vi.fn().mockResolvedValue(null) },
  };
  return {
    prisma,
    service: new TickService(
      prisma as unknown as PrismaService,
      new SystemClock(),
    ),
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('TickService', () => {
  it('runs jobs in registration order with the same date and deadline', async () => {
    const { service, prisma } = setup();
    const now = new Date('2000-01-01');
    const calls: string[] = [];
    const first = vi.fn<TickJob['run']>(async () => {
      calls.push('first');
      return 2;
    });
    const second = vi.fn<TickJob['run']>(async () => {
      calls.push('second');
      return 3;
    });
    service.register({ name: 'first', run: first });
    service.register({ name: 'second', run: second });
    const started = Date.now();
    expect(await service.run(now)).toEqual({
      skipped: false,
      completed: true,
      jobs: [
        { name: 'first', processed: 2, failed: false },
        { name: 'second', processed: 3, failed: false },
      ],
    });
    expect(calls).toEqual(['first', 'second']);
    expect(first.mock.calls[0]).toEqual([
      now,
      { deadline: expect.any(Number) },
    ]);
    expect(second.mock.calls[0]).toEqual(first.mock.calls[0]);
    const deadline = first.mock.calls[0]![1].deadline;
    expect(deadline).toBeGreaterThanOrEqual(started + 20_000);
    expect(prisma.$executeRaw).toHaveBeenCalledOnce();
  });

  it('logs only the trusted job name, continues, and preserves the heartbeat', async () => {
    const { service, prisma } = setup();
    const error = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    service.register({
      name: 'broken',
      run: async () => {
        throw new Error('private payload');
      },
    });
    service.register({ name: 'next', run: async () => 4 });
    expect(await service.run()).toEqual({
      skipped: false,
      completed: false,
      jobs: [
        { name: 'broken', processed: 0, failed: true },
        { name: 'next', processed: 4, failed: false },
      ],
    });
    expect(error).toHaveBeenCalledExactlyOnceWith('Tick job failed: broken');
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('makes overdue media revocation visible and preserves heartbeat without treating pending retries as failure', async () => {
    const { service, prisma } = setup();
    const warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const run = vi
      .fn()
      .mockResolvedValueOnce({
        processed: 0,
        revocationHealth: { pending: 2, overdue: 1, oldestAgeMs: 301000 },
      })
      .mockResolvedValueOnce({
        processed: 1,
        revocationHealth: { pending: 1, overdue: 0, oldestAgeMs: 2000 },
      });
    service.register({ name: 'media', run });
    expect(await service.run()).toEqual({
      skipped: false,
      completed: false,
      jobs: [
        {
          name: 'media',
          processed: 0,
          failed: true,
          revocationHealth: { pending: 2, overdue: 1, oldestAgeMs: 301000 },
        },
      ],
    });
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'Tick job overdue revocations: media pending=2 overdue=1 oldestAgeMs=301000',
    );
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
    expect(await service.run()).toEqual({
      skipped: false,
      completed: true,
      jobs: [
        {
          name: 'media',
          processed: 1,
          failed: false,
          revocationHealth: { pending: 1, overdue: 0, oldestAgeMs: 2000 },
        },
      ],
    });
    expect(prisma.$executeRaw).toHaveBeenCalledOnce();
  });

  it('holds the running flag until an overdue job settles and skips remaining work', async () => {
    vi.useFakeTimers();
    const { service, prisma } = setup();
    let finish!: (processed: number) => void;
    const remaining = vi.fn(async () => 1);
    const slow = vi
      .fn()
      .mockResolvedValue(1)
      .mockImplementationOnce(
        () =>
          new Promise<number>((resolve) => {
            finish = resolve;
          }),
      );
    service.register({ name: 'slow', run: slow });
    service.register({ name: 'remaining', run: remaining });
    const first = service.run();
    await vi.advanceTimersByTimeAsync(20_001);
    expect(await service.run()).toEqual({
      skipped: true,
      completed: false,
      jobs: [],
    });
    finish(1);
    expect(await first).toEqual({
      skipped: false,
      completed: false,
      jobs: [
        { name: 'slow', processed: 1, failed: false },
        { name: 'remaining', processed: 0, failed: false },
      ],
    });
    expect(remaining).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
    expect((await service.run()).skipped).toBe(false);
  });

  it('leaves time for cleanup when a first-half job uses its entire slice, without publishing a successful heartbeat', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { service, prisma } = setup();
    const calls: string[] = [];
    service.register({
      name: 'cleanup',
      run: async (_now, { deadline }) => {
        expect(Date.now()).toBeLessThan(deadline);
        calls.push('cleanup');
        return 1;
      },
    });
    service.register({
      name: 'settle',
      window: 'first-half',
      run: async (_now, { deadline }) => {
        calls.push('settle');
        vi.setSystemTime(deadline);
        return 3;
      },
    });
    expect((await service.run()).completed).toBe(false);
    expect(calls).toEqual(['settle', 'cleanup']);
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('does not publish success when the last job consumes the deadline', async () => {
    vi.useFakeTimers();
    const { service, prisma } = setup();
    service.register({
      name: 'slow',
      run: async () => {
        vi.advanceTimersByTime(20_000);
        return 0;
      },
    });
    expect((await service.run()).completed).toBe(false);
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('releases the running flag when heartbeat persistence fails', async () => {
    const { service, prisma } = setup();
    prisma.$executeRaw.mockRejectedValueOnce(new Error('database unavailable'));
    await expect(service.run()).rejects.toThrow('database unavailable');
    expect(await service.run()).toEqual({
      skipped: false,
      completed: true,
      jobs: [],
    });
  });

  it('reads the persisted heartbeat and returns null before first success', async () => {
    const { service, prisma } = setup();
    expect(await service.lastSucceededAt()).toBeNull();
    const at = new Date();
    prisma.systemHeartbeat.findUnique.mockResolvedValueOnce({ at } as never);
    expect(await service.lastSucceededAt()).toBe(at);
    expect(prisma.systemHeartbeat.findUnique).toHaveBeenCalledWith({
      where: { name: 'tick' },
    });
  });

  it('starts one unreferenced 30-second timer and clears it on destroy', async () => {
    vi.useFakeTimers();
    const { service } = setup();
    const run = vi.spyOn(service, 'run');
    const interval = vi.spyOn(globalThis, 'setInterval');
    service.onApplicationBootstrap();
    service.onApplicationBootstrap();
    expect(interval).toHaveBeenCalledTimes(1);
    expect(interval.mock.results[0]!.value.hasRef()).toBe(false);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(run).toHaveBeenCalledTimes(1);
    service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('handles a scheduled persistence failure without an unhandled rejection', async () => {
    vi.useFakeTimers();
    const { service, prisma } = setup();
    const error = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    prisma.$executeRaw.mockRejectedValueOnce(
      new Error('private connection details'),
    );
    service.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(60_000);
    service.onModuleDestroy();
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalledExactlyOnceWith('Scheduled tick failed');
  });
});
