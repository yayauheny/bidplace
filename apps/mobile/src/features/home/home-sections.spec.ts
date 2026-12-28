import { expect, it } from 'vitest';
import { homeSectionPlan } from './home-sections';
it('shows a real empty home without a fabricated curated work', () => {
  expect(homeSectionPlan(undefined)).toEqual({
    works: [],
    authors: [],
    showWorks: false,
    showAuthors: false,
    showAuthorsLink: false,
    showEmpty: true,
  });
});
