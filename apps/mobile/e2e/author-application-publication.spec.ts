import { expect, test, type Page } from '@playwright/test';
import { SESSION_BINDING_HEADER } from '@bidplace/contracts';
import { designTokens } from '@bidplace/design-tokens';

import { authenticatedPage } from './support/auth-session';
import { e2eApiBaseURL } from './support/e2e-env';
import {
  createAdminModerationFixture,
  createBuyerFixture,
  createSellerFixture,
} from './support/e2e-fixtures';

async function selectCountry(page: Page, countryName: string) {
  await page.getByRole('button', { name: 'Страна' }).click();
  await page.getByRole('radio', { name: countryName }).click();
}

/** The nickname is the account slug assigned at registration: the author application shows it read-only. */
async function readAccountNickname(page: Page): Promise<string> {
  const nickname = page.getByRole('textbox', { name: 'Никнейм', exact: true });
  await expect(nickname).not.toHaveValue('');
  await expect(nickname).not.toBeEditable();
  return nickname.inputValue();
}

async function choosePhoto(page: Page) {
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Загрузить фото' }).click();
  await (await chooserPromise).setFiles('e2e/fixtures/profile-photo.png');
  await page
    .getByRole('button', { name: 'Установить фото', exact: true })
    .click();
  await page.getByRole('button', { name: 'Продолжить', exact: true }).click();
  await expect(page).toHaveURL(/step=1/);
}

async function completeBasics(page: Page, city: string): Promise<string> {
  await page
    .getByRole('textbox', { name: 'Имя или название', exact: true })
    .fill('Автор с городом');
  const slug = await readAccountNickname(page);
  await selectCountry(page, 'Беларусь');
  await page.getByRole('textbox', { name: 'Город', exact: true }).fill(city);
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await expect(page).toHaveURL(/\/profile\?step=2/);
  await expect(
    page.getByRole('progressbar', { name: 'Шаг 3 из 4' }),
  ).toBeVisible();
  return slug;
}

for (const city of ['Минск', '']) {
  test(`application ${city ? 'with' : 'without'} city is approved and appears in the public authors catalog`, async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const { buyer } = await createBuyerFixture();
    const { admin } = await createAdminModerationFixture();
    const { context, page } = await authenticatedPage(browser, buyer);

    try {
      await page.goto('/profile');
      await choosePhoto(page);
      const slug = await completeBasics(page, city);
      // Direct checks authenticate as this buyer, independently of the page's client.
      const me = await context.request.get(`${e2eApiBaseURL}/api/auth/me`);
      expect(me.status()).toBe(200);
      expect((await me.json()).user.id).toBe(buyer.id);
      const binding = me.headers()[SESSION_BINDING_HEADER];
      expect(binding).toBeTruthy();
      const mine = await context.request.get(
        `${e2eApiBaseURL}/api/seller/profile`,
        {
          headers: { [SESSION_BINDING_HEADER]: binding! },
        },
      );
      expect(mine.status()).toBe(200);
      const { sellerProfile } = await mine.json();
      expect(sellerProfile).toMatchObject({
        slug: buyer.slug,
        city: city || null,
        status: 'DRAFT',
      });
      expect(sellerProfile.avatar.id).toBeTruthy();
      const telegram = page.getByRole('textbox', {
        name: 'Telegram',
        exact: true,
      });
      await telegram.fill('@city_author');
      await page.getByRole('button', { name: 'Закрыть', exact: true }).click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Сохранить и выйти' })
        .click();
      await expect(page).toHaveURL(/\/$/);
      await page.goto('/profile?step=2');
      await expect(telegram).toHaveValue('https://t.me/city_author');
      await page
        .getByRole('button', { name: 'Продолжить', exact: true })
        .click();
      const biography = page.getByRole('textbox', { name: /Коротко о себе/ });
      await biography.fill('Авторская практика.');
      await page.getByRole('textbox', { name: /Направление/ }).fill('Керамика');
      await expect(
        page.getByText('Черновик сохранён', { exact: true }),
      ).toBeVisible();
      await page.goto('/profile');
      await expect(
        page.getByRole('progressbar', { name: 'Шаг 4 из 4' }),
      ).toBeVisible();
      await expect(biography).toHaveValue('Авторская практика.');
      await expect(
        page.getByRole('textbox', { name: /Направление/ }),
      ).toHaveValue('Керамика');
      await page.getByRole('button', { name: 'Сохранить и завершить' }).click();
      await expect(
        page.getByText('На модерации', { exact: true }),
      ).toBeVisible();
      const reviewer = await authenticatedPage(browser, admin);
      const publicUrl = `${e2eApiBaseURL}/api/authors/${slug}`;
      try {
        expect((await context.request.get(publicUrl)).status()).toBe(404);
        await reviewer.page.goto(`/admin/authors/${sellerProfile.id}`);
        await reviewer.page
          .getByRole('button', { name: 'Одобрить', exact: true })
          .click();
        const decision = reviewer.page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname ===
              `/api/admin/seller-profiles/${sellerProfile.id}/status` &&
            response.request().method() === 'PATCH',
        );
        await reviewer.page
          .getByRole('dialog')
          .getByRole('button', { name: 'Одобрить', exact: true })
          .click();
        expect((await decision).status()).toBe(200);
      } finally {
        await reviewer.context.close();
      }
      // The real local tick publishes approved derivatives every 30 s.
      await expect
        .poll(async () => (await context.request.get(publicUrl)).status(), {
          timeout: 65_000,
          intervals: [1000],
        })
        .toBe(200);
      await page.goto(`/explore?section=authors&q=${slug}`);
      const publishedAuthor = page.getByRole('link', {
        name: `@${slug}`,
        exact: true,
      });
      await expect(publishedAuthor).toBeVisible();
      await publishedAuthor.click();
      await expect(page).toHaveURL(
        new RegExp(`/authors/${slug}|/seller/${slug}`),
      );
      await expect(
        page.getByTestId('creator-meta').getByText('Автор с городом'),
      ).toBeVisible();
    } finally {
      await context.close();
    }
  });
}

for (const status of ['PENDING_REVIEW', 'APPROVED'] as const) {
  test(`${status} author cabinet is read-only until explicit withdrawal`, async ({
    browser,
  }) => {
    const { seller } = await createSellerFixture({ status });
    const { context, page } = await authenticatedPage(browser, seller);
    try {
      await page.goto('/profile');
      await expect(
        page.getByText(status === 'APPROVED' ? 'Одобрен' : 'На модерации', {
          exact: true,
        }),
      ).toBeVisible();
      const name = page.getByRole('textbox', {
        name: 'Имя или название',
        exact: true,
      });
      await expect(name).toHaveValue(`Тестовый автор ${seller.slug}`);
      for (const label of [
        'Имя или название',
        'Никнейм',
        'Город',
        'Telegram',
      ]) {
        await expect(
          page.getByRole('textbox', { name: label, exact: true }),
        ).not.toBeEditable();
      }
      await expect(
        page.getByRole('textbox', { name: /Коротко о себе/ }),
      ).not.toBeEditable();
      await expect(page.getByRole('button', { name: 'Страна' })).toBeDisabled();
      // A loaded private avatar is shown from a local blob, not a public URL.
      await expect(
        page.getByRole('button', { name: 'Изменить фото', exact: true }),
      ).toBeDisabled();
      await expect
        .poll(() =>
          page
            .locator('img[src^="blob:"]')
            .evaluateAll((images) =>
              images.some(
                (image) =>
                  image instanceof HTMLImageElement && image.naturalWidth > 0,
              ),
            ),
        )
        .toBe(true);
      for (const label of [
        'Сохранить',
        'Сохранить черновик',
        'Сохранить и завершить',
        'Отправить на проверку',
      ]) {
        await expect(
          page.getByRole('button', { name: label, exact: true }),
        ).toHaveCount(0);
      }
      const create = page.getByLabel('Создать предмет', { exact: true });
      if (status === 'APPROVED') {
        await expect(create).toBeVisible();
        await expect(create).toBeEnabled();
      } else await expect(create).toHaveCount(0);

      const me = await context.request.get(`${e2eApiBaseURL}/api/auth/me`);
      const binding = me.headers()[SESSION_BINDING_HEADER];
      expect(binding).toBeTruthy();
      const mine = async () => {
        const response = await context.request.get(
          `${e2eApiBaseURL}/api/seller/profile`,
          {
            headers: { [SESSION_BINDING_HEADER]: binding! },
          },
        );
        expect(response.ok()).toBe(true);
        return (await response.json()).sellerProfile;
      };
      const before = await mine();
      const withdraw = page.getByRole('button', {
        name: 'Снять с публикации или проверки и редактировать',
      });
      const confirm = page.getByRole('dialog', {
        name: 'Снять профиль с публикации?',
      });
      await withdraw.click();
      await confirm
        .getByRole('button', { name: 'Отмена', exact: true })
        .click();
      await expect(confirm).toHaveCount(0);
      await expect(name).not.toBeEditable();
      expect(await mine()).toMatchObject({
        status,
        contentVersion: before.contentVersion,
      });

      await withdraw.click();
      const response = page.waitForResponse(
        (result) =>
          new URL(result.url()).pathname === '/api/seller/profile/withdraw' &&
          result.request().method() === 'POST',
      );
      await confirm
        .getByRole('button', { name: 'Снять и редактировать', exact: true })
        .click();
      const saved = await response;
      expect(saved.ok()).toBe(true);
      expect(saved.request().postDataJSON()).toEqual({
        expectedVersion: before.contentVersion,
      });
      await expect(page).toHaveURL(/step=1/);
      await expect(name).toHaveValue(before.fullName);
      await expect(name).toBeEditable();
      await expect(
        page.getByRole('textbox', { name: 'Никнейм', exact: true }),
      ).not.toBeEditable();
      await expect(create).toHaveCount(0);
      expect(await mine()).toMatchObject({
        status: 'DRAFT',
        contentVersion: before.contentVersion + 1,
        avatar: { id: before.avatar.id },
      });
    } finally {
      await context.close();
    }
  });
}

test('author onboarding matches source geometry and preserves entered data through keyboard and dirty exit', async ({
  browser,
}, testInfo) => {
  const { buyer } = await createBuyerFixture();
  const { context, page } = await authenticatedPage(browser, buyer);
  const evidence = process.env.E2E_EVIDENCE_DIR;
  async function captureIdle(label: string) {
    if (!evidence) return;
    await page.evaluate(() => {
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
    });
    await page.screenshot({
      path: `${evidence}/${testInfo.project.name}-${label}.png`,
    });
  }
  async function fieldHeight(
    label: string,
    role: 'textbox' | 'button' = 'textbox',
  ) {
    const box = await page
      .getByRole(role, { name: label, exact: true })
      .evaluate(
        (control, type) =>
          (type === 'button'
            ? control
            : control.parentElement
          )?.getBoundingClientRect().height,
        role,
      );
    expect(box).toBeCloseTo(designTokens.size.input, 1);
  }
  async function expectAuthorFieldIconPhysicalStroke(
    label: string,
    role: 'textbox' | 'button' = 'textbox',
  ) {
    const physical = await page
      .getByRole(role, { name: label, exact: true })
      .evaluate((control, type) => {
        const shell = type === 'button' ? control : control.parentElement;
        const svg = shell?.querySelector('svg');
        if (!(svg instanceof SVGSVGElement)) return null;
        const path = svg.querySelector('path, line, circle, rect, polyline');
        if (!(path instanceof SVGGeometryElement)) return null;
        const strokeWidth = path.getAttribute('stroke-width');
        const strokeUser = strokeWidth
          ? parseFloat(strokeWidth)
          : parseFloat(getComputedStyle(path).strokeWidth);
        const viewWidth = svg.viewBox.baseVal.width || 24;
        const renderedWidth = svg.getBoundingClientRect().width;
        return strokeUser * (renderedWidth / viewWidth);
      }, role);
    expect(physical).toBeCloseTo(1.3, 1);
  }
  async function responsive(label: string) {
    for (const width of [320, 390, 414, 440, 1024, 1440]) {
      await page.setViewportSize({ width, height: width === 440 ? 480 : 874 });
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        )
        .toBe(true);
      const close = await page
        .getByRole('button', { name: 'Закрыть', exact: true })
        .boundingBox();
      expect(close?.width).toBeCloseTo(44, 1);
      const columnWidth = Math.min(
        width,
        designTokens.layout.contentMax + 2 * designTokens.layout.gutter,
      );
      expect(close?.x).toBeCloseTo(
        (width - columnWidth) / 2 +
          columnWidth -
          designTokens.layout.gutter -
          44,
        1,
      );
      await captureIdle(`${label}-${width}`);
    }
    await page.setViewportSize({ width: 390, height: 874 });
  }
  try {
    await page.setViewportSize({ width: 390, height: 874 });
    await page.goto('/profile?intro=1');
    const intro = page.getByRole('dialog');
    await expect(
      intro.getByRole('button', { name: 'Начать', exact: true }),
    ).toBeVisible();
    await expect(
      intro.getByRole('button', { name: 'Позже', exact: true }),
    ).toHaveCount(0);
    const start = intro.getByRole('button', { name: 'Начать', exact: true });
    await expect(start).toBeInViewport();
    await page.waitForFunction((name) => {
      const dialog = document.querySelector('[role="dialog"]');
      if (!dialog) return false;
      const buttons = Array.from(
        dialog.querySelectorAll<HTMLElement>('button, [role="button"]'),
      );
      const startButton = buttons.find(
        (node) => node.textContent?.trim() === name,
      );
      if (!startButton) return false;
      const rect = startButton.getBoundingClientRect();
      const viewport = window.innerHeight;
      return (
        rect.height > 0 &&
        rect.top >= 0 &&
        rect.bottom <= viewport &&
        rect.bottom > rect.top
      );
    }, 'Начать');
    await captureIdle('intro-390');
    await intro.getByRole('button', { name: 'Начать', exact: true }).click();
    await expect(intro).toHaveCount(0);
    await expect(
      page.getByRole('progressbar', { name: 'Шаг 1 из 4' }),
    ).toBeVisible();
    const icon = page.locator('svg[width="40"]');
    await expect(icon).toHaveCount(1);
    expect(
      await icon
        .locator('path')
        .evaluateAll((paths) =>
          paths.every(
            (path) =>
              getComputedStyle(path).strokeLinecap === 'round' &&
              getComputedStyle(path).strokeLinejoin === 'round',
          ),
        ),
    ).toBe(true);
    await responsive('photo');
    await choosePhoto(page);
    await expect(
      page.getByRole('progressbar', { name: 'Шаг 2 из 4' }),
    ).toBeVisible();
    const country = page.getByRole('button', { name: 'Страна', exact: true });
    await expect(country.locator('input')).toHaveCount(0);
    await country.focus();
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('dialog', { name: 'Страна', exact: true }),
    ).toBeVisible();
    await page.getByRole('radio', { name: 'Беларусь', exact: true }).click();
    await expect(country).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(
      page.getByRole('textbox', { name: 'Город', exact: true }),
    ).toBeFocused();
    await fieldHeight('Имя или название');
    await responsive('basics');
    await completeBasics(page, '');
    await expectAuthorFieldIconPhysicalStroke('Instagram');
    await fieldHeight('Instagram');
    await fieldHeight('Telegram');
    await expect(
      page.getByRole('textbox', { name: 'Почта', exact: true }),
    ).toHaveValue('');
    await responsive('contacts');
    await page
      .getByRole('textbox', { name: 'Telegram', exact: true })
      .fill('@visual_author');
    await page.getByRole('button', { name: 'Назад', exact: true }).click();
    await expect(page).toHaveURL(/step=1/);
    await page.getByRole('button', { name: 'Продолжить', exact: true }).click();
    await expect(page).toHaveURL(/step=2/);
    await expect(
      page.getByRole('progressbar', { name: 'Шаг 3 из 4' }),
    ).toBeVisible();
    await expect(
      page.getByRole('textbox', { name: 'Telegram', exact: true }),
    ).toHaveValue('https://t.me/visual_author');
    await expect(
      page.getByRole('button', { name: 'Продолжить', exact: true }),
    ).toBeEnabled();
    await page.getByRole('button', { name: 'Продолжить', exact: true }).click();
    await expect(page).toHaveURL(/step=3/);
    const about = page.getByRole('textbox', { name: /Коротко о себе/ });
    await expect(about).toBeVisible();
    await responsive('about');
    await page
      .getByRole('button', { name: 'Сохранить и завершить', exact: true })
      .click();
    await expect(
      page.getByText(
        'Добавьте фото, имя, никнейм, страну, направление и описание о себе.',
        { exact: true },
      ),
    ).toBeVisible();
    await expect(page).toHaveURL(/step=3/);
    await about.fill('Авторская керамика');
    await page.getByRole('button', { name: 'Закрыть', exact: true }).click();
    const confirm = page.getByRole('dialog');
    await expect(confirm).toContainText('Сохраните изменения перед выходом.');
    for (const width of [390, 1024, 1440]) {
      await page.setViewportSize({ width, height: 874 });
      const box = await confirm.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeCloseTo((width - box!.width) / 2, 1);
      await captureIdle(`exit-${width}`);
    }
    await page.setViewportSize({ width: 390, height: 400 });
    await page.evaluate(() => {
      document.documentElement.style.zoom = '2';
    });
    for (const label of ['Сохранить и выйти', 'Продолжить заполнение']) {
      const action = confirm.getByRole('button', { name: label, exact: true });
      await action.scrollIntoViewIfNeeded();
      const box = await action.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(390);
      await expect(action).toBeInViewport();
    }
    await page.keyboard.press('Escape');
    await expect(confirm).toHaveCount(0);
    await expect(about).toHaveValue('Авторская керамика');
  } finally {
    await context.close();
  }
});
