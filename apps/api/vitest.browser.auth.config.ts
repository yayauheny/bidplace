import { defineConfig } from 'vitest/config';

// Explicit manual command only; not part of unit/integration CI discovery.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/manual/identity-browser-harness.spec.ts'],
  },
});
