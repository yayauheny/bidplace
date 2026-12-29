/** @vitest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '@bidplace/api-client';
import { ApiProvider } from '../../../../src/providers/api-provider';
import { flush, waitFor } from '../../../support/dom';
import { usePortfolioAuthors } from '../../../../src/features/sellers/use-portfolio-authors';
import { type PortfolioAuthorsRouteState } from '../../../../src/features/sellers/portfolio-authors-query';
import { usePortfolioWorks } from '../../../../src/features/products/use-portfolio-works';
import { type PortfolioWorksRouteState } from '../../../../src/features/products/portfolio-works-query';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
type CatalogFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;
const transport = vi.hoisted(() => ({ fetch: vi.fn<CatalogFetch>() }));
vi.mock('../../../../src/lib/api', () => ({
  createMobileApiClient: () =>
    createApiClient({
      baseUrl: 'https://catalog.example.test',
      fetchImpl: transport.fetch,
    }),
}));

const category = '3c03a90b-4e8e-4a3c-8f5f-7cf4f7f3d7d1';
const date = '2026-04-01T00:00:00.000Z';
function uuid(prefix: string, index: number) {
  return `${prefix}-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;
}
function author(index: number) {
  const slug = `maker-${index}`;
  return {
    id: uuid('22222222', index),
    slug,
    fullName: `Maker ${index}`,
    country: 'BY',
    city: 'Minsk',
    discipline: 'Ceramics',
    profilePhotoUrl: `/api/images/${uuid('44444444', index)}?variant=PREVIEW&generation=1`,
    sharePath: `/authors/${slug}`,
  };
}
function work(index: number) {
  const publicId = `w${index.toString().padStart(10, '0')}`;
  const imageId = uuid('33333333', index);
  return {
    id: uuid('11111111', index),
    publicId,
    title: `Work ${index}`,
    categoryId: category,
    images: [
      {
        id: imageId,
        previewUrl: `/api/images/${imageId}?variant=PREVIEW&generation=1`,
        width: 640,
        height: 480,
      },
    ],
    publishedAt: date,
    sharePath: `/works/${publicId}`,
  };
}

type Request = {
  url: URL;
  signal: AbortSignal | undefined;
  respond: (body: unknown, status?: number) => void;
};
type Snapshot = {
  ids: string[];
  status: string;
  fetchStatus: string;
  hasNextPage: boolean;
  isFetchNextPageError: boolean;
  fetchNextPage: () => Promise<unknown>;
};
const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((close) => close());
  transport.fetch.mockReset();
});

function mount<State>(useCatalog: (state: State) => Snapshot, initial: State) {
  const requests: Request[] = [];
  transport.fetch.mockImplementation(
    (input, init) =>
      new Promise((resolve) => {
        requests.push({
          url: new URL(String(input)),
          signal: init?.signal ?? undefined,
          respond: (body, status = 200) =>
            resolve(
              new Response(JSON.stringify(body), {
                status,
                headers: { 'content-type': 'application/json' },
              }),
            ),
        });
      }),
  );
  let snapshot!: Snapshot;
  const client = new QueryClient({
    defaultOptions: {
      queries: { refetchOnWindowFocus: false, gcTime: Infinity },
    },
  });
  const root = createRoot(document.createElement('div'));
  let closed = false;
  function Probe({ state }: { state: State }) {
    snapshot = useCatalog(state);
    return null;
  }
  function show(state: State) {
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(ApiProvider, null, createElement(Probe, { state })),
        ),
      ),
    );
  }
  function unmount() {
    if (!closed) {
      act(() => root.unmount());
      closed = true;
    }
  }
  cleanups.push(() => {
    unmount();
    client.clear();
  });
  show(initial);
  return {
    client,
    show,
    unmount,
    get current() {
      return snapshot;
    },
    requests,
    async request(number: number) {
      await waitFor(() => expect(requests).toHaveLength(number));
      return requests[number - 1]!;
    },
    async publish(request: Request, body: unknown, status = 200) {
      await act(async () => request.respond(body, status));
    },
    nextPage() {
      act(() => {
        void snapshot.fetchNextPage();
      });
    },
  };
}

// A single set of behavioral cases is run against both real hooks and the real
// contract-validating API client. Expected wire params are independent of their mappers.
function catalogTests<State>(config: {
  path: string;
  limit: number;
  initial: State;
  params: Record<string, string>;
  changes: Array<{ name: string; state: State; param: string; value: string }>;
  useCatalog: (state: State) => Snapshot;
  id: (index: number) => string;
  page: (indexes: number[], page: number, hasMore: boolean) => unknown;
}) {
  const expectedParams = (
    page: number,
    patch: Record<string, string> = {},
  ) => ({
    ...config.params,
    ...patch,
    page: String(page),
    limit: String(config.limit),
  });
  const assertRequest = (
    request: Request,
    page: number,
    patch?: Record<string, string>,
  ) => {
    expect(request.url.pathname).toBe(config.path);
    expect(Object.fromEntries(request.url.searchParams)).toEqual(
      expectedParams(page, patch),
    );
  };
  const firstPage = Array.from({ length: config.limit }, (_, i) => i + 1);
  describe(config.path, () => {
    it('sends the filter query, retries only a failed next page, and deduplicates its overlapping items', async () => {
      const view = mount(config.useCatalog, config.initial),
        first = await view.request(1);
      assertRequest(first, 1);
      expect(first.signal?.aborted).toBe(false);
      await view.publish(first, config.page(firstPage, 1, true));
      await waitFor(() => expect(view.current.status).toBe('success'));
      expect(view.current.ids).toEqual(firstPage.map(config.id));
      expect(view.current.hasNextPage).toBe(true);
      view.nextPage();
      const second = await view.request(2);
      assertRequest(second, 2);
      await view.publish(
        second,
        { status: 404, code: 'not_found', message: 'Missing page' },
        404,
      );
      await waitFor(() => expect(view.current.isFetchNextPageError).toBe(true));
      expect(view.current.ids).toEqual(firstPage.map(config.id));
      expect(view.requests).toHaveLength(2);
      view.nextPage();
      const retry = await view.request(3);
      assertRequest(retry, 2);
      await view.publish(
        retry,
        config.page([config.limit, config.limit + 1], 2, false),
      );
      await waitFor(() => expect(view.current.status).toBe('success'));
      expect(view.current.ids).toEqual([
        ...firstPage.map(config.id),
        config.id(config.limit + 1),
      ]);
      expect(view.current.hasNextPage).toBe(false);
      expect(view.current.isFetchNextPageError).toBe(false);
    });
    it.each(config.changes)(
      'starts page one on a changed $name filter, without retaining previous results',
      async ({ state, param, value }) => {
        const view = mount(config.useCatalog, config.initial);
        await view.publish(await view.request(1), config.page([1], 1, true));
        await waitFor(() => expect(view.current.status).toBe('success'));
        view.nextPage();
        await view.publish(await view.request(2), config.page([2], 2, false));
        await waitFor(() =>
          expect(view.current.ids).toEqual([config.id(1), config.id(2)]),
        );
        view.show(state);
        const restarted = await view.request(3);
        assertRequest(restarted, 1, { [param]: value });
        expect(view.current.ids).toEqual([]);
        expect(view.current.status).toBe('pending');
        await view.publish(restarted, config.page([20], 1, false));
        await waitFor(() => expect(view.current.ids).toEqual([config.id(20)]));
      },
    );
    it('aborts an old query when filters change and ignores its late response', async () => {
      const view = mount(config.useCatalog, config.initial),
        old = await view.request(1);
      expect(old.signal?.aborted).toBe(false);
      view.show(config.changes[0]!.state);
      const next = await view.request(2);
      expect(old.signal?.aborted).toBe(true);
      await view.publish(next, config.page([30], 1, false));
      await waitFor(() => expect(view.current.ids).toEqual([config.id(30)]));
      await view.publish(old, config.page([1], 1, false));
      await flush();
      expect(view.current.ids).toEqual([config.id(30)]);
      expect(view.current.status).toBe('success');
    });
    it('cancels a pending transport without surfacing an error and aborts when its last observer leaves', async () => {
      const view = mount(config.useCatalog, config.initial),
        first = await view.request(1);
      await act(async () => await view.client.cancelQueries());
      expect(first.signal?.aborted).toBe(true);
      expect(view.current.status).not.toBe('error');
      view.show(config.changes[0]!.state);
      const next = await view.request(2);
      expect(next.signal?.aborted).toBe(false);
      view.unmount();
      expect(next.signal?.aborted).toBe(true);
      expect(
        view.client
          .getQueryCache()
          .getAll()
          .every((query) => query.state.status !== 'error'),
      ).toBe(true);
    });
  });
}

const works: PortfolioWorksRouteState = {
  q: 'glass bowl',
  category,
  material: 'Glass',
  sort: 'oldest',
};
catalogTests<PortfolioWorksRouteState>({
  path: '/api/works',
  limit: 12,
  initial: works,
  params: { q: 'glass bowl', category, materials: 'Glass', sort: 'oldest' },
  changes: [
    {
      name: 'query',
      state: { ...works, q: 'bronze vessel' },
      param: 'q',
      value: 'bronze vessel',
    },
    {
      name: 'category',
      state: { ...works, category: '3c03a90b-4e8e-4a3c-8f5f-7cf4f7f3d7d2' },
      param: 'category',
      value: '3c03a90b-4e8e-4a3c-8f5f-7cf4f7f3d7d2',
    },
    {
      name: 'material',
      state: { ...works, material: 'Bronze' },
      param: 'materials',
      value: 'Bronze',
    },
    {
      name: 'sort',
      state: { ...works, sort: 'newest' },
      param: 'sort',
      value: 'newest',
    },
  ],
  useCatalog: (state) => {
    const query = usePortfolioWorks(state);
    return { ...query, ids: query.items.map((item) => item.work.id) };
  },
  id: (index) => work(index).id,
  page: (indexes, page, hasMore) => ({
    works: indexes.map((index) => ({ work: work(index), author: author(1) })),
    pagination: { page, limit: 12, hasMore },
  }),
});
const authors: PortfolioAuthorsRouteState = {
  q: 'pixel',
  tag: 'ceramic',
  city: 'Minsk',
  sort: 'name',
};
catalogTests<PortfolioAuthorsRouteState>({
  path: '/api/authors',
  limit: 8,
  initial: authors,
  params: { q: 'pixel', tag: 'ceramic', city: 'Minsk', sort: 'name' },
  changes: [
    {
      name: 'query',
      state: { ...authors, q: 'clay' },
      param: 'q',
      value: 'clay',
    },
    {
      name: 'tag',
      state: { ...authors, tag: 'textile' },
      param: 'tag',
      value: 'textile',
    },
    {
      name: 'city',
      state: { ...authors, city: 'Grodno' },
      param: 'city',
      value: 'Grodno',
    },
    {
      name: 'sort',
      state: { ...authors, sort: 'added' },
      param: 'sort',
      value: 'added',
    },
  ],
  useCatalog: (state) => {
    const query = usePortfolioAuthors(state);
    return { ...query, ids: query.items.map((item) => item.author.id) };
  },
  id: (index) => author(index).id,
  page: (indexes, page, hasMore) => ({
    authors: indexes.map((index) => ({ author: author(index), workCount: 1 })),
    pagination: { page, limit: 8, hasMore },
  }),
});
