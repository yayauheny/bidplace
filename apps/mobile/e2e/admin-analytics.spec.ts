import { expect, test } from '@playwright/test';
import { createAdminModerationFixture } from './support/e2e-fixtures';
import { authenticatedPage } from './support/auth-session';
import { e2eApiBaseURL } from './support/e2e-env';

test('retired analytics and attention reads return no data to either guests or admins', async ({
  browser,
  request,
}) => {
  const { admin } = await createAdminModerationFixture();
  const { context } = await authenticatedPage(browser, admin);
  try {
    for (const route of [
      '/admin/analytics/foundation',
      '/admin/attention',
      '/me/attention',
    ]) {
      for (const agent of [request, context.request])
        expect((await agent.get(e2eApiBaseURL + '/api' + route)).status()).toBe(
          404,
        );
    }
  } finally {
    await context.close();
  }
});
