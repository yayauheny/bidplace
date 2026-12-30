import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
  SESSION_BINDING_HEADER,
  productResponseSchema,
} from '@bidplace/contracts';

import { createSellerFixture } from './support/e2e-fixtures';
import { authenticatedPage } from './support/auth-session';
import { uploadDraftPhoto } from './support/current-work-draft';
import { fillControl } from './support/fill-control';
import { e2eApiBaseURL } from './support/e2e-env';

const titleInput = (page: Page) =>
  page.getByRole('textbox', { name: 'Название *', exact: true });
const back = (page: Page) => page.evaluate(() => history.back());
const forward = (page: Page) => page.evaluate(() => history.forward());
const historyLength = (page: Page) => page.evaluate(() => history.length);
const workPath = (id: string) => '/api/products/' + id;
const waitForPatch = (page: Page, id: string) =>
  page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === workPath(id) &&
      response.request().method() === 'PATCH',
  );

async function expectCabinet(page: Page) {
  await expect(page).toHaveURL(/\/cabinet$/);
  await expect(page.getByText('Кабинет автора', { exact: true })).toBeVisible();
}

async function createEditableProduct(
  page: Page,
  context: BrowserContext,
  title: string,
) {
  await page.goto('/products/new');
  await page.getByRole('button', { name: 'E2E art', exact: true }).click();
  const created = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/products' &&
      response.request().method() === 'POST',
  );
  await fillControl(titleInput(page), title);
  await fillControl(
    page.getByRole('textbox', { name: /Уникальность или тираж/ }),
    'One',
  );
  await page
    .getByRole('button', { name: 'Сохранить и продолжить', exact: true })
    .click();
  const response = await created;
  expect(response.status()).toBe(201);
  const {
    product: { id },
  } = productResponseSchema.parse(await response.json());
  await expect(page).toHaveURL(new RegExp(`/products/${id}.*step=2`));

  const me = await context.request.get(`${e2eApiBaseURL}/api/auth/me`);
  expect(me.ok()).toBe(true);
  const binding = me.headers()[SESSION_BINDING_HEADER];
  expect(binding).toBeTruthy();
  const read = async () => {
    const result = await context.request.get(
      `${e2eApiBaseURL}/api/seller/products/${id}`,
      {
        headers: { [SESSION_BINDING_HEADER]: binding! },
      },
    );
    expect(result.ok()).toBe(true);
    return productResponseSchema.parse(await result.json()).product;
  };
  expect((await read()).title).toBe(title);

  // Keep a distinguishable previous entry, then enter the editor through the
  // real cabinet link so Back exercises same-document router history.
  await page.goto('/profile');
  await expect(page.getByText('Профиль автора', { exact: true })).toBeVisible();
  await page.goto('/cabinet');
  await expectCabinet(page);
  await page.locator(`a[href="/products/${id}"]`).click();
  await expect(titleInput(page)).toHaveValue(title);
  return { id, read };
}

test.describe('draft browser history lifecycle', () => {
  test.describe.configure({ timeout: 120_000 });

  test('edit → ordinary save → one Back reaches the previous screen', async ({
    browser,
  }) => {
    const { seller } = await createSellerFixture();
    const { context, page } = await authenticatedPage(browser, seller);
    try {
      const { id, read } = await createEditableProduct(
        page,
        context,
        'Sentinel chain 1',
      );
      const length = await historyLength(page);
      const saved = waitForPatch(page, id);
      await fillControl(titleInput(page), 'Sentinel chain 1 edited');
      await page
        .getByRole('button', { name: 'Сохранить и продолжить', exact: true })
        .click();
      expect((await saved).ok()).toBe(true);
      await expect(page).toHaveURL(/step=2/);
      expect((await read()).title).toBe('Sentinel chain 1 edited');
      await back(page);
      await expectCabinet(page);
      expect(await historyLength(page)).toBe(length);
    } finally {
      await context.close();
    }
  });

  test('edit → revert to original → one Back reaches the previous screen', async ({
    browser,
  }) => {
    const { seller } = await createSellerFixture();
    const { context, page } = await authenticatedPage(browser, seller);
    try {
      const { id, read } = await createEditableProduct(
        page,
        context,
        'Sentinel chain 2',
      );
      const length = await historyLength(page);
      let writes = 0;
      page.on('request', (request) => {
        if (
          new URL(request.url()).pathname === workPath(id) &&
          request.method() === 'PATCH'
        )
          writes++;
      });
      await fillControl(titleInput(page), 'Sentinel chain 2 edited');
      await fillControl(titleInput(page), 'Sentinel chain 2');
      await back(page);
      await expectCabinet(page);
      expect((await read()).title).toBe('Sentinel chain 2');
      expect(writes).toBe(0);
      expect(await historyLength(page)).toBe(length);
    } finally {
      await context.close();
    }
  });

  test('repeated dirty toggles leave no extra Back or Forward entries', async ({
    browser,
  }) => {
    const { seller } = await createSellerFixture();
    const { context, page } = await authenticatedPage(browser, seller);
    try {
      const { id, read } = await createEditableProduct(
        page,
        context,
        'Sentinel chain 3',
      );
      const length = await historyLength(page);
      let writes = 0;
      page.on('request', (request) => {
        if (
          new URL(request.url()).pathname === workPath(id) &&
          request.method() === 'PATCH'
        )
          writes++;
      });
      for (let round = 0; round < 3; round += 1) {
        const title = `Sentinel chain 3 r${round}`;
        const saved = waitForPatch(page, id);
        await fillControl(titleInput(page), title);
        expect((await saved).ok()).toBe(true);
        await expect(
          page.getByText('Черновик сохранён', { exact: true }),
        ).toBeVisible();
        expect((await read()).title).toBe(title);
        expect(await historyLength(page)).toBe(length);
      }
      await back(page);
      await expectCabinet(page);
      await forward(page);
      await expect(titleInput(page)).toHaveValue('Sentinel chain 3 r2');
      expect(writes).toBe(3);
      expect(await historyLength(page)).toBe(length);
    } finally {
      await context.close();
    }
  });

  test('second Back during a held persist save is not a skipped screen', async ({
    browser,
  }) => {
    const { seller } = await createSellerFixture();
    const { context, page } = await authenticatedPage(browser, seller);
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      const { id, read } = await createEditableProduct(
        page,
        context,
        'Sentinel chain 4',
      );
      const length = await historyLength(page);
      let writes = 0;
      await page.route('**' + workPath(id), async (route) => {
        if (route.request().method() !== 'PATCH') return route.fallback();
        writes++;
        await held;
        await route.continue();
      });
      const pending = page.waitForRequest(
        (request) =>
          new URL(request.url()).pathname === workPath(id) &&
          request.method() === 'PATCH',
      );
      await fillControl(titleInput(page), 'Sentinel chain 4 edited');
      expect(writes).toBe(0);
      await back(page);
      await pending;
      await expect(titleInput(page)).not.toBeEditable();
      expect((await read()).title).toBe('Sentinel chain 4');

      // Observe a real browser traversal and its restoration while the PATCH
      // remains held, not a removed private sentinel property or a sleep.
      const editorPath = `/products/${id}`;
      const visits: string[] = [];
      page.on('framenavigated', (frame) => {
        if (frame === page.mainFrame())
          visits.push(new URL(frame.url()).pathname);
      });
      await back(page);
      await expect.poll(() => visits).toContain('/cabinet');
      await expect.poll(() => visits.at(-1)).toBe(editorPath);
      expect(visits).not.toContain('/profile');
      await expect(titleInput(page)).toHaveValue('Sentinel chain 4 edited');
      await expect(titleInput(page)).not.toBeEditable();
      expect(writes).toBe(1);
      const saved = waitForPatch(page, id);
      release();
      expect((await saved).ok()).toBe(true);
      await expectCabinet(page);
      expect((await read()).title).toBe('Sentinel chain 4 edited');
      expect(await historyLength(page)).toBe(length);
      await forward(page);
      await expect(titleInput(page)).toHaveValue('Sentinel chain 4 edited');
      expect(writes).toBe(1);
      await back(page);
      await expectCabinet(page);
      await back(page);
      await expect(page).toHaveURL(/\/profile$/);
    } finally {
      release();
      await context.close();
    }
  });

  test('story edit → story save → one Back reaches the previous screen', async ({
    browser,
  }) => {
    const { seller } = await createSellerFixture();
    const { context, page } = await authenticatedPage(browser, seller);
    try {
      const { id, read } = await createEditableProduct(
        page,
        context,
        'Sentinel chain 6',
      );
      const length = await historyLength(page);
      await page
        .getByRole('button', { name: '2. Изображения', exact: true })
        .click();
      await expect(page).toHaveURL(/step=2/);
      await uploadDraftPhoto(page, id);
      await expect(
        page.getByRole('img', { name: 'Фото 1', exact: true }),
      ).toBeVisible();
      expect((await read()).images).toHaveLength(1);
      await page
        .getByRole('button', { name: 'Продолжить', exact: true })
        .click();
      await expect(page).toHaveURL(/step=3/);
      await page
        .getByRole('button', { name: 'Добавить текст', exact: true })
        .click();
      const storySave = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === workPath(id) + '/creation' &&
          response.request().method() === 'PUT',
      );
      const text = 'История для sentinel.';
      await fillControl(
        page.getByRole('textbox', { name: 'Текст истории', exact: true }),
        text,
      );
      await page
        .getByRole('button', { name: 'Закончить', exact: true })
        .click();
      expect((await storySave).ok()).toBe(true);
      await expect(page).toHaveURL(/step=4/);
      expect((await read()).storyBlocks).toEqual([
        expect.objectContaining({ type: 'PARAGRAPH', text }),
      ]);
      // Wizard query steps replace the editor history entry rather than adding
      // duplicate history entries. Back returns to the actual cabinet link.
      await back(page);
      await expectCabinet(page);
      expect(await historyLength(page)).toBe(length);
      await forward(page);
      await expect(page).toHaveURL(/step=4/);
      await expect(page.getByText(text, { exact: true })).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test('a dirty draft keeps its input when a full-document Back is cancelled', async ({
    browser,
  }) => {
    const { seller } = await createSellerFixture();
    const { context, page } = await authenticatedPage(browser, seller);
    try {
      const { id, read } = await createEditableProduct(
        page,
        context,
        'Full-document draft',
      );
      await page.goto('/cabinet');
      // Deliberately open a different document instead of the SPA link.
      await page.goto(`/products/${id}`);
      await expect(titleInput(page)).toHaveValue('Full-document draft');
      await page.route('**' + workPath(id), (route) =>
        route.request().method() === 'PATCH' ? route.abort() : route.fallback(),
      );
      await titleInput(page).click();
      await fillControl(titleInput(page), 'Keep this text');
      const dialog = page.waitForEvent('dialog');
      await back(page);
      const confirm = await dialog;
      expect(confirm.type()).toBe('beforeunload');
      await confirm.dismiss();
      await expect(page).toHaveURL(new RegExp(`/products/${id}(?:\\?|$)`));
      await expect(titleInput(page)).toHaveValue('Keep this text');
      expect((await read()).title).toBe('Full-document draft');
    } finally {
      await context.close();
    }
  });

  test('failed persist save keeps the draft on screen', async ({ browser }) => {
    const { seller } = await createSellerFixture();
    const { context, page } = await authenticatedPage(browser, seller);
    try {
      const { id, read } = await createEditableProduct(
        page,
        context,
        'Sentinel chain 5',
      );
      const length = await historyLength(page);
      await page.route('**' + workPath(id), (route) =>
        route.request().method() === 'PATCH' ? route.abort() : route.fallback(),
      );
      const failed = page.waitForEvent('requestfailed', {
        predicate: (request) =>
          new URL(request.url()).pathname === workPath(id) &&
          request.method() === 'PATCH',
      });
      await fillControl(titleInput(page), 'Sentinel chain 5 edited');
      await back(page);
      await failed;
      await expect(page).toHaveURL(new RegExp(`/products/${id}(?:\\?|$)`));
      await expect(
        page.getByText('Проверьте соединение и попробуйте ещё раз.', {
          exact: true,
        }),
      ).toBeVisible();
      await expect(titleInput(page)).toBeEditable();
      await expect(titleInput(page)).toHaveValue('Sentinel chain 5 edited');
      expect((await read()).title).toBe('Sentinel chain 5');
      expect(await historyLength(page)).toBe(length);
    } finally {
      await context.close();
    }
  });
});
