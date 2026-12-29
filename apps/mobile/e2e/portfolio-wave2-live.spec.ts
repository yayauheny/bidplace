import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type BrowserContext } from '@playwright/test';
import { assignAuthClientIp } from './support/auth-client-ip';
import { e2eApiBaseURL } from './support/e2e-env';
import {
  expectInvisibleTurnstile,
  installTurnstileFixture,
} from './support/turnstile-fixture';
import { localTestMailValue } from './support/task-mail';

test.use({
  trace: 'off',
  screenshot: 'off',
  video: 'off',
  actionTimeout: 12_000,
  navigationTimeout: 15_000,
});
test('current author and work: save, resume, return, publish and safely withdraw', async ({
  browser,
  page,
  context,
}) => {
  test.setTimeout(180_000);
  await assignAuthClientIp(context);
  await installTurnstileFixture(page);
  const nonce = randomUUID().slice(0, 8),
    email = `w2-${nonce}@bidplace.test`,
    slug = `w2-${nonce}`,
    title = `Авторская работа ${nonce}`;
  const password = 'Synthetic-portfolio-2026!';
  const button = (target: Page, name: string) =>
    target.getByRole('button', { name, exact: true });
  const directSessions = new Map<BrowserContext, string>();
  const headersFor = (target: BrowserContext): Record<string, string> => {
    const binding = directSessions.get(target);
    return binding ? { 'x-bidplace-session': binding } : {};
  };
  const request = (target: BrowserContext, path: string) =>
    target.request.get(`${e2eApiBaseURL}${path}`, {
      headers: path === '/api/auth/me' ? {} : headersFor(target),
    });
  const bindDirectSession = async (target: BrowserContext) => {
    const me = await request(target, '/api/auth/me');
    expect(me.status()).toBe(200);
    const binding = me.headers()['x-bidplace-session'];
    expect(binding).toBeTruthy();
    directSessions.set(target, binding!);
  };
  // The isolated portfolio harness disables its periodic timer. Exercise the real
  // private tick route, not a mock or wall-clock race, before checking publication.
  const publishPendingMedia = async (target: BrowserContext) => {
    const response = await target.request.post(
      `${e2eApiBaseURL}/api/internal/tick`,
      {
        headers: { 'X-Internal-Tick': 'synthetic-internal-tick-test-key-32' },
      },
    );
    expect(response.status()).toBe(200);
    const result = await response.json();
    expect(result.skipped).toBe(false);
    expect(result.jobs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'media',
          processed: expect.any(Number),
          failed: false,
        }),
      ]),
    );
    expect(
      result.jobs.every((job: { failed: boolean }) => job.failed === false),
    ).toBe(true);
    expect(
      result.jobs.find((job: { name: string }) => job.name === 'media')
        .processed,
    ).toBeGreaterThan(0);
  };
  const success = async (
    target: Page,
    path: string,
    action: () => Promise<unknown>,
    method = 'POST',
  ) => {
    const response = target.waitForResponse(
      (item) =>
        new URL(item.url()).pathname === path &&
        item.request().method() === method,
    );
    await action();
    const result = await response;
    expect(result.ok(), `${method} ${path}: ${result.status()}`).toBeTruthy();
    return result;
  };
  const upload = async (
    target: Page,
    trigger: string,
    confirm: string,
    file:
      | string
      | {
          name: string;
          mimeType: string;
          buffer: Buffer;
        } = 'e2e/fixtures/profile-photo.png',
  ) => {
    const picker = target.waitForEvent('filechooser', { timeout: 12_000 });
    await button(target, trigger).click();
    await (await picker).setFiles(file);
    await button(target, confirm).click();
  };
  await test.step('Register an actual verified account', async () => {
    await page.goto('/register');
    await page
      .getByRole('textbox', { name: 'Электронная почта', exact: true })
      .fill(email);
    const consent = page.getByRole('checkbox', { name: /принимаю/ });
    await expect(consent).toBeEnabled();
    await consent.check();
    await button(page, 'Дальше').click();
    await page.getByLabel('Никнейм', { exact: true }).fill(slug);
    await button(page, 'Дальше').click();
    await page.getByLabel('Введите пароль', { exact: true }).fill(password);
    await page.getByLabel('Подтвердите пароль', { exact: true }).fill(password);
    await expectInvisibleTurnstile(page);
    await success(page, '/api/auth/register/email/request', () =>
      button(page, 'Дальше').click(),
    );
    await page
      .getByLabel('Код из письма')
      .fill(await localTestMailValue(email, 'code'));
    await success(page, '/api/auth/register', () =>
      button(page, 'Подтвердить и зарегистрироваться').click(),
    );
    await expect(page).toHaveURL(/\/$/);
    await bindDirectSession(context);
  });
  let authorId = '';
  await test.step('Save author profile and private avatar, resume and submit', async () => {
    await page.goto('/profile');
    await upload(page, 'Загрузить фото', 'Установить фото');
    await button(page, 'Продолжить').click();
    await page
      .getByRole('textbox', { name: 'Имя или название', exact: true })
      .fill(`Автор ${nonce}`);
    await expect(
      page.getByRole('textbox', { name: 'Никнейм', exact: true }),
    ).toHaveValue(slug);
    await button(page, 'Страна').click();
    await page.getByRole('radio', { name: 'Беларусь', exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Город', exact: true })
      .fill('Минск');
    await button(page, 'Продолжить').click();
    await expect(page).toHaveURL(/step=2/);
    const profile = await request(context, '/api/seller/profile');
    expect(profile.ok()).toBeTruthy();
    const { sellerProfile } = await profile.json();
    authorId = sellerProfile.id;
    expect(sellerProfile.avatar.id).toBeTruthy();
    await page.reload();
    await expect(page).toHaveURL(/step=2/);
    await button(page, 'Продолжить').click();
    const authorAutosave = page.waitForResponse(
      (item) =>
        new URL(item.url()).pathname === '/api/seller/profile' &&
        item.request().method() === 'PATCH',
    );
    await page
      .getByRole('textbox', { name: /Коротко о себе/ })
      .fill('Проверенная авторская практика');
    await page.getByRole('textbox', { name: /Направление/ }).fill('Живопись');
    expect((await authorAutosave).ok()).toBeTruthy();
    await expect(
      page.getByText('Черновик сохранён', { exact: true }),
    ).toBeVisible();
    const idleProfile = (
      await (await request(context, '/api/seller/profile')).json()
    ).sellerProfile;
    expect(idleProfile).toMatchObject({
      status: 'DRAFT',
      biography: 'Проверенная авторская практика',
      discipline: 'Живопись',
    });
    await success(page, '/api/author/application/submit', () =>
      button(page, 'Сохранить и завершить').click(),
    );
    await expect(page.getByText('На модерации', { exact: true })).toBeVisible();
  });
  const moderator = await browser.newContext();
  const admin = await moderator.newPage();
  await assignAuthClientIp(moderator);
  await installTurnstileFixture(admin);
  const visitor = await browser.newContext();
  const guest = await visitor.newPage();
  try {
    await test.step('Moderator approves the exact author version', async () => {
      await admin.goto('/');
      await expect(admin.getByTestId('home-scroll')).toBeVisible();
      await admin.goto('/login?redirectTo=%2Faccount%2Fsettings');
      await admin
        .getByRole('textbox', { name: 'Электронная почта', exact: true })
        .fill('moderator@bidplace.test');
      await admin
        .getByLabel('Пароль', { exact: true })
        .fill('synthetic-portfolio-moderator-2030');
      await expectInvisibleTurnstile(admin);
      await success(admin, '/api/auth/login', () =>
        button(admin, 'Войти').click(),
      );
      await expect
        .poll(async () => (await request(moderator, '/api/auth/me')).status())
        .toBe(200);
      await bindDirectSession(moderator);
      const directAuthor = await request(
        moderator,
        `/api/admin/seller-profiles/${authorId}`,
      );
      expect(directAuthor.status()).toBe(200);
      await admin.goto(`/admin/authors/${authorId}`);
      await expect(button(admin, 'Одобрить'))
        .toBeVisible({ timeout: 8_000 })
        .catch(async (cause) => {
          console.log(
            'Moderator UI diagnostic:',
            new URL(admin.url()).pathname,
            (await admin.locator('body').innerText())
              .replace(/[^\s]+@[^\s]+/g, '[email]')
              .slice(0, 600),
          );
          throw cause;
        });
      await button(admin, 'Одобрить').click();
      await success(
        admin,
        `/api/admin/seller-profiles/${authorId}/status`,
        () =>
          admin
            .getByRole('dialog')
            .getByRole('button', { name: 'Одобрить', exact: true })
            .click(),
        'PATCH',
      );
      await expect
        .poll(async () => {
          const result = await request(context, '/api/seller/profile');
          return (await result.json()).sellerProfile.status;
        })
        .toBe('APPROVED');
      expect((await request(visitor, `/api/authors/${slug}`)).status()).toBe(
        404,
      );
      await publishPendingMedia(visitor);
      expect((await request(visitor, `/api/authors/${slug}`)).status()).toBe(
        200,
      );
    });
    let workId = '',
      publicId = '',
      assetId = '',
      categoryName = '';
    await test.step('Create a work, upload a private photo, add an ordered story using its gallery image', async () => {
      await page.goto('/products/new');
      const categories = await request(context, '/api/categories');
      const category = (await categories.json()).categories[0];
      categoryName = category.name;
      let creates = 0;
      const countCreate = (req: import('@playwright/test').Request) => {
        if (
          new URL(req.url()).pathname === '/api/products' &&
          req.method() === 'POST'
        )
          creates += 1;
      };
      page.on('request', countCreate);
      const autoCreate = page.waitForResponse(
        (item) =>
          new URL(item.url()).pathname === '/api/products' &&
          item.request().method() === 'POST',
      );
      const titleBox = page.getByRole('textbox', { name: /Название/ });
      await page
        .getByRole('textbox', { name: 'Уникальность или тираж', exact: true })
        .fill('Единственный экземпляр');
      await button(page, category.name).click();
      await titleBox.fill(title);
      await titleBox.focus();
      const originalInput = await titleBox.elementHandle();
      const draft = await autoCreate;
      expect(draft.ok()).toBeTruthy();
      const { product } = await draft.json();
      workId = product.id;
      publicId = product.publicId;
      expect(product.title).toBe(title);
      await expect(page).toHaveURL(
        new RegExp(`/products/new.*draftId=${workId}`),
      );
      await expect(titleBox).toHaveValue(title);
      await expect(titleBox).toBeFocused();
      expect(
        await originalInput?.evaluate(
          (input) => input.isConnected && document.activeElement === input,
        ),
      ).toBe(true);
      await page.reload();
      await expect(page).toHaveURL(
        new RegExp(`/products/new.*draftId=${workId}`),
      );
      await expect(titleBox).toHaveValue(title);
      await button(page, 'Сохранить и продолжить').click();
      await expect(page).toHaveURL(new RegExp(`/products/${workId}.*step=2`));
      expect(creates).toBe(1);
      page.off('request', countCreate);
      const png = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 3000;
        canvas.height = 2000;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#f6eee1';
        ctx.fillRect(0, 0, 3000, 2000);
        ctx.fillStyle = '#386cbd';
        ctx.fillRect(900, 400, 1200, 1200);
        return canvas.toDataURL('image/png').split(',')[1]!;
      });
      await upload(page, 'Добавить изображения', 'Готово', {
        name: 'large-work.png',
        mimeType: 'image/png',
        buffer: Buffer.from(png, 'base64'),
      });
      await expect(
        page.getByRole('img', { name: 'Фото 1', exact: true }),
      ).toBeVisible();
      const work = await request(context, `/api/seller/products/${workId}`);
      const firstAsset = (await work.json()).product.images[0];
      expect(firstAsset).toMatchObject({ width: 3000, height: 2000 });
      const previousAssetId = firstAsset.id;
      await button(page, 'Редактировать фото 1').click();
      await expect(
        page.getByText('Настроить фото', { exact: true }),
      ).toBeVisible();
      await page.getByRole('tab', { name: 'Кадрировать', exact: true }).click();
      const crop = page.getByRole('group', { name: /^Кадрирование:/ });
      await crop.focus();
      await page.keyboard.press('Alt+ArrowLeft');
      const replaced = await success(
        page,
        `/api/author/works/${workId}/images`,
        () => button(page, 'Готово').click(),
      );
      const replacement = (await replaced.json()).asset;
      expect(replacement.id).not.toBe(previousAssetId);
      expect(replacement.width).toBeGreaterThan(640);
      expect(replacement.height).toBeGreaterThan(640);
      await expect
        .poll(async () => {
          const current = (
            await (
              await request(context, `/api/seller/products/${workId}`)
            ).json()
          ).product;
          return current.images.map((image: { id: string }) => image.id);
        })
        .toEqual([replacement.id]);
      await expect(
        page.getByRole('img', { name: 'Фото 1', exact: true }),
      ).toBeVisible();
      assetId = replacement.id;
      expect((await request(visitor, `/api/images/${assetId}`)).status()).toBe(
        404,
      );
      expect(
        (await request(visitor, `/api/images/${assetId}?source=true`)).status(),
      ).toBe(404);
      await button(page, 'Продолжить').click();
      await page
        .getByPlaceholder('Начните писать здесь')
        .fill('История создания этой работы');
      await button(page, 'Добавить изображение').click();
      await button(page, 'Использовать это фото').click();
      await button(page, 'Закончить').click();
      await expect(
        page.getByText('Проверка перед модерацией', { exact: true }),
      ).toBeVisible();
      await page.reload();
      await expect(
        page.getByText('История создания этой работы', { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole('img', { name: 'Фото 1', exact: true }),
      ).toBeVisible();
      await button(page, 'Закрыть').click();
      await expect(page).toHaveURL(/\/cabinet/);
      await page.goto(`/products/${workId}?flow=creation&step=1`);
      const localText = `Несохранённый текст ${nonce}`;
      const before = (
        await (await request(context, `/api/seller/products/${workId}`)).json()
      ).product;
      let releaseAutosave!: () => void;
      const held = new Promise<void>((resolve) => {
        releaseAutosave = resolve;
      });
      const patchUrl = `**/api/products/${workId}`;
      // Delay only the real browser autosave transport; the actual competing writes both reach PostgreSQL.
      await page.route(patchUrl, async (route) => {
        if (route.request().method() === 'PATCH') {
          await held;
        }
        await route.continue();
      });
      const observed = page.waitForRequest(
        (item) =>
          new URL(item.url()).pathname === `/api/products/${workId}` &&
          item.method() === 'PATCH',
        { timeout: 12_000 },
      );
      const staleResponse = page.waitForResponse(
        (item) =>
          new URL(item.url()).pathname === `/api/products/${workId}` &&
          item.request().method() === 'PATCH',
      );
      await page.getByRole('textbox', { name: /Название/ }).fill(localText);
      await page.waitForFunction(
        ({ id, text }) =>
          Object.keys(localStorage).some(
            (key) =>
              key.endsWith(`:product-draft:${id}`) &&
              localStorage.getItem(key)?.includes(text),
          ),
        { id: workId, text: localText },
      );
      try {
        await observed;
        const concurrent = await context.request.patch(
          `${e2eApiBaseURL}/api/products/${workId}`,
          {
            headers: {
              Origin: new URL(page.url()).origin,
              'X-Bidplace-Request': '1',
              ...headersFor(context),
            },
            data: {
              expectedVersion: before.contentVersion,
              story: 'Изменено в другой сессии',
            },
          },
        );
        expect(
          concurrent.ok(),
          `Concurrent edit: ${concurrent.status()}`,
        ).toBeTruthy();
      } finally {
        releaseAutosave();
      }
      expect((await staleResponse).status()).toBe(409);
      await page.unroute(patchUrl);
      await expect(page.getByRole('textbox', { name: /Название/ })).toHaveValue(
        localText,
      );
      await page.reload();
      await expect(page.getByRole('textbox', { name: /Название/ })).toHaveValue(
        title,
      );
      await expect(page.getByText(localText, { exact: false })).toBeVisible();
      expect(
        (
          await (
            await request(context, `/api/seller/products/${workId}`)
          ).json()
        ).product.title,
      ).toBe(title);
      await button(page, 'Удалить сохранённую копию текста').click();
      await page.goto(`/products/${workId}?flow=creation&step=4`);
      await expect(
        page.getByText('История создания этой работы', { exact: true }),
      ).toBeVisible();
      await success(page, `/api/products/${workId}/submit`, () =>
        button(page, 'Отправить на модерацию').click(),
      );
    });
    await test.step('Only a moderator can find the pending work; a decision survives a mobile-to-desktop resize', async () => {
      await page.goto(`/products/${workId}?flow=creation&step=1`);
      await expect(
        page.getByText('Статус предмета', { exact: true }),
      ).toBeVisible();
      await expect(button(page, 'Обновить')).toBeVisible();
      await expect(button(page, 'Отправить на модерацию')).toHaveCount(0);
      await expect(button(page, '1. О работе')).toHaveCount(0);
      // Navigation exercises the real queue, not a pre-computed detail URL.
      const detailPath = `/api/admin/products/${workId}`;
      expect([401, 403]).toContain(
        (await request(visitor, detailPath)).status(),
      );
      expect((await request(context, detailPath)).status()).toBe(403);
      await admin.setViewportSize({ width: 390, height: 844 });
      await admin.goto(
        '/admin?section=works&filter=PENDING_REVIEW&q=' +
          encodeURIComponent(title),
      );
      await expect(
        admin.getByRole('textbox', { name: 'Поиск в очереди' }),
      ).toHaveValue(title);
      const review = admin.getByRole('link', {
        name: `Проверить: ${title}`,
        exact: true,
      });
      await expect(review).toBeVisible();
      await expect
        .poll(() =>
          admin.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        )
        .toBe(true);
      await review.click();
      await expect(admin).toHaveURL(new RegExp('/admin/products/' + workId));
      const detail = admin.getByTestId('form-page');
      const photo = detail
        .getByRole('img', { name: 'Фото работы', exact: true })
        .first();
      await expect(photo).toBeVisible();
      await expect
        .poll(() =>
          photo.evaluate((node) => {
            const img =
              node instanceof HTMLImageElement
                ? node
                : node.querySelector('img');
            return !!img && img.complete && img.naturalWidth > 0;
          }),
        )
        .toBe(true);
      await expect(
        detail.getByText(categoryName, { exact: true }),
      ).toBeVisible();
      await expect(
        detail.getByText(`Автор ${nonce} · @${slug}`, { exact: true }),
      ).toBeVisible();
      await detail
        .getByRole('button', { name: 'Вернуть на исправление', exact: true })
        .click();
      await admin
        .getByRole('dialog')
        .getByRole('textbox', { name: /Причина решения/ })
        .fill('Уточните описание');
      await admin.setViewportSize({ width: 1024, height: 768 });
      await expect(
        admin
          .getByRole('dialog')
          .getByRole('textbox', { name: /Причина решения/ }),
      ).toHaveValue('Уточните описание');
    });
    await test.step('Return for correction, retain ID, media and story, then approve', async () => {
      await success(
        admin,
        `/api/admin/products/${workId}/status`,
        () =>
          admin
            .getByRole('dialog')
            .getByRole('button', {
              name: 'Вернуть на исправление',
              exact: true,
            })
            .click(),
        'PATCH',
      );
      await page.goto(`/products/${workId}`);
      await expect(
        page.getByText('Уточните описание', { exact: true }),
      ).toBeVisible();
      await expect(page.getByRole('textbox', { name: /Название/ })).toHaveValue(
        title,
      );
      await page
        .getByRole('textbox', { name: 'Описание работы', exact: true })
        .fill('Уточнённое описание');
      await button(page, 'Сохранить и продолжить').click();
      await expect(
        page.getByRole('img', { name: 'Фото 1', exact: true }),
      ).toBeVisible();
      await button(page, 'Продолжить').click();
      await expect(page.getByPlaceholder('Начните писать здесь')).toHaveValue(
        'История создания этой работы',
      );
      await button(page, 'Закончить').click();
      await success(page, `/api/products/${workId}/submit`, () =>
        button(page, 'Отправить на модерацию').click(),
      );
      await admin.goto(`/admin/products/${workId}`);
      await button(admin, 'Одобрить').click();
      await success(
        admin,
        `/api/admin/products/${workId}/status`,
        () =>
          admin
            .getByRole('dialog')
            .getByRole('button', { name: 'Одобрить', exact: true })
            .click(),
        'PATCH',
      );
      expect((await request(visitor, `/api/works/${publicId}`)).status()).toBe(
        404,
      );
      await publishPendingMedia(visitor);
      expect((await request(visitor, `/api/works/${publicId}`)).status()).toBe(
        200,
      );
    });
    await test.step('Guest sees approved work, history and author; withdrawal immediately denies direct reads', async () => {
      await guest.goto(`/works/${publicId}`);
      await expect(
        guest.getByRole('heading', { name: title, exact: true }),
      ).toBeVisible();
      await expect(
        guest.getByText('История создания этой работы', { exact: true }),
      ).toBeVisible();
      await expect(guest.getByTestId('work-history-image')).toBeVisible();
      await guest.goto(`/authors/${slug}`);
      await expect(
        guest
          .getByTestId('author-header')
          .getByText(`Автор ${nonce}`, { exact: true }),
      ).toBeVisible();
      await guest.goto(
        `/explore?section=works&search=1&q=${encodeURIComponent(title)}`,
      );
      await expect(
        guest
          .getByText(title, { exact: true })
          .filter({ visible: true })
          .first(),
      ).toBeVisible();
      const authorSearch = guest.waitForResponse((item) => {
        const url = new URL(item.url());
        return (
          url.pathname === '/api/authors' && url.searchParams.get('q') === title
        );
      });
      await guest.getByRole('tab', { name: 'Авторы', exact: true }).click();
      expect((await authorSearch).ok()).toBeTruthy();
      await expect(guest.getByTestId('explore-query')).toHaveValue(title);
      await guest.getByRole('tab', { name: 'Работы', exact: true }).click();
      await expect(guest.getByTestId('explore-query')).toHaveValue(title);
      const publicWork = await request(visitor, `/api/works/${publicId}`);
      const publicPreview = (await publicWork.json()).work.images[0].previewUrl;
      expect((await request(visitor, publicPreview)).status()).toBe(200);
      expect(
        (await request(visitor, `/api/images/${assetId}?source=true`)).status(),
      ).toBe(404);
      await page.goto(`/authors/${slug}`);
      await button(page, `Скрыть работу ${title}`).click();
      await expect(page.getByRole('dialog')).toHaveText(new RegExp(title));
      await success(page, `/api/products/${workId}/hide`, () =>
        page
          .getByRole('dialog')
          .getByRole('button', { name: 'Скрыть', exact: true })
          .click(),
      );
      await guest.goto(`/works/${publicId}`);
      await expect(
        guest.getByText('Работа не найдена', { exact: true }),
      ).toBeVisible();
      expect(
        (await request(visitor, `/api/seller/products/${workId}`)).status(),
      ).toBe(401);
      expect((await request(visitor, publicPreview)).status()).toBe(404);
      await guest.goto(`/explore?section=works&q=${encodeURIComponent(title)}`);
      await expect(guest.getByText(title, { exact: true })).not.toBeVisible();
      await admin.goto('/admin?section=users');
      await admin
        .getByRole('textbox', { name: 'Email пользователя', exact: true })
        .fill(email);
      await button(admin, 'Найти').click();
      await admin
        .getByRole('textbox', { name: /Причина действия/ })
        .fill('Проверка блокировки');
      await button(admin, 'Заблокировать').click();
      const authorSession = await request(context, '/api/auth/me');
      const { user } = await authorSession.json();
      await success(
        admin,
        `/api/admin/users/${user.id}/status`,
        () =>
          admin
            .getByRole('dialog')
            .getByRole('button', { name: 'Подтвердить', exact: true })
            .click(),
        'PATCH',
      );
      await guest.goto(`/authors/${slug}`);
      await expect(
        guest.getByText('Автор не найден', { exact: true }),
      ).toBeVisible();
      expect((await request(context, '/api/auth/me')).status()).toBe(401);
    });
  } finally {
    await moderator.close();
    await visitor.close();
  }
});
