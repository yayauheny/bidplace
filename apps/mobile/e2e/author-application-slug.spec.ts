import { expect, test } from '@playwright/test';

import { authenticatedPage } from './support/auth-session';
import { createBuyerFixture } from './support/e2e-fixtures';

test('registration owns the nickname; a failed author creation keeps the form and photo for retry', async ({
  browser,
}) => {
  const { buyer } = await createBuyerFixture();
  const { context, page } = await authenticatedPage(browser, buyer);
  const primary = () =>
    page.getByRole('button', { name: 'Продолжить', exact: true });
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true });
  const createPath = '**/api/seller/profile';
  const attempts: Record<string, unknown>[] = [];
  try {
    await page.setViewportSize({ width: 390, height: 824 });
    await page.goto('/profile?step=photo');
    await expect(primary()).toBeDisabled();
    const picker = page.waitForEvent('filechooser');
    await button('Загрузить фото').click();
    await (await picker).setFiles('e2e/fixtures/profile-photo.png');
    await button('Установить фото').click();
    await expect(button('Изменить фото')).toBeVisible();
    await primary().click();
    const nickname = page.getByRole('textbox', {
      name: 'Никнейм',
      exact: true,
    });
    await expect(nickname).toHaveValue(buyer.slug);
    await expect(nickname).not.toBeEditable();
    const name = page.getByRole('textbox', {
      name: 'Имя или название',
      exact: true,
    });
    await name.fill('Автор после повтора');
    await expect(primary()).toBeDisabled();
    await button('Страна').click();
    await page.getByRole('radio', { name: 'Беларусь' }).click();
    await page.route(createPath, async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      attempts.push(route.request().postDataJSON());
      if (attempts.length === 1)
        return route.fulfill({ status: 503, json: { message: 'Unavailable' } });
      await route.continue();
    });
    await primary().click();
    await expect(
      page.getByText('Проверьте соединение и попробуйте ещё раз.', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(name).toHaveValue('Автор после повтора');
    expect(attempts).toHaveLength(1);
    await expect(nickname).toHaveValue(buyer.slug);
    await primary().click();
    await expect(
      page.getByRole('progressbar', { name: 'Шаг 3 из 4' }),
    ).toBeVisible();
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).toEqual(attempts[0]);
    expect(attempts[1]).not.toHaveProperty('slug');
    // A real reload, not the editor's in-memory preview, proves the avatar survived.
    await page.goto('/profile?step=photo');
    await expect(button('Изменить фото')).toBeVisible();
    await expect(primary()).toBeEnabled();
  } finally {
    await context.close();
  }
});
