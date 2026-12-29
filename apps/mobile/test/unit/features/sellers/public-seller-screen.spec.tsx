/** @vitest-environment jsdom */
import { expect, it } from 'vitest';

import {
  author,
  authorPage,
  authorPath,
  clickButton,
  firstWork,
  mountCatalog,
} from '../../../support/public-author-screen';
import { PublicSellerScreen } from '../../../../src/features/sellers/public-seller-screen';
import { waitFor } from '../../../support/dom';

function openGallery(next: () => Response) {
  const pages: number[] = [];
  const { container } = mountCatalog(
    <PublicSellerScreen slug={author.slug} />,
    (url) => {
      if (url.pathname !== authorPath) return;
      const page = Number(url.searchParams.get('page'));
      pages.push(page);
      return page === 1 ? authorPage(page, [firstWork], true) : next();
    },
  );
  const titles = () =>
    [...container.querySelectorAll('article')].map((card) => card.textContent);
  return { container, pages, titles };
}

it('keeps already-loaded cards on a temporary page failure and retries only the overlapping page', async () => {
  const secondWork = {
    ...firstWork,
    work: {
      ...firstWork.work,
      id: '22222222-2222-4222-8222-222222222222',
      publicId: 'w0000000002',
      sharePath: '/works/w0000000002',
      title: 'Second bowl',
    },
  };
  let offline = true;
  const { container, pages, titles } = openGallery(() =>
    offline
      ? Response.json(
          { code: 'unavailable', message: 'Temporary page failure' },
          { status: 503 },
        )
      : authorPage(2, [firstWork, secondWork], false),
  );
  await waitFor(() => expect(titles()).toEqual([firstWork.work.title]));
  clickButton(container, 'Смотреть все');
  await waitFor(() => expect(container.textContent).toContain('Повторить'));
  expect(titles()).toEqual([firstWork.work.title]);
  // Automatic retries may vary; every request after the first must still target page two.
  expect(pages.length).toBeGreaterThan(1);
  expect(pages.slice(1).every((page) => page === 2)).toBe(true);
  const beforeRetry = pages.length;
  offline = false;
  clickButton(container, 'Повторить');
  await waitFor(() =>
    expect(titles()).toEqual([firstWork.work.title, secondWork.work.title]),
  );
  expect(pages.slice(beforeRetry)).toEqual([2]);
});

it.each([403, 404])(
  'hides the previously visible author and works after an authoritative %s',
  async (status) => {
    const { container, pages, titles } = openGallery(() =>
      Response.json(
        {
          code: status === 403 ? 'forbidden' : 'not_found',
          message: 'Unavailable',
        },
        { status },
      ),
    );
    await waitFor(() => {
      expect(container.textContent).toContain(author.fullName);
      expect(titles()).toEqual([firstWork.work.title]);
    });
    clickButton(container, 'Смотреть все');
    await waitFor(() =>
      expect(container.textContent).toContain('Автор не найден'),
    );
    expect(pages).toEqual([1, 2]);
    expect(container.textContent).not.toContain(author.fullName);
    expect(titles()).toEqual([]);
    expect(container.textContent).not.toContain(firstWork.work.title);
  },
);
