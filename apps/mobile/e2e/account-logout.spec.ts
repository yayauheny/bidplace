import { expect, test } from '@playwright/test';

import { authenticatedPage } from './support/auth-session';
import {
  createAdminModerationFixture,
  createBuyerFixture,
  createSellerFixture,
} from './support/e2e-fixtures';

test('guest does not see logout', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Выйти' })).toHaveCount(0);
});

test('fresh guest deep links preserve the actual protected destination', async ({
  page,
}) => {
  for (const target of [
    '/profile?step=photo',
    '/products/new',
    '/account/settings',
  ]) {
    await page.goto(target);
    await expect(page).toHaveURL(/\/login/);
    expect(new URL(page.url()).searchParams.get('redirectTo')).toBe(target);
  }
});

test('approved author logout leaves the cabinet and a later visit requires auth', async ({
  browser,
}) => {
  const { seller } = await createSellerFixture({ status: 'APPROVED' });
  const { context, page } = await authenticatedPage(browser, seller);

  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/profile');
    await expect(page.getByText('Профиль автора')).toBeVisible();
    await page.goto('/cabinet');
    await expect(page.getByText('Кабинет автора')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Выйти' })).toBeVisible();
    await page.getByRole('button', { name: 'Выйти' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByText('Кабинет автора')).toHaveCount(0);
    await page.goBack();
    await expect(page.getByText('Кабинет автора')).toHaveCount(0);
    await expect(page.getByText('Профиль автора')).toHaveCount(0);
    await expect(page).toHaveURL(/\/login/);
    await page.goto('/cabinet');
    await expect(page).toHaveURL(/\/login/);
    expect(new URL(page.url()).searchParams.get('redirectTo')).toBe('/cabinet');
  } finally {
    await context.close();
  }
});

test('author without a profile closes the intro and then logs out', async ({
  browser,
}) => {
  const { buyer } = await createBuyerFixture();
  const { context, page } = await authenticatedPage(browser, buyer);

  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/profile?intro=1');
    const intro = page.getByRole('dialog', { name: 'Стать автором' });
    await expect(intro.getByRole('button', { name: 'Выйти' })).toHaveCount(0);
    await intro.getByRole('button', { name: 'Закрыть окно' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(intro).toHaveCount(0);

    await page.goto('/profile?intro=1');
    await intro.getByRole('button', { name: 'Начать', exact: true }).click();
    await expect(page).toHaveURL(/\/profile\?step=photo$/);
    await expect(intro).toHaveCount(0);
    await page.getByRole('button', { name: 'Выйти' }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto('/profile');
    await expect(page).toHaveURL(/\/login/);
    expect(new URL(page.url()).searchParams.get('redirectTo')).toBe('/profile');
  } finally {
    await context.close();
  }
});

test('admin can logout from moderation', async ({ browser }) => {
  const { admin } = await createAdminModerationFixture();
  const { context, page } = await authenticatedPage(browser, admin);

  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/admin');
    await page.getByRole('button', { name: 'Выйти' }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/login/);
    expect(new URL(page.url()).searchParams.get('redirectTo')).toBe('/admin');
  } finally {
    await context.close();
  }
});
