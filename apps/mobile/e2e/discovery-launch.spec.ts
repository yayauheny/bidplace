import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';
import {
  categoryListResponseSchema,
  portfolioDiscoveryFacetsResponseSchema,
  portfolioWorksResponseSchema,
} from '@bidplace/contracts';

import { e2eEvidenceDir } from './support/evidence-dir';

const apiPort = process.env.E2E_API_PORT ?? '3001';
const apiBaseURL = `http://localhost:${apiPort}`;
const w1EvidenceDir = '/tmp/w1-fix-shots';
mkdirSync(w1EvidenceDir, { recursive: true });

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

async function expectCatalogSheetsCloseAndRestoreFocus(
  page: import('@playwright/test').Page,
  screenshotPrefix?: string,
) {
  const filter = page.getByRole('button', { name: 'Фильтры', exact: true });
  await filter.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  if (screenshotPrefix) {
    await page.screenshot({
      path: resolve(
        w1EvidenceDir,
        `${screenshotPrefix}-catalog-filter-390.png`,
      ),
    });
  }
  await page.getByRole('button', { name: 'Закрыть' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(filter).toBeFocused();

  await filter.click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(filter).toBeFocused();

  const sort = page.getByRole('button', { name: 'Сортировка', exact: true });
  await sort.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  if (screenshotPrefix) {
    await page.screenshot({
      path: resolve(w1EvidenceDir, `${screenshotPrefix}-filter-sort-390.png`),
    });
  }
  await page.getByRole('button', { name: 'Закрыть' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(sort).toBeFocused();

  await sort.click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(sort).toBeFocused();
}

test('full catalog and sort sheets close and restore focus', async ({
  page,
}) => {
  await page.goto('/authors');
  await expectCatalogSheetsCloseAndRestoreFocus(page, 'authors');
});

test('Works keeps filters in the URL and restores them after Back', async ({
  page,
  request,
}) => {
  // The compact public card intentionally omits materials and the global total.
  // Choose an actual supported facet, then prove a real work matches it.
  const facetsResponse = await request.get(`${apiBaseURL}/api/portfolio/facets`);
  expect(facetsResponse.ok()).toBe(true);
  const { materials } = portfolioDiscoveryFacetsResponseSchema.parse(await facetsResponse.json());
  const material = materials[0]!;
  expect(material).toBeTruthy();
  const worksResponse = await request.get(`${apiBaseURL}/api/works`, {
    params: { materials: material, limit: 1 },
  });
  const [target] = portfolioWorksResponseSchema.parse(await worksResponse.json()).works;
  expect(target).toBeDefined();
  const categoriesResponse = await request.get(`${apiBaseURL}/api/categories`);
  const { categories } = categoryListResponseSchema.parse(await categoriesResponse.json());
  const category = categories.find((item) => item.id === target!.work.categoryId);
  expect(category).toBeDefined();

  const firstPageResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/works' && response.ok(),
  );
  await page.goto('/works');
  const firstPage = portfolioWorksResponseSchema.parse(await (await firstPageResponse).json());
  expect(firstPage.pagination.page).toBe(1);
  expect(firstPage.pagination.limit).toBeGreaterThan(0);
  expect(firstPage.works.length).toBeGreaterThan(0);
  expect(firstPage.works.length).toBeLessThanOrEqual(firstPage.pagination.limit);
  const nextResponse = await request.get(`${apiBaseURL}/api/works`, {
    params: { limit: firstPage.pagination.limit, page: 2 },
  });
  const next = portfolioWorksResponseSchema.parse(await nextResponse.json());
  expect(next.works.length > 0).toBe(firstPage.pagination.hasMore);
  if (firstPage.pagination.hasMore) expect(firstPage.works).toHaveLength(firstPage.pagination.limit);

  const workLinks = page.getByTestId('explore-scroll').filter({ visible: true }).locator('a[href^="/product/"]');
  await expect(workLinks).toHaveCount(firstPage.works.length);
  await expectNoHorizontalOverflow(page);
  const hrefs = await workLinks.evaluateAll((links) =>
    links.map((link) => link.getAttribute('href')),
  );
  expect(
    hrefs.every((href) => typeof href === 'string' && href.length > 0),
  ).toBe(true);
  expect(new Set(hrefs).size).toBe(hrefs.length);
  await page.screenshot({
    path: resolve(e2eEvidenceDir, 'discovery/works-390.png'),
    fullPage: true,
  });

  await expectCatalogSheetsCloseAndRestoreFocus(page);

  await page.getByRole('button', { name: 'Фильтры' }).click();
  await page.getByRole('button', { name: /^Категория,/ }).click();
  await page.getByRole('radio', { name: category!.name }).click();
  await page.getByRole('button', { name: 'Назад' }).click();
  await page.getByRole('button', { name: /^Материал,/ }).click();
  await page.getByRole('radio', { name: material }).click();
  await page.getByRole('button', { name: 'Назад' }).click();
  await page.getByRole('button', { name: 'Применить' }).click();

  await expect(page).toHaveURL(
    new RegExp(
      `category=${target!.work.categoryId}.*material=${encodeURIComponent(
        material,
      )}`,
    ),
  );
  await expect(page.getByText(target!.work.title).first()).toBeVisible();

  await page.goto('/authors');
  await page.goBack();
  await expect(page).toHaveURL((url) =>
    url.pathname === '/explore' && url.searchParams.get('section') === 'works' &&
    url.searchParams.get('category') === target!.work.categoryId &&
    url.searchParams.get('material') === material,
  );

  const activeFilters = page.getByRole('button', { name: 'Фильтры', exact: true });
  await activeFilters.click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: /^Категория,/ }).click();
  await expect(sheet.getByRole('radio', { name: category!.name, exact: true })).toBeChecked();
  await sheet.getByRole('button', { name: 'Назад' }).click();
  await sheet.getByRole('button', { name: /^Материал,/ }).click();
  await expect(sheet.getByRole('radio', { name: material, exact: true })).toBeChecked();
  await sheet.getByRole('button', { name: 'Назад' }).click();
  await page.getByRole('button', { name: 'Сбросить' }).click();
  await page.getByRole('button', { name: 'Применить' }).click();
  await expect(page).toHaveURL(/\/explore\?section=works(?:&sort=newest)?$/);
});

test('Authors filters and sort are server-backed and URL-owned', async ({
  page,
  request,
}) => {
  const response = await request.get(`${apiBaseURL}/api/authors?limit=1`);
  const payload = (await response.json()) as {
    authors: Array<{
      author: {
        fullName: string;
        discipline: string;
        city: string;
      };
    }>;
  };
  const target = payload.authors[0]!.author;

  await page.goto('/authors');
  await page.getByRole('button', { name: 'Фильтры' }).click();
  await page.getByRole('button', { name: /^Направление,/ }).click();
  await page
    .getByRole('radio', { name: target.discipline, exact: true })
    .click();
  await page.getByRole('button', { name: 'Назад' }).click();
  await page.getByRole('button', { name: /^Город,/ }).click();
  await page.getByRole('radio', { name: target.city, exact: true }).click();
  await page.getByRole('button', { name: 'Назад' }).click();
  await page.getByRole('button', { name: 'Применить' }).click();
  await expect(page).toHaveURL((url) =>
    url.pathname === '/explore' && url.searchParams.get('section') === 'authors' &&
    url.searchParams.get('tag') === target.discipline && url.searchParams.get('city') === target.city,
  );
  await expect(page.getByText(target.fullName).first()).toBeVisible();

  await page.getByRole('button', { name: 'Сортировка' }).click();
  await page.getByRole('radio', { name: 'По имени' }).click();
  await page.getByRole('button', { name: 'Применить' }).click();
  await expect(page).toHaveURL((url) =>
    url.pathname === '/explore' && url.searchParams.get('section') === 'authors' &&
    url.searchParams.get('tag') === target.discipline && url.searchParams.get('city') === target.city &&
    url.searchParams.get('sort') === 'name',
  );
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: resolve(e2eEvidenceDir, 'discovery/authors-390.png'),
    fullPage: true,
  });
});

test('Explore search live-updates without submit', async ({
  page,
  request,
}) => {
  const response = await request.get(`${apiBaseURL}/api/works?limit=1`);
  const payload = (await response.json()) as {
    works: Array<{ work: { title: string } }>;
  };
  const title = payload.works[0]!.work.title;

  await page.goto('/');
  await page.getByTestId('figma-floating-dock').getByLabel('Поиск').click();
  const results = page.getByTestId('explore-scroll').filter({ visible: true });
  const query = page.getByRole('textbox', { name: 'Поиск', exact: true });
  await expect(query).toBeFocused();
  await expect(page).toHaveURL((url) => url.pathname === '/explore' && url.searchParams.get('search') === '1');
  await page.getByRole('tab', { name: 'Работы', exact: true }).click();
  const typed = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === '/api/works' &&
      url.searchParams.get('q') === title &&
      response.ok()
    );
  });
  await query.fill(title);
  await typed;
  await expect(results.getByText(title, { exact: true }).first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: resolve(e2eEvidenceDir, 'discovery/search-390.png'),
    fullPage: true,
  });

  await query.fill('no-results-zzzz');
  await expect(
    results.getByText('Ничего не найдено', { exact: true }),
  ).toBeVisible();
});

async function expectNoHorizontalOverflow(
  page: import('@playwright/test').Page,
) {
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
}
