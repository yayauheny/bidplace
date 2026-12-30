import { randomUUID } from 'node:crypto';
import {
  expect,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type FileChooser,
  type Page,
} from '@playwright/test';
import { productResponseSchema, type Product } from '@bidplace/contracts';
import { authenticatedPage } from './auth-session';
import { e2eApiBaseURL } from './e2e-env';
import { createSellerFixture } from './e2e-fixtures';

/** Bootstrap only the owned draft; actions under test use the real browser and API. */
export async function withCurrentWorkDraft(
  browser: Browser,
  check: (draft: {
    page: Page;
    context: BrowserContext;
    id: string;
    userId: string;
    read: () => Promise<Product>;
  }) => Promise<void>,
  options?: {
    recordVideo?: BrowserContextOptions['recordVideo'];
    hasTouch?: boolean;
  },
) {
  const { seller, categoryId } = await createSellerFixture();
  const { page, context } = await authenticatedPage(
    browser,
    seller,
    options?.recordVideo,
    { hasTouch: options?.hasTouch },
  );
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    const me = await context.request.get(e2eApiBaseURL + '/api/auth/me');
    expect(me.ok()).toBe(true);
    const headers = {
      'x-bidplace-session': me.headers()['x-bidplace-session']!,
    };
    expect(headers['x-bidplace-session']).toBeTruthy();
    const created = await context.request.post(
      e2eApiBaseURL + '/api/products',
      {
        headers,
        data: {
          draftId: randomUUID(),
          categoryId,
          title: 'Работа для проверки',
          uniqueness: 'Единственный экземпляр',
        },
      },
    );
    expect(created.ok(), 'Create owned work: ' + created.status()).toBe(true);
    const {
      product: { id },
    } = productResponseSchema.parse(await created.json());
    const read = async () => {
      const current = await context.request.get(
        e2eApiBaseURL + '/api/seller/products/' + id,
        { headers },
      );
      expect(current.ok()).toBe(true);
      return productResponseSchema.parse(await current.json()).product;
    };
    await check({ page, context, id, userId: seller.id, read });
  } finally {
    await context.close();
  }
}

export async function selectDraftPhoto(
  page: Page,
  file: Parameters<
    FileChooser['setFiles']
  >[0] = 'e2e/fixtures/profile-photo.png',
) {
  const chooser = page.waitForEvent('filechooser');
  await page
    .getByRole('button', { name: 'Добавить изображения', exact: true })
    .click();
  await (await chooser).setFiles(file);
}

export async function uploadDraftPhoto(
  page: Page,
  workId: string,
  file?: Parameters<FileChooser['setFiles']>[0],
) {
  await selectDraftPhoto(page, file);
  const done = page.waitForResponse(
    (r) =>
      r.request().method() === 'POST' &&
      new URL(r.url()).pathname === '/api/author/works/' + workId + '/images',
  );
  await page.getByRole('button', { name: 'Готово', exact: true }).click();
  const uploaded = await done;
  expect(uploaded.ok(), 'Owned photo upload: ' + uploaded.status()).toBe(true);
}
