/** @vitest-environment jsdom */
import { act } from 'react';
import { expect, it, vi } from 'vitest';

import {
  author,
  authorPage,
  authorPath,
  category,
  clickButton,
  firstWork,
  mountCatalog,
} from '../../support/public-author-screen';
import { draftWork } from '../../support/draft-work';
import { waitFor } from '../../support/dom';
import { ExploreFilters } from '../../../src/features/explore/ExploreFilters';
import { CategoriesPane } from '../../../src/features/explore/CategoriesPane';
import { parseExploreRoute } from '../../../src/features/explore/explore-route';
import { ProductDraftScreen } from '../../../src/features/sellers/product-draft-screen';
import { PublicSellerScreen } from '../../../src/features/sellers/public-seller-screen';
import type { CatalogFilterSection } from '../../../src/features/discovery/CatalogFilterSheet';
import { categoryKeys } from '../../../src/lib/query-cache';

vi.mock('expo-router/build/react-navigation/core', () => ({
  usePreventRemove: () => undefined,
}));
vi.mock('expo-image-picker', () => ({ launchImageLibraryAsync: vi.fn() }));
vi.mock('../../../src/components/figma', () => ({
  FilterSortBar: ({ onPressFilter }: { onPressFilter: () => void }) => (
    <button onClick={onPressFilter}>Фильтры</button>
  ),
  FilterSortSheet: () => null,
}));
vi.mock('../../../src/features/discovery/CatalogFilterSheet', () => ({
  CatalogFilterSheet: ({
    open,
    sections,
  }: {
    open: boolean;
    sections: CatalogFilterSection[];
  }) =>
    open &&
    sections
      .find(({ id }) => id === 'category')
      ?.options.map(({ value, label }) => <span key={value}>{label}</span>),
}));

it('shares one concurrent categories GET across filters, directory, author and work editor', async () => {
  const draft = draftWork({
    categoryId: category.id,
    sellerProfileId: author.id,
    images: [],
  });
  const { promise: waiting, resolve: release } = Promise.withResolvers<void>();
  const { container, client, requests } = mountCatalog(
    <>
      <section aria-label="filters">
        <ExploreFilters
          state={parseExploreRoute({})}
          onChange={() => undefined}
          onSheetOpenChange={() => undefined}
        />
      </section>
      <section aria-label="directory">
        <CategoriesPane query="" />
      </section>
      <section aria-label="author">
        <PublicSellerScreen slug={author.slug} category={category.id} />
      </section>
      <section aria-label="editor">
        <ProductDraftScreen productId={draft.id} />
      </section>
    </>,
    async (url) => {
      if (url.pathname === '/api/categories') await waiting;
      if (url.pathname === '/api/portfolio/facets')
        return Response.json({ materials: [], cities: [], tags: [] });
      if (url.pathname === authorPath) return authorPage(1, [firstWork], false);
      if (url.pathname === '/api/seller/products/' + draft.id)
        return Response.json({ product: draft });
    },
  );

  await waitFor(() =>
    expect(
      client
        .getQueryCache()
        .find({ queryKey: categoryKeys.all, exact: true })
        ?.getObserversCount(),
    ).toBe(4),
  );
  expect(requests).toEqual(
    expect.arrayContaining([
      'GET /api/portfolio/facets',
      'GET /api/seller/profile',
      `GET ${authorPath}`,
      `GET /api/seller/products/${draft.id}`,
    ]),
  );
  const categoryRequests = () =>
    requests.filter((item) => item === 'GET /api/categories');
  expect(categoryRequests()).toHaveLength(1);
  clickButton(container, 'Фильтры');
  await act(async () => release());
  await waitFor(() => {
    for (const name of ['filters', 'directory', 'author', 'editor']) {
      expect(
        container.querySelector(`section[aria-label="${name}"]`)?.textContent,
        name,
      ).toContain(category.name);
    }
  });
  expect(categoryRequests()).toHaveLength(1);
});
