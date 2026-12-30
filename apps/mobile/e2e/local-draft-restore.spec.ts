import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import { createBuyerFixture } from './support/e2e-fixtures';
import { authenticatedPage } from './support/auth-session';
import { fillControl } from './support/fill-control';
import {
  uploadDraftPhoto,
  withCurrentWorkDraft,
} from './support/current-work-draft';

const titleInput = (page: Page) =>
  page.getByRole('textbox', { name: 'Название *', exact: true });

const draftKey = (accountId: string, scope: string, id: string) =>
  `bidplace:draft:${accountId}:${scope}:${id}`;

function localDraft(page: Page, key: string) {
  return page.evaluate(
    (name) => JSON.parse(localStorage.getItem(name) ?? 'null'),
    key,
  );
}

function trackCreates(context: BrowserContext) {
  const creates: string[] = [];
  context.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      new URL(request.url()).pathname === '/api/products'
    ) {
      creates.push(request.url());
    }
  });
  return creates;
}

/** A rejected request before reloading proves the visible text was not already on the server.
 * Hold the restored autosave until the reopened input and the unchanged server revision are checked. */
async function controlledSave(
  context: BrowserContext,
  path: string,
  method: 'PATCH' | 'PUT',
) {
  let reject = true;
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const restoredWrites: unknown[] = [];
  await context.route('**' + path, async (route) => {
    if (route.request().method() !== method) return route.fallback();
    if (reject)
      return route.fulfill({ status: 503, json: { message: 'Unavailable' } });
    restoredWrites.push(route.request().postDataJSON());
    await held;
    await route.continue();
  });
  const response = (page: Page, status: number) =>
    page.waitForResponse(
      (result) =>
        new URL(result.url()).pathname === path &&
        result.request().method() === method &&
        result.status() === status,
    );
  return {
    rejected: (page: Page) => response(page, 503),
    saved: (page: Page) =>
      page.waitForResponse(
        (result) =>
          new URL(result.url()).pathname === path &&
          result.request().method() === method &&
          result.ok(),
      ),
    beginRestore: () => {
      reject = false;
    },
    restoredWrites,
    release,
  };
}

test.describe('local draft restore in a real browser', () => {
  test.describe.configure({ timeout: 120_000 });

  test('restores an unfinished new seller application after reload', async ({
    browser,
  }) => {
    const { buyer } = await createBuyerFixture();
    const { context, page } = await authenticatedPage(browser, buyer);
    try {
      const profileCreates: string[] = [];
      page.on('request', (request) => {
        if (
          request.method() === 'POST' &&
          new URL(request.url()).pathname === '/api/seller/profile'
        ) {
          profileCreates.push(request.url());
        }
      });
      await page.goto('/profile');
      const photoChooser = page.waitForEvent('filechooser');
      await page
        .getByRole('button', { name: 'Загрузить фото', exact: true })
        .click();
      await (await photoChooser).setFiles('e2e/fixtures/profile-photo.png');
      await page
        .getByRole('button', { name: 'Установить фото', exact: true })
        .click();
      await page
        .getByRole('button', { name: 'Продолжить', exact: true })
        .click();
      await expect(page).toHaveURL(/step=1/);
      const name = page.getByRole('textbox', {
        name: 'Имя или название',
        exact: true,
      });
      await fillControl(name, 'Незавершённый автор');
      await expect
        .poll(() =>
          localDraft(page, draftKey(buyer.id, 'seller-application', 'new')),
        )
        .toMatchObject({
          base: null,
          values: { fullName: 'Незавершённый автор' },
        });
      expect(profileCreates).toEqual([]);
      await page.reload();
      await expect(name).toHaveValue('Незавершённый автор');
      // The immediate restore itself did not create an author on the server.
      expect(profileCreates).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('restores an edited Work field after reload and saves it once', async ({
    browser,
  }) => {
    await withCurrentWorkDraft(browser, async ({ page, id, userId, read }) => {
      const context = page.context();
      const title = 'Восстановленное название';
      const path = `/api/products/${id}`;
      const key = draftKey(userId, 'product-draft', id);
      const creates = trackCreates(context);
      const before = await read();
      const save = await controlledSave(context, path, 'PATCH');
      try {
        await page.goto(`/products/${id}`);
        await expect(titleInput(page)).toHaveValue(before.title!);
        const rejected = save.rejected(page);
        await fillControl(titleInput(page), title);
        await expect
          .poll(() => localDraft(page, key))
          .toMatchObject({ values: { title } });
        expect((await rejected).status()).toBe(503);
        await expect(titleInput(page)).toBeEditable();
        expect(await read()).toMatchObject({
          title: before.title,
          contentVersion: before.contentVersion,
        });

        save.beginRestore();
        const saved = save.saved(page);
        await page.reload();
        await expect(titleInput(page)).toHaveValue(title);
        await expect.poll(() => save.restoredWrites.length).toBe(1);
        expect(await read()).toMatchObject({
          title: before.title,
          contentVersion: before.contentVersion,
        });
        expect(save.restoredWrites).toEqual([
          expect.objectContaining({
            title,
            expectedVersion: before.contentVersion,
          }),
        ]);
        save.release();
        expect((await saved).ok()).toBe(true);
        await expect(
          page.getByText('Черновик сохранён', { exact: true }),
        ).toBeVisible();
        await expect.poll(() => localDraft(page, key)).toBeNull();
        expect(await read()).toMatchObject({
          title,
          contentVersion: before.contentVersion + 1,
        });
        await page.reload();
        await expect(titleInput(page)).toHaveValue(title);
        expect(save.restoredWrites).toHaveLength(1);
        expect(creates).toEqual([]);
      } finally {
        save.release();
      }
    });
  });

  test('restores unfinished story text after the tab closes and reopens', async ({
    browser,
  }) => {
    await withCurrentWorkDraft(browser, async ({ page, id, userId, read }) => {
      const context = page.context();
      const text = 'Незавершённая история работы.';
      const path = `/api/products/${id}/creation`;
      const key = draftKey(userId, 'product-story', id);
      const creates = trackCreates(context);
      await page.goto(`/products/${id}?flow=creation&step=2`);
      await uploadDraftPhoto(page, id);
      await expect(
        page.getByRole('img', { name: 'Фото 1', exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole('img', { name: 'Локальное превью фото', exact: true }),
      ).toHaveCount(0);
      const before = await read();
      expect(before.images).toHaveLength(1);
      expect(before.storyBlocks).toEqual([]);
      await page
        .getByRole('button', { name: 'Продолжить', exact: true })
        .click();
      await expect(page).toHaveURL(/step=3/);
      const save = await controlledSave(context, path, 'PUT');
      try {
        await page
          .getByRole('button', { name: 'Добавить текст', exact: true })
          .click();
        const rejected = save.rejected(page);
        await fillControl(
          page.getByRole('textbox', { name: 'Текст истории', exact: true }),
          text,
        );
        await expect
          .poll(() => localDraft(page, key))
          .toMatchObject({
            values: {
              blocks: [expect.objectContaining({ type: 'PARAGRAPH', text })],
            },
          });
        expect((await rejected).status()).toBe(503);
        await expect(
          page.getByRole('textbox', { name: 'Текст истории', exact: true }),
        ).toBeEditable();
        expect(await read()).toMatchObject({
          storyBlocks: [],
          contentVersion: before.contentVersion,
        });
        await page.close();

        save.beginRestore();
        const reopened = await context.newPage();
        const saved = save.saved(reopened);
        await reopened.goto(`/products/${id}?flow=creation&step=3`);
        await expect(
          reopened.getByRole('textbox', { name: 'Текст истории', exact: true }),
        ).toHaveValue(text);
        await expect.poll(() => save.restoredWrites.length).toBe(1);
        expect(await read()).toMatchObject({
          storyBlocks: [],
          contentVersion: before.contentVersion,
        });
        expect(save.restoredWrites).toEqual([
          expect.objectContaining({
            expectedVersion: before.contentVersion,
            blocks: [expect.objectContaining({ type: 'PARAGRAPH', text })],
          }),
        ]);
        save.release();
        expect((await saved).ok()).toBe(true);
        await expect(
          reopened.getByText('Черновик сохранён', { exact: true }),
        ).toBeVisible();
        await expect.poll(() => localDraft(reopened, key)).toBeNull();
        const current = await read();
        expect(current.storyBlocks).toEqual([
          expect.objectContaining({ type: 'PARAGRAPH', text }),
        ]);
        expect(current.contentVersion).toBe(before.contentVersion + 1);
        expect(current.images.map((image) => image.id)).toEqual(
          before.images.map((image) => image.id),
        );
        await reopened
          .getByRole('button', { name: 'Закончить', exact: true })
          .click();
        await expect(reopened).toHaveURL(/step=4/);
        await expect(reopened.getByText(text, { exact: true })).toBeVisible();
        expect(save.restoredWrites).toHaveLength(1);
        expect(creates).toEqual([]);
      } finally {
        save.release();
      }
    });
  });
});
