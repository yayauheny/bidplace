import { expect, test, type Locator, type Page } from '@playwright/test';
import { portfolioAuthorDetailResponseSchema } from '@bidplace/contracts';

import { createApprovedAuthorFixture } from './support/e2e-fixtures';
import { authenticatedPage } from './support/auth-session';
import { e2eApiBaseURL } from './support/e2e-env';

async function publicAvatar(page: Page, slug: string, fullName: string) {
  const response = await page.request.get(
    `${e2eApiBaseURL}/api/authors/${slug}`,
  );
  expect(response.ok()).toBe(true);
  const { author } = portfolioAuthorDetailResponseSchema.parse(
    await response.json(),
  );
  expect(author).toMatchObject({ slug, fullName });
  const asset = new URL(author.profilePhotoUrl, e2eApiBaseURL);
  expect(asset.origin).toBe(new URL(e2eApiBaseURL).origin);
  expect(asset.pathname).toMatch(/^\/api\/images\/[0-9a-f-]+$/);
  return asset;
}

const sameAsset = (asset: URL) => (url: URL) =>
  url.origin === asset.origin && url.pathname === asset.pathname;

async function expectDecoded(photo: Locator, asset: URL) {
  await expect(photo).toBeVisible({ timeout: 15_000 });
  await expect
    .poll(
      () =>
        photo.evaluate((element, pathname) => {
          const image = element.querySelector('img') ?? element;
          if (!(image instanceof HTMLImageElement)) return false;
          return (
            image.naturalWidth > 0 &&
            image.naturalHeight > 0 &&
            new URL(image.currentSrc || image.src).pathname === pathname
          );
        }, asset.pathname),
      { timeout: 15_000 },
    )
    .toBe(true);
}

function mediaWarnings(
  page: Page,
  component: 'AuthorPhoto' | 'AccountIdentity',
) {
  const logs: Array<{ raw: string; url: string; attempt: number }> = [];
  page.on('console', (message) => {
    if (
      message.type() !== 'warning' ||
      !message.text().includes('media_load_failed')
    )
      return;
    const raw = message.text();
    const entry = JSON.parse(raw);
    if (entry.event === 'media_load_failed' && entry.component === component) {
      logs.push({ raw, url: entry.url, attempt: entry.attempt });
    }
  });
  return logs;
}

async function discGeometry(disc: Locator) {
  return disc.evaluate((node) => {
    const style = getComputedStyle(node);
    const bounds = node.getBoundingClientRect();
    return {
      width: bounds.width,
      height: bounds.height,
      background: style.backgroundColor,
      radius: parseFloat(style.borderRadius),
    };
  });
}

test('cold-start guest author profile renders its photo', async ({ page }) => {
  const { slug, fullName } = await createApprovedAuthorFixture();
  const asset = await publicAvatar(page, slug, fullName);
  const response = await page.request.get(asset.toString());
  expect(response.ok()).toBe(true);
  expect(response.headers()['content-type']).toMatch(/^image\//);
  await page.goto(`/seller/${slug}`);
  const author = page.getByTestId('creator-meta');
  await expect(author.getByText(fullName, { exact: true })).toBeVisible();
  await expect(author.getByTestId('creator-handle')).toHaveText(`@${slug}`);
  await expectDecoded(
    page
      .getByTestId('creator-avatar')
      .getByRole('img', { name: `Фото автора ${fullName}`, exact: true }),
    asset,
  );
});

test('guest author photo logs a failed request, keeps a safe fallback and retries the real asset', async ({
  page,
}) => {
  test.setTimeout(45_000);
  const { slug, fullName } = await createApprovedAuthorFixture();
  const asset = await publicAvatar(page, slug, fullName);
  const logs = mediaWarnings(page, 'AuthorPhoto');
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let fail = true;
  let attempts = 0;
  const retryStatuses: number[] = [];
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (sameAsset(asset)(url) && url.searchParams.has('media_retry'))
      retryStatuses.push(response.status());
  });
  await page.route(sameAsset(asset), async (route) => {
    attempts++;
    if (!fail) return route.continue();
    await pending;
    await route.abort('failed');
  });
  try {
    await page.setViewportSize({ width: 390, height: 874 });
    await page.goto(`/seller/${slug}`, { waitUntil: 'domcontentloaded' });
    const disc = page.getByTestId('creator-avatar');
    const photo = disc.getByRole('img', {
      name: `Фото автора ${fullName}`,
      exact: true,
    });
    await expect(photo).toBeVisible();
    await expect.poll(() => attempts).toBeGreaterThan(0);
    const geometry = await discGeometry(disc);
    expect(geometry.width).toBe(100);
    expect(geometry.height).toBe(geometry.width);
    expect(geometry.radius).toBeGreaterThanOrEqual(geometry.width / 2);
    release();
    const fallback = disc.getByRole('img', {
      name: `Фото автора недоступно: ${fullName}`,
      exact: true,
    });
    await expect(fallback).toBeVisible();
    expect(await discGeometry(disc)).toEqual(geometry);
    await expect.poll(() => logs.length).toBeGreaterThan(0);
    expect(
      logs.every(
        (entry) =>
          entry.url === asset.origin + asset.pathname &&
          !entry.raw.includes('token'),
      ),
    ).toBe(true);
    // Let the actual cache-busted automatic retry reach the real local API.
    fail = false;
    await expect.poll(() => retryStatuses, { timeout: 15_000 }).toContain(200);
    await expectDecoded(photo, asset);
    await expect(fallback).toHaveCount(0);
  } finally {
    release();
  }
});

test('published account avatar stays a plain gray circle while loading and after failure', async ({
  browser,
}) => {
  test.setTimeout(45_000);
  const { author, slug, fullName } = await createApprovedAuthorFixture();
  const { context, page } = await authenticatedPage(browser, author);
  const asset = await publicAvatar(page, slug, fullName);
  const logs = mediaWarnings(page, 'AccountIdentity');
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let attempts = 0;
  await page.route(sameAsset(asset), async (route) => {
    attempts++;
    await pending;
    await route.abort('failed');
  });
  try {
    await page.setViewportSize({ width: 390, height: 874 });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    const identity = page.getByTestId('account-identity');
    await expect(identity.getByText(fullName, { exact: true })).toBeVisible();
    await expect(identity.getByText(`@${slug}`, { exact: true })).toBeVisible();
    // AccountIdentity is the maintained plain-fallback avatar owner; the public
    // CreatorIdentity has its own halo and labelled retry surface.
    const disc = page.getByTestId('account-avatar');
    await expect(
      disc.getByRole('img', { name: `Фото профиля: ${fullName}`, exact: true }),
    ).toBeVisible();
    await expect.poll(() => attempts).toBeGreaterThan(0);
    const geometry = await discGeometry(disc);
    expect(geometry.width).toBe(100);
    expect(geometry.height).toBe(geometry.width);
    expect(geometry.radius).toBeGreaterThanOrEqual(geometry.width / 2);
    expect(geometry.background).toBe('rgb(224, 224, 224)');
    await page.screenshot({
      path: test.info().outputPath('account-avatar-loading-390.png'),
    });
    release();
    const fallback = disc.getByRole('img', {
      name: `Фото недоступно: ${fullName}`,
      exact: true,
    });
    await expect(fallback).toBeVisible();
    // The automatic retry budget still runs; no retry control appears at exhaustion.
    await expect
      .poll(() => logs.some((entry) => entry.attempt === 4), {
        timeout: 20_000,
      })
      .toBe(true);
    await expect(fallback).toBeVisible();
    expect(await discGeometry(disc)).toEqual(geometry);
    const box = await fallback.boundingBox();
    expect(box?.width).toBe(geometry.width);
    expect(box?.height).toBe(geometry.height);
    await expect(disc.locator('button, [role="button"], svg')).toHaveCount(0);
    await expect(fallback).toHaveText('');
    expect(
      logs.every(
        (entry) =>
          entry.url === asset.origin + asset.pathname &&
          !entry.raw.includes('token'),
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath('account-avatar-failed-390.png'),
    });
  } finally {
    release();
    await context.close();
  }
});
