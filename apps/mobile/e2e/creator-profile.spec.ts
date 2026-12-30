import { expect, test } from '@playwright/test';
import {
  SESSION_BINDING_HEADER,
  sellerProfileResponseSchema,
} from '@bidplace/contracts';

import {
  createAuctionFixture,
  createBuyerFixture,
} from './support/e2e-fixtures';
import { authenticatedPage } from './support/auth-session';
import { fillControl } from './support/fill-control';
import { e2eApiBaseURL } from './support/e2e-env';

test('four-step creator application validates public links before submit', async ({
  browser,
}) => {
  const { buyer } = await createBuyerFixture();
  const { context, page } = await authenticatedPage(browser, buyer);
  try {
    await page.goto('/profile');
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Загрузить фото' }).click();
    await (await chooser).setFiles('e2e/fixtures/profile-photo.png');
    await page
      .getByRole('button', { name: 'Установить фото', exact: true })
      .click();
    await page.getByRole('button', { name: 'Продолжить', exact: true }).click();
    await expect(page).toHaveURL(/step=1/);
    await page
      .getByRole('textbox', { name: 'Имя или название', exact: true })
      .fill('Новый автор');
    // The nickname is the account slug assigned at registration: the application shows it read-only.
    const nickname = page.getByRole('textbox', {
      name: 'Никнейм',
      exact: true,
    });
    await expect(nickname).toHaveValue(buyer.slug);
    await expect(nickname).not.toBeEditable();
    const slug = await nickname.inputValue();
    await page.getByRole('button', { name: 'Страна' }).click();
    await page.getByRole('radio', { name: 'Беларусь' }).click();
    await page
      .getByRole('textbox', { name: 'Город', exact: true })
      .fill('Минск');
    await page.getByRole('button', { name: 'Продолжить' }).click();
    await expect(page).toHaveURL(/\/profile\?step=2/);
    const website = page.getByRole('textbox', { name: 'Сайт', exact: true });
    const next = page.getByRole('button', { name: 'Продолжить', exact: true });
    await fillControl(website, 'not-a-url');
    await next.click();
    await expect(page).toHaveURL(/step=2/);
    await expect(website).toHaveValue('not-a-url');
    await expect(
      page.getByText('Введите HTTPS-ссылку, начиная с https://', {
        exact: true,
      }),
    ).toBeVisible();
    await fillControl(
      page.getByRole('textbox', { name: 'Telegram', exact: true }),
      `https://t.me/${slug.replaceAll('-', '_')}`,
    );
    await fillControl(
      page.getByRole('textbox', { name: 'Instagram', exact: true }),
      'https://instagram.com/portfolio_author',
    );
    await fillControl(website, `https://example.com/${slug}`);
    await page.getByRole('button', { name: 'Продолжить' }).click();
    await expect(page).toHaveURL(/\/profile\?step=3/);
    await page
      .getByRole('textbox', { name: /Коротко о себе/ })
      .fill('Авторская практика.');
    await page
      .getByRole('textbox', { name: /Направление/ })
      .fill('Авторская керамика');
    const submitted = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/author/application/submit') &&
        response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Сохранить и завершить' }).click();
    expect((await submitted).status()).toBe(201);
    await expect(page.getByText('На модерации', { exact: true })).toBeVisible();
    const me = await context.request.get(`${e2eApiBaseURL}/api/auth/me`);
    expect(me.ok()).toBe(true);
    const binding = me.headers()[SESSION_BINDING_HEADER];
    expect(binding).toBeTruthy();
    const response = await context.request.get(
      `${e2eApiBaseURL}/api/seller/profile`,
      {
        headers: { [SESSION_BINDING_HEADER]: binding! },
      },
    );
    expect(response.ok()).toBe(true);
    const { sellerProfile } = sellerProfileResponseSchema.parse(
      await response.json(),
    );
    expect(sellerProfile).toMatchObject({
      slug,
      websiteUrl: `https://example.com/${slug}`,
      telegramUrl: `https://t.me/${slug.replaceAll('-', '_')}`,
      instagramUrl: 'https://instagram.com/portfolio_author',
      status: 'PENDING_REVIEW',
      biography: 'Авторская практика.',
      discipline: 'Авторская керамика',
    });
  } finally {
    await context.close();
  }
});

test('public creator profile shows only public data and remains responsive', async ({
  page,
}) => {
  const fixture = await createAuctionFixture({
    additionalTitles: ['Вторая работа', 'Третья работа', 'Четвёртая работа'],
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/seller/${fixture.sellerProfile.slug}`);

  const author = page.getByTestId('creator-scroll');
  const panel = author.getByRole('tabpanel');
  await expect(author.getByTestId('author-header')).toBeVisible();
  await expect(
    author
      .getByTestId('creator-meta')
      .getByText(fixture.sellerProfile.fullName, { exact: true }),
  ).toBeVisible();
  await expect(author.getByRole('tab', { name: /Работы/ })).toBeVisible();
  await expect(
    panel.getByText(fixture.product.title, { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('Сайт автора')).toHaveCount(0);
  await expect(
    author.getByRole('button', { name: 'Поделиться', exact: true }),
  ).toBeVisible();

  await expect(page.locator('body')).not.toContainText(
    fixture.sellerProfile.privateContact,
  );
  await expect(page.locator('body')).not.toContainText(fixture.buyerA.email);
  await expect(page.locator('body')).not.toContainText(fixture.buyerB.email);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    author.getByRole('button', { name: 'Поделиться профилем', exact: true }),
  ).toBeVisible();
  await expect(
    author
      .getByTestId('creator-meta')
      .getByText(fixture.sellerProfile.fullName, { exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => document.body.scrollWidth <= window.innerWidth),
    )
    .toBe(true);
});

test('approved author can reach editing and sees safe hide confirmation', async ({
  browser,
}) => {
  const fixture = await createAuctionFixture();
  const { context, page } = await authenticatedPage(browser, fixture.seller);

  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/seller/${fixture.sellerProfile.slug}`);

    await expect(
      page.getByRole('link', { name: 'Редактировать профиль автора' }),
    ).toHaveAttribute('href', '/profile');
    await expect(
      page.getByRole('link', {
        name: `Редактировать работу ${fixture.product.title}`,
      }),
    ).toHaveAttribute('href', `/products/${fixture.product.id}`);

    await page
      .getByRole('button', { name: `Скрыть работу ${fixture.product.title}` })
      .click();
    const dialog = page.getByRole('dialog', {
      name: `Скрыть «${fixture.product.title}»?`,
      exact: true,
    });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByText(
        'Работа исчезнет из публичного профиля и останется доступна в кабинете.',
        { exact: true },
      ),
    ).toBeVisible();
    await dialog.getByRole('button', { name: 'Закрыть окно' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page
        .getByTestId('author-content')
        .getByText(fixture.product.title, { exact: true }),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});
