import { expect, test } from '@playwright/test';
import {
  portfolioAuthorsResponseSchema,
  portfolioWorksResponseSchema,
} from '@bidplace/contracts';

import {
  createIsolatedAuthorsPaginationFixture,
  createIsolatedWorksPaginationFixture,
} from './support/e2e-fixtures';

const catalogs = [
  {
    section: 'works',
    label: 'Работы',
    sort: 'newest',
    limit: 12,
    prefix: '/product/',
    filteredTitle: 'isolated works category and material require a second page',
    async create() {
      const fixture = await createIsolatedWorksPaginationFixture();
      return {
        alias:
          '/works?' +
          new URLSearchParams({
            category: fixture.categoryId,
            material: fixture.material,
          }),
        filters: new URLSearchParams({
          category: fixture.categoryId,
          materials: fixture.material,
        }),
        query: fixture.material,
        ids: fixture.publicIds,
        cleanup: fixture.cleanup,
      };
    },
    parse(data: unknown) {
      const { works, pagination } = portfolioWorksResponseSchema.parse(data);
      return { ids: works.map(({ work }) => work.publicId), pagination };
    },
  },
  {
    section: 'authors',
    label: 'Авторы',
    sort: 'added',
    limit: 8,
    prefix: '/seller/',
    filteredTitle: 'isolated authors tag and city require a second page',
    async create() {
      const fixture = await createIsolatedAuthorsPaginationFixture();
      const filters = new URLSearchParams({
        tag: fixture.tag,
        city: fixture.city,
      });
      return {
        alias: '/authors?' + filters,
        filters,
        query: fixture.searchQuery,
        ids: fixture.slugs,
        cleanup: fixture.cleanup,
      };
    },
    parse(data: unknown) {
      const { authors, pagination } =
        portfolioAuthorsResponseSchema.parse(data);
      return { ids: authors.map(({ author }) => author.slug), pagination };
    },
  },
];

for (const catalog of catalogs) {
  for (const entry of ['filters', 'search'] as const) {
    const title =
      entry === 'filters'
        ? catalog.filteredTitle
        : `Search ${catalog.section} loads the required second page without duplicates`;
    test(title, async ({ page }) => {
      const fixture = await catalog.create();
      try {
        await page.setViewportSize({ width: 390, height: 844 });
        const query = page.getByRole('textbox', { name: 'Поиск', exact: true });
        const params =
          entry === 'filters'
            ? fixture.filters
            : new URLSearchParams({ q: fixture.query });
        const responseFor = (index: number) =>
          page.waitForResponse((response) => {
            const url = new URL(response.url());
            return (
              response.ok() &&
              url.pathname === '/api/' + catalog.section &&
              (url.searchParams.get('page') ?? '1') === String(index) &&
              url.searchParams.get('sort') === catalog.sort &&
              Array.from(params).every(
                ([key, value]) => url.searchParams.get(key) === value,
              )
            );
          });

        if (entry === 'search') {
          await page.goto('/search');
          await page
            .getByRole('tab', { name: catalog.label, exact: true })
            .click();
        }
        const firstResponse = responseFor(1);
        if (entry === 'filters') await page.goto(fixture.alias);
        else await query.fill(fixture.query);

        const first = catalog.parse(await (await firstResponse).json());
        expect(first.pagination).toEqual({
          page: 1,
          limit: catalog.limit,
          hasMore: true,
        });
        expect(first.ids).toEqual(fixture.ids.slice(0, catalog.limit));
        const panel = page.getByRole('tabpanel', {
          name: catalog.label,
          exact: true,
        });
        const cards = panel.locator(`a[href^="${catalog.prefix}"]`);
        const hrefs = () =>
          cards.evaluateAll((items) =>
            items.map((item) => item.getAttribute('href')),
          );
        const firstHrefs = first.ids.map((id) => catalog.prefix + id);
        await expect.poll(hrefs).toEqual(firstHrefs);

        const more = panel.getByRole('button', { name: 'Показать ещё' });
        const secondResponse = responseFor(2);
        await more.click();
        const second = catalog.parse(await (await secondResponse).json());
        expect(second.pagination).toEqual({
          page: 2,
          limit: catalog.limit,
          hasMore: false,
        });
        expect(second.ids).toEqual(fixture.ids.slice(catalog.limit));
        expect(second.ids).toHaveLength(1);
        const lastHref = catalog.prefix + second.ids[0];
        const expectedHrefs = [...firstHrefs, lastHref];
        await expect.poll(hrefs).toEqual(expectedHrefs);
        await expect(more).toHaveCount(0);

        if (entry === 'search') await expect(query).toHaveValue(fixture.query);
        if (entry === 'filters' && catalog.section === 'works') {
          const before = page.url();
          const scroller = page
            .getByTestId('explore-scroll')
            .filter({ visible: true });
          const last = panel.locator(`a[href="${lastHref}"]`);
          await last.scrollIntoViewIfNeeded();
          const offset = await scroller.evaluate((node) => node.scrollTop);
          expect(offset).toBeGreaterThan(0);
          await last.click();
          await expect(page).toHaveURL(new URL(lastHref, before).href);
          await page.goBack();
          await expect(page).toHaveURL(before);
          await expect.poll(hrefs).toEqual(expectedHrefs);
          await expect
            .poll(() => scroller.evaluate((node) => node.scrollTop))
            .toBe(offset);
        }
      } finally {
        await fixture.cleanup();
      }
    });
  }
}
