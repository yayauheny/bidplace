import { expect, test } from '@playwright/test';

import { createAuctionFixture } from './support/e2e-fixtures';
import { authenticatedPage } from './support/auth-session';

test('approved author opens an owned Work from the cabinet', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const fixture = await createAuctionFixture({ live: false });
  const { context, page } = await authenticatedPage(browser, fixture.seller);

  try {
    await page.goto('/cabinet');
    const cabinet = page.getByTestId('form-page');
    await expect(cabinet.getByText('Кабинет автора')).toBeVisible();
    await expect(cabinet.getByText(fixture.product.title)).toBeVisible();
    await cabinet.getByRole('link', { name: 'Открыть', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/products/${fixture.product.id}`));
  } finally {
    await context.close();
  }
});
