/**
 * @vitest-environment jsdom
 */
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// theme-provider imports expo-router, which is not importable in jsdom tests.
vi.mock('expo-router', () => ({
  DefaultTheme: { colors: {} },
  ThemeProvider: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
}));

type WorkItem = { work: { id: string; title: string } };
type AuthorItem = {
  author: {
    slug: string;
    profilePhotoUrl: string | null;
    discipline: string | null;
    fullName: string;
  };
};

const worksState = vi.hoisted(() => ({
  items: [] as WorkItem[],
  hasNextPage: false,
  isFetchingNextPage: false,
  isPending: false,
  isError: false,
  isFetchNextPageError: false,
  fetchNextPage: vi.fn(async () => undefined),
  refetch: vi.fn(async () => undefined),
  receivedQuery: null as unknown,
}));

const authorsState = vi.hoisted(() => ({
  items: [] as AuthorItem[],
  hasNextPage: false,
  isFetchingNextPage: false,
  isPending: false,
  isError: false,
  isFetchNextPageError: false,
  fetchNextPage: vi.fn(async () => undefined),
  refetch: vi.fn(async () => undefined),
  receivedQuery: null as unknown,
}));

vi.mock('react-native', () => ({
  View: ({
    children,
    accessibilityRole,
  }: {
    children?: ReactNode;
    accessibilityRole?: string;
  }) => createElement('div', { role: accessibilityRole }, children),
}));

vi.mock('../../../../src/components/figma/FigmaButton', () => ({
  FigmaButton: ({
    label,
    loading = false,
    onPress,
  }: {
    label: string;
    loading?: boolean;
    onPress: () => void;
  }) =>
    createElement(
      'button',
      {
        type: 'button',
        disabled: loading,
        onClick: onPress,
      },
      label,
    ),
}));

vi.mock('../../../../src/components/figma/WorkCoverCardGrid', () => ({
  WorkCoverCardGrid: ({ items }: { items: WorkItem[] }) =>
    createElement(
      'ul',
      null,
      items.map((item) =>
        createElement('li', { key: item.work.id }, item.work.title),
      ),
    ),
}));

vi.mock('../../../../src/features/search/AuthorSearchRow', () => ({
  AuthorSearchRow: ({ slug }: { slug: string }) =>
    createElement('article', null, slug),
}));

vi.mock('../../../../src/components/shared/InfrastructureErrorState', () => ({
  InfrastructureErrorState: ({ onRetry }: { onRetry: () => void }) =>
    createElement('button', { type: 'button', onClick: onRetry }, 'Повторить'),
}));

vi.mock('../../../../src/components/ui/PageState', () => ({
  PageState: ({ title }: { title: string }) => createElement('p', null, title),
}));

vi.mock('../../../../src/features/products/use-portfolio-works', () => ({
  usePortfolioWorks: (query: unknown) => {
    worksState.receivedQuery = query;
    return worksState;
  },
}));

vi.mock('../../../../src/features/sellers/use-portfolio-authors', () => ({
  usePortfolioAuthors: (query: unknown) => {
    authorsState.receivedQuery = query;
    return authorsState;
  },
}));

import { AuthorsPane } from '../../../../src/features/explore/AuthorsPane';
import { WorksPane } from '../../../../src/features/explore/WorksPane';

const workItem: WorkItem = { work: { id: 'work-1', title: 'Ваза' } };
const authorItem: AuthorItem = {
  author: {
    slug: 'ada',
    profilePhotoUrl: null,
    discipline: 'Керамика',
    fullName: 'Ada Glass',
  },
};

const panes = [
  {
    name: 'works',
    state: worksState,
    query: { q: 'glass bowl', sort: 'oldest', material: 'Clay' },
    node: () =>
      createElement(WorksPane, {
        state: { q: 'glass bowl', sort: 'oldest', material: 'Clay' },
      }),
    content: 'Ваза',
  },
  {
    name: 'authors',
    state: authorsState,
    query: { q: 'maker', sort: 'name', city: 'Minsk' },
    node: () =>
      createElement(AuthorsPane, {
        state: { q: 'maker', sort: 'name', city: 'Minsk' },
      }),
    content: 'ada',
  },
];

describe.each(panes)('$name search pane', ({ state, node, content, query }) => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    worksState.items = [workItem];
    authorsState.items = [authorItem];
    Object.assign(state, {
      hasNextPage: false,
      isFetchingNextPage: false,
      isPending: false,
      isError: false,
      isFetchNextPageError: false,
      receivedQuery: null,
    });
    state.fetchNextPage.mockClear();
    state.refetch.mockClear();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function render() {
    act(() => root.render(node()));
  }

  function button(label: string) {
    return [...container.querySelectorAll('button')].find(
      (item) => item.textContent === label,
    );
  }

  it('renders results, allows loading the next page, and prevents duplicate loading', () => {
    render();
    expect(container.textContent).toContain(content);
    expect(state.receivedQuery).toEqual(query);
    expect(button('Показать ещё')).toBeUndefined();
    expect(state.fetchNextPage).not.toHaveBeenCalled();

    state.hasNextPage = true;
    render();
    expect(button('Показать ещё')?.disabled).toBe(false);
    act(() => button('Показать ещё')?.click());
    expect(state.fetchNextPage).toHaveBeenCalledTimes(1);

    state.isFetchingNextPage = true;
    render();
    expect(button('Показать ещё')?.disabled).toBe(true);
    act(() => button('Показать ещё')?.click());
    expect(state.fetchNextPage).toHaveBeenCalledTimes(1);

    state.hasNextPage = false;
    state.isFetchingNextPage = false;
    render();
    expect(button('Показать ещё')).toBeUndefined();
  });

  it('shows loading, empty, and initial error states with retry instead of stale results', () => {
    state.isPending = true;
    render();
    expect(container.querySelector('[role="progressbar"]')).not.toBeNull();
    expect(container.textContent).not.toContain(content);
    expect(button('Показать ещё')).toBeUndefined();

    state.isPending = false;
    state.items = [];
    render();
    expect(container.textContent).toContain('Ничего не найдено');
    expect(container.textContent).not.toContain(content);

    state.isError = true;
    render();
    expect(button('Повторить')).toBeTruthy();
    expect(container.textContent).not.toContain('Ничего не найдено');
    expect(button('Показать ещё')).toBeUndefined();
    act(() => button('Повторить')?.click());
    expect(state.refetch).toHaveBeenCalledTimes(1);
    expect(state.fetchNextPage).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'keeps cached results and retries the failed request (next page: %s)',
    (nextPage) => {
      state.hasNextPage = true;
      state.isError = true;
      state.isFetchNextPageError = nextPage;
      render();
      expect(container.textContent).toContain(content);
      expect(Boolean(button('Показать ещё'))).toBe(!nextPage);
      expect(button('Повторить')).toBeTruthy();
      act(() => button('Повторить')?.click());
      expect(state.fetchNextPage).toHaveBeenCalledTimes(nextPage ? 1 : 0);
      expect(state.refetch).toHaveBeenCalledTimes(nextPage ? 0 : 1);
    },
  );
});
