import { expect, test } from '@playwright/test';
import {
  withCurrentWorkDraft,
  uploadDraftPhoto,
} from './support/current-work-draft';

// Full create-once/autosave/submit/return/publish coverage lives in portfolio-wave2-live.
test('an author identifies optional work fields before typing and reopens the saved details', async ({
  browser,
}) => {
  await withCurrentWorkDraft(browser, async ({ page, id, read }) => {
    await page.goto('/products/' + id + '?flow=creation&step=1');
    const fields = [
      ['Описание работы', 'Оттиск на бумаге', 'story'],
      ['Происхождение', 'Из мастерской автора', 'provenance'],
      ['Условия передачи', 'Встреча в мастерской', 'deliveryInfo'],
      ['Материалы', 'Лён и бумага', 'materials'],
      ['Техники', 'Смешанная техника', 'technique'],
    ] as const;
    for (const [label, value] of fields) {
      const field = page.getByRole('textbox', { name: label, exact: true });
      // An accessible name alone does not tell a sighted author what to enter.
      await expect(field).toHaveAttribute('placeholder', label);
      await field.focus();
      await expect(page.getByText(label, { exact: true })).toBeVisible();
      await field.fill(value);
    }
    await expect
      .poll(async () => {
        const draft = await read();
        return fields.map(([, , key]) => draft[key]);
      })
      .toEqual(fields.map(([, value]) => value));
    await page.reload();
    for (const [label, value] of fields) {
      await expect(
        page.getByRole('textbox', { name: label, exact: true }),
      ).toHaveValue(value);
    }
    await page
      .getByRole('button', { name: 'Сохранить и продолжить', exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp('/products/' + id + '.*step=2'));
  });
});

test('browser Back retains dirty work on a failed save, retries the same draft, and leaves clean work without another write', async ({
  browser,
}) => {
  await withCurrentWorkDraft(browser, async ({ page, id, read }) => {
    const title = page.getByRole('textbox', {
      name: 'Название *',
      exact: true,
    });
    const path = '/api/products/' + id;
    const link = page.locator('a[href="/products/' + id + '"]');
    await page.goto('/cabinet');
    await link.click();
    await expect(title).toHaveValue('Работа для проверки');
    let writes = 0;
    let reject = true;
    await page.route('**' + path, (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      writes++;
      return reject
        ? route.fulfill({ status: 503, json: { message: 'Unavailable' } })
        : route.fallback();
    });
    const historyLength = await page.evaluate(() => history.length);
    const back = () => page.evaluate(() => history.back());
    const save = () =>
      page.waitForResponse(
        (r) =>
          r.request().method() === 'PATCH' &&
          new URL(r.url()).pathname === path,
      );
    await title.fill('Исправленное название');
    const failed = save();
    await back();
    expect((await failed).status()).toBe(503);
    await expect(page).toHaveURL(new RegExp('/products/' + id + '$'));
    await expect(title).toBeEditable();
    await expect(title).toHaveValue('Исправленное название');
    expect((await read()).title).toBe('Работа для проверки');
    expect(await page.evaluate(() => history.length)).toBe(historyLength);

    reject = false;
    const saved = save();
    await back();
    expect((await saved).ok()).toBe(true);
    await expect(page).toHaveURL(/\/cabinet$/);
    expect((await read()).title).toBe('Исправленное название');

    const before = writes;
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
    await page.evaluate(() => history.forward());
    await expect(title).toHaveValue('Исправленное название');
    await back();
    await expect(page).toHaveURL(/\/cabinet$/);
    expect(writes).toBe(before);
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
  });
});

test('photo grid keeps portrait geometry and reachable controls on phone, short and wide screens', async ({
  browser,
}) => {
  await withCurrentWorkDraft(browser, async ({ page, id }) => {
    await page.goto('/products/' + id + '?flow=creation&step=2');
    await uploadDraftPhoto(page, id);
    const image = page.getByRole('img', { name: 'Фото 1', exact: true });
    const add = page.getByRole('button', {
      name: 'Добавить изображения',
      exact: true,
    });
    const next = page.getByRole('button', { name: 'Продолжить', exact: true });
    for (const [width, height] of [
      [320, 640],
      [390, 824],
      [440, 480],
      [1024, 824],
      [1440, 824],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(image).toBeVisible();
      const bounds = await image.boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.width / bounds!.height).toBeCloseTo(0.75, 1);
      await expect(
        page.getByRole('button', { name: 'Редактировать фото 1' }),
      ).toBeEnabled();
      await expect(
        page.getByRole('button', { name: 'Удалить фото 1' }),
      ).toBeEnabled();
      await add.scrollIntoViewIfNeeded();
      await expect(next).toBeEnabled();
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        )
        .toBe(true);
    }
    await next.click();
    await expect(page).toHaveURL(/step=3/);
  });
});
