import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import {
  homeArtworkSvg,
  homeAuthor,
  homeAuthorPhotoId,
  homeAuthorPhotoSlug,
  homePayload,
  homePortraitSvg,
  homeWorkImageId,
  homeWorkItem,
  homeWorkPublicId,
  homeWorkTitle,
} from './support/home-fixtures';
import { e2eEvidenceDir } from './support/evidence-dir';

const artifactDir = resolve(e2eEvidenceDir, 'home');

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
});

// RFC §5 defers the curated Opening. The active Home acceptance covers
// current new-work/author cards, their routes, and genuine empty states.
test('new works, new authors, catalog navigation and empty states', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await mkdir(artifactDir, { recursive: true });
  const home = await installHomeMock(page);
  const work = page.getByRole('link', { name: new RegExp(homeWorkTitle) });
  const author = page
    .locator('#home-new-authors')
    .getByRole('link', { name: /Константин Константинович/ });

  await page.goto('/');
  await expect(page.getByText('Новые работы', { exact: true })).toBeVisible();
  await expect(page.getByText('Новые авторы', { exact: true })).toBeVisible();
  await expect(work).toHaveAttribute('href', `/product/${homeWorkPublicId}`);
  await expect(author).toHaveAttribute(
    'href',
    `/seller/${homeAuthorPhotoSlug}`,
  );
  await expect(page.getByText('Открытие недели')).toHaveCount(0);
  await expect(page.getByText('Выбор куратора')).toHaveCount(0);
  await expect(page.getByText('Активные торги')).toHaveCount(0);
  await expectNoHorizontalOverflow(page);

  const metrics = await measureHome(page);
  expect(metrics.newWorksCard?.width).toBeCloseTo(264, 1);
  expect(metrics.newWorksCard?.height).toBeCloseTo(352, 1);
  expect(metrics.column?.width).toBeCloseTo(390, 1);
  await writeFile(
    resolve(artifactDir, 'measurements.json'),
    `${JSON.stringify(metrics, null, 2)}\n`,
  );
  await screenshotHomeFold(
    page,
    resolve(artifactDir, 'home-populated-390-first-fold.png'),
  );
  await screenshotHomeFull(
    page,
    resolve(artifactDir, 'home-populated-390-full.png'),
  );
  await assertDockDoesNotCoverContent(page);

  await author.click();
  await expect(page).toHaveURL(`/seller/${homeAuthorPhotoSlug}`);
  await page.goto('/');
  await work.click();
  await expect(page).toHaveURL(`/product/${homeWorkPublicId}`);
  await page.goto('/');
  await page
    .locator('#home-new-works')
    .getByRole('button', { name: 'Смотреть все' })
    .click();
  await expect(page).toHaveURL(/\/explore\?section=works$/);
  await page.goto('/');
  await page
    .locator('#home-new-authors')
    .getByRole('button', { name: 'Смотреть все' })
    .click();
  await expect(page).toHaveURL(/\/explore\?section=authors$/);

  home.body = homePayload({ newWorks: [] });
  await page.goto('/');
  await expect(page.getByText('Новые работы', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Новые авторы', { exact: true })).toBeVisible();
  await expect(work).toHaveCount(0);
  await screenshotHomeFull(
    page,
    resolve(artifactDir, 'home-works-empty-390.png'),
  );

  home.body = homePayload({ newAuthors: [] });
  await page.goto('/');
  await expect(page.getByText('Новые работы', { exact: true })).toBeVisible();
  await expect(page.getByText('Новые авторы', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Все авторы' })).toBeVisible();
  await page.getByRole('button', { name: 'Все авторы' }).click();
  await expect(page).toHaveURL(/\/explore\?section=authors$/);
  await page.goto('/');
  await screenshotHomeFull(
    page,
    resolve(artifactDir, 'home-authors-empty-390.png'),
  );

  home.body = homePayload({ newWorks: [], newAuthors: [] });
  await page.goto('/');
  await expect(
    page.getByText('Пока здесь тихо', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('Новые работы', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Новые авторы', { exact: true })).toHaveCount(0);
  const actions = page.getByTestId('empty-home-actions');
  await actions.getByRole('button', { name: 'Все работы' }).click();
  await expect(page).toHaveURL(/\/explore\?section=works$/);
  await page.goto('/');
  await actions.getByRole('button', { name: 'Все авторы' }).click();
  await expect(page).toHaveURL(/\/explore\?section=authors$/);
});

test('loading, error retry, broken media, long copy, zoom and motion', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await mkdir(artifactDir, { recursive: true });
  const home = await installHomeMock(page, { breakWorkImage: true });

  home.hold = new Promise<void>((resolveHold) => {
    home.release = resolveHold;
  });
  const pending = page.goto('/');
  await expect(
    page.getByTestId('infrastructure-page-status-loading'),
  ).toBeVisible();
  await page.screenshot({
    path: resolve(artifactDir, 'home-loading-390.png'),
  });
  home.release?.();
  await pending;
  await expect(page.getByText('Новые работы', { exact: true })).toBeVisible();

  home.failRemaining = 2;
  await page.goto('/');
  await expect(
    page.getByText('Проверьте соединение и попробуйте ещё раз.'),
  ).toBeVisible();
  await expect(page.getByText('Новые работы', { exact: true })).toHaveCount(0);
  await page.screenshot({
    path: resolve(artifactDir, 'home-error-390.png'),
  });
  await page.getByRole('button', { name: 'Повторить' }).click();
  await expect(page.getByText('Новые работы', { exact: true })).toBeVisible();

  home.body = homePayload();
  await page.goto('/');
  await expect(
    page.getByRole('img', { name: `Изображение недоступно: ${homeWorkTitle}` }),
  ).toBeVisible({ timeout: 15_000 });
  await screenshotHomeFull(
    page,
    resolve(artifactDir, 'home-broken-media-390.png'),
  );

  home.breakWorkImage = false;
  home.body = homePayload({
    newWorks: [
      homeWorkItem({
        title: 'Очень длинное название работы для проверки переноса и обрезки',
      }),
    ],
    newAuthors: [
      homeAuthor({
        slug: 'vex-with-an-unusually-long-public-handle',
        fullName: 'Очень длинное имя автора для проверки обрезки',
      }),
    ],
  });
  await page.goto('/');
  await expect(
    page.getByRole('link', { name: /Очень длинное название работы/ }),
  ).toBeVisible();
  await expect(page.locator('#home-new-authors')).toContainText(
    '@vex-with-an-unusually-long-public-handle',
  );
  await expectNoHorizontalOverflow(page);
  await screenshotHomeFull(
    page,
    resolve(artifactDir, 'home-long-copy-390.png'),
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByText('Новые работы', { exact: true })).toBeVisible();
  await page.screenshot({
    path: resolve(artifactDir, 'home-reduced-motion-390.png'),
  });

  await page.evaluate(() => {
    document.body.style.zoom = '2';
  });
  await expect(page.getByText('Новые работы', { exact: true })).toBeVisible();
  await page
    .locator('#home-new-authors')
    .getByRole('button', { name: 'Смотреть все' })
    .scrollIntoViewIfNeeded();
  await expectNoHorizontalOverflow(page);
  await screenshotHomeFull(page, resolve(artifactDir, 'home-zoom-200-390.png'));
});

test('keyboard and centered responsive column at 390, 1024 and 1440', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await mkdir(artifactDir, { recursive: true });
  await installHomeMock(page);

  for (const viewport of [
    { width: 390, height: 860, file: 'home-populated-390-860.png' },
    { width: 390, height: 844, file: 'home-populated-390-844-column.png' },
    { width: 1024, height: 768, file: 'home-populated-1024.png' },
    { width: 1440, height: 900, file: 'home-populated-1440.png' },
  ]) {
    await page.setViewportSize({
      width: viewport.width,
      height: viewport.height,
    });
    await page.goto('/');
    await expect(page.getByText('Новые работы', { exact: true })).toBeVisible();
    const metrics = await measureHome(page);
    expect(metrics.column?.width).toBe(Math.min(viewport.width, 1304));
    expect(metrics.innerWidth).toBe(
      Math.min(viewport.width - 24, 1280) - (viewport.width >= 1024 ? 24 : 0),
    );
    expect(
      (metrics.column?.x ?? 0) + (metrics.column?.width ?? 0) / 2,
    ).toBeCloseTo(viewport.width / 2, 1);
    await expectNoHorizontalOverflow(page);
    await page.screenshot({
      path: resolve(artifactDir, viewport.file),
      fullPage: true,
    });
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('link', { name: new RegExp(homeWorkTitle) }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`/product/${homeWorkPublicId}`);
});

type HomeMock = {
  body: ReturnType<typeof homePayload>;
  failRemaining: number;
  breakWorkImage: boolean;
  hold: Promise<void> | null;
  release?: () => void;
};

async function installHomeMock(
  page: Page,
  options?: { breakWorkImage?: boolean },
): Promise<HomeMock> {
  const home: HomeMock = {
    body: homePayload(),
    failRemaining: 0,
    breakWorkImage: options?.breakWorkImage ?? false,
    hold: null,
  };

  const cors = (route: {
    request: () => { headers: () => Record<string, string> };
  }) => {
    const origin = route.request().headers().origin ?? 'http://localhost:8091';
    return {
      'access-control-allow-origin': origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'content-type,authorization',
      'access-control-allow-methods': 'GET,OPTIONS',
    };
  };

  await page.route('**/api/**', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors(route) });
      return;
    }
    await route.fallback();
  });
  await page.route('**/api/auth/me', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors(route) });
      return;
    }
    await route.fulfill({
      status: 401,
      headers: cors(route),
      json: { message: 'Unauthorized' },
    });
  });
  await page.route('**/api/portfolio/home', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors(route) });
      return;
    }
    if (home.hold) await home.hold;
    if (home.failRemaining > 0) {
      home.failRemaining -= 1;
      await route.abort('connectionrefused');
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { ...cors(route), 'content-type': 'application/json' },
      json: home.body,
    });
  });
  await page.route('**/api/images/**', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors(route) });
      return;
    }
    if (
      home.breakWorkImage &&
      route.request().url().includes(homeWorkImageId)
    ) {
      await route.fulfill({
        status: 404,
        headers: cors(route),
        body: 'missing',
      });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { ...cors(route), 'content-type': 'image/svg+xml' },
      body: route.request().url().includes(homeAuthorPhotoId)
        ? homePortraitSvg
        : homeArtworkSvg,
    });
  });

  return home;
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const root = document.scrollingElement;
    return root ? root.scrollWidth - root.clientWidth : 0;
  });
  expect(overflow).toBeLessThanOrEqual(1);
}

async function assertDockDoesNotCoverContent(page: Page) {
  const last = page
    .locator('#home-new-authors')
    .getByRole('button', { name: 'Смотреть все' });
  await last.scrollIntoViewIfNeeded();
  const lastBox = await last.boundingBox();
  const dock = page.getByTestId('figma-floating-dock');
  const dockBox = await dock.boundingBox();
  expect(lastBox).not.toBeNull();
  expect(dockBox).not.toBeNull();
  expect((lastBox?.y ?? 0) + (lastBox?.height ?? 0)).toBeLessThanOrEqual(
    (dockBox?.y ?? 0) + 1,
  );
}

async function resetHomeScroll(page: Page) {
  await page.evaluate(() => {
    const named = document.querySelector('[data-testid="home-scroll"]');
    const root =
      named ?? document.querySelector('[data-testid="app-shell-content"]');
    const nodes = [
      root,
      ...Array.from(root?.querySelectorAll('*') ?? []),
    ].filter((node): node is Element => node instanceof Element);
    const scroller =
      nodes.find((node) => {
        const style = getComputedStyle(node);
        return (
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          node.scrollHeight > node.clientHeight + 1
        );
      }) ?? null;
    if (scroller) scroller.scrollTop = 0;
    window.scrollTo(0, 0);
  });
}

async function screenshotHomeFold(page: Page, path: string) {
  await resetHomeScroll(page);
  await page.screenshot({ path });
  const size = pngSize(await readFile(path));
  expect(size.height).toBe(page.viewportSize()?.height ?? 844);
}

async function screenshotHomeFull(page: Page, path: string) {
  const viewport = page.viewportSize();
  expect(viewport).not.toBeNull();
  await resetHomeScroll(page);
  const contentHeight = await page.evaluate(() => {
    const named = document.querySelector('[data-testid="home-scroll"]');
    const root =
      named ?? document.querySelector('[data-testid="app-shell-content"]');
    const nodes = [
      root,
      ...Array.from(root?.querySelectorAll('*') ?? []),
    ].filter((node): node is Element => node instanceof Element);
    const scroller =
      nodes.find((node) => {
        const style = getComputedStyle(node);
        return (
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          node.scrollHeight > node.clientHeight + 1
        );
      }) ?? null;
    return scroller?.scrollHeight ?? document.documentElement.scrollHeight;
  });
  const fullHeight = Math.max(viewport!.height, Math.ceil(contentHeight));
  await page.setViewportSize({ width: viewport!.width, height: fullHeight });
  await page.screenshot({ path });
  await page.setViewportSize(viewport!);
  const size = pngSize(await readFile(path));
  expect(size).toEqual({ width: viewport!.width, height: fullHeight });
}

function pngSize(buffer: Buffer) {
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

async function measureHome(page: Page) {
  return page.evaluate(() => {
    const viewportBox = (node: Element | null) => {
      if (!node) return null;
      const rect = node.getBoundingClientRect();
      return {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
      };
    };
    const column = document.querySelector(
      '[data-testid="page-content-column"]',
    );
    const columnStyle = column ? getComputedStyle(column) : null;
    const columnRect = viewportBox(column);
    const innerWidth =
      columnRect && columnStyle
        ? columnRect.width -
          parseFloat(columnStyle.paddingLeft) -
          parseFloat(columnStyle.paddingRight)
        : null;
    const works = document.getElementById('home-new-works');
    return {
      column: columnRect,
      innerWidth,
      dock: viewportBox(
        document.querySelector('[data-testid="figma-floating-dock"]'),
      ),
      newWorks: viewportBox(works),
      newWorksCard: viewportBox(
        works?.querySelector('a[href^="/product/"]') ?? null,
      ),
    };
  });
}
