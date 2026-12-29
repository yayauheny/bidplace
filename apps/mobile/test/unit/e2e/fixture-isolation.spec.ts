import { expect, it } from 'vitest';
import { assertFixtureDatabaseIsolation } from '../../../e2e/support/e2e-env';

it('rejects a manual database before a fixture can open a client', () => {
  for (const target of [
    'not a URL',
    'postgresql://remote.invalid/bidplace_e2e?schema=auth_browser_acceptance',
    'postgresql://localhost/bidplace_e2e?schema=auth_browser_acceptance&host=remote.invalid',
    'postgresql://127.0.0.1:56305/bidplace_dev',
    'postgresql://127.0.0.1:56305/bidplace_dev?schema=public',
    'postgresql://localhost:56305/bidplace',
  ])
    expect(() => assertFixtureDatabaseIsolation(target)).toThrow();
  expect(() =>
    assertFixtureDatabaseIsolation(
      'postgresql://127.0.0.1:56305/bidplace_e2e?schema=auth_browser_acceptance',
    ),
  ).not.toThrow();
});
