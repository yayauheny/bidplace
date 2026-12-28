import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/integration/**/*.spec.ts'],
    testTimeout: 60000,
    // Each file owns its schema, but Prisma migrations and the production trade
    // advisory lock are database-scoped. A deliberate lock-holding test must not
    // block another file's requests. Concurrent requests within a test still race.
    maxWorkers: 1,
  },
});
