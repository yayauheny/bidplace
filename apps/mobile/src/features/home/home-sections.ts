import type { portfolioHomeResponseSchema } from '@bidplace/contracts';
import type { z } from 'zod';
type PortfolioHomeResponse = z.infer<typeof portfolioHomeResponseSchema>;
export type HomeWorkItem = PortfolioHomeResponse['newWorks'][number];
export type HomeAuthor = Pick<
  PortfolioHomeResponse['newAuthors'][number],
  'slug' | 'fullName' | 'profilePhotoUrl'
> & { discipline?: string | null };
export function homeSectionPlan(
  data: PortfolioHomeResponse | null | undefined,
) {
  const works = data?.newWorks ?? [];
  const authors = data?.newAuthors ?? [];
  return {
    works,
    authors,
    showWorks: works.length > 0,
    showAuthors: authors.length > 0,
    showAuthorsLink: authors.length === 0 && works.length > 0,
    showEmpty: !works.length && !authors.length,
  };
}
