import {
  portfolioAuthorDetailResponseSchema,
  portfolioAuthorsQuerySchema,
  portfolioAuthorsResponseSchema,
  portfolioCabinetWorksQuerySchema,
  portfolioCabinetWorksResponseSchema,
  portfolioDiscoveryFacetsResponseSchema,
  portfolioHomeResponseSchema,
  portfolioWorkDetailResponseSchema,
  portfolioWorksQuerySchema,
  portfolioWorksResponseSchema,
  sellerProfileResponseSchema,
  productResponseSchema,
  versionRequestSchema,
  type PortfolioAuthorsQuery,
  type PortfolioCabinetWorksQuery,
  type PortfolioWorksQuery,
} from '@bidplace/contracts';
import {
  requestJson,
  signalRequestOptions,
  type ReadCallOptions,
  type RequestContext,
} from './request';
import { parseRequest } from './errors/parse-request';
export function createPortfolioClient(context: RequestContext) {
  const transition = (id: string, action: string, expectedVersion: number) =>
    requestJson(
      context,
      `/api/products/${id}/${action}`,
      productResponseSchema,
      {
        method: 'POST',
        body: parseRequest(versionRequestSchema, { expectedVersion }),
      },
    );
  return {
    home(options?: ReadCallOptions) {
      return requestJson(
        context,
        '/api/portfolio/home',
        portfolioHomeResponseSchema,
        signalRequestOptions(options),
      );
    },
    listWorks(query?: Partial<PortfolioWorksQuery>, options?: ReadCallOptions) {
      return requestJson(context, '/api/works', portfolioWorksResponseSchema, {
        query: portfolioWorksQuerySchema.parse(query ?? {}),
        ...signalRequestOptions(options),
      });
    },
    getWork(publicId: string, options?: ReadCallOptions) {
      return requestJson(
        context,
        `/api/works/${encodeURIComponent(publicId)}`,
        portfolioWorkDetailResponseSchema,
        signalRequestOptions(options),
      );
    },
    facets(options?: ReadCallOptions) {
      return requestJson(
        context,
        '/api/portfolio/facets',
        portfolioDiscoveryFacetsResponseSchema,
        signalRequestOptions(options),
      );
    },
    listAuthors(
      query?: Partial<PortfolioAuthorsQuery>,
      options?: ReadCallOptions,
    ) {
      return requestJson(
        context,
        '/api/authors',
        portfolioAuthorsResponseSchema,
        {
          query: portfolioAuthorsQuerySchema.parse(query ?? {}),
          ...signalRequestOptions(options),
        },
      );
    },
    getAuthor(
      slug: string,
      query?: Partial<PortfolioWorksQuery>,
      options?: ReadCallOptions,
    ) {
      return requestJson(
        context,
        `/api/authors/${encodeURIComponent(slug)}`,
        portfolioAuthorDetailResponseSchema,
        {
          query: portfolioWorksQuerySchema.parse(query ?? {}),
          ...signalRequestOptions(options),
        },
      );
    },
    getAuthorApplication() {
      return requestJson(
        context,
        '/api/author/application',
        sellerProfileResponseSchema,
      );
    },
    submitAuthorApplication(expectedVersion: number) {
      return requestJson(
        context,
        '/api/author/application/submit',
        sellerProfileResponseSchema,
        {
          method: 'POST',
          body: parseRequest(versionRequestSchema, { expectedVersion }),
        },
      );
    },
    listCabinetWorks(query?: Partial<PortfolioCabinetWorksQuery>) {
      return requestJson(
        context,
        '/api/author/cabinet/works',
        portfolioCabinetWorksResponseSchema,
        { query: portfolioCabinetWorksQuerySchema.parse(query ?? {}) },
      );
    },
    hideWork(id: string, expectedVersion: number) {
      return transition(id, 'hide', expectedVersion);
    },
    unhideWork(id: string, expectedVersion: number) {
      return transition(id, 'unhide', expectedVersion);
    },
  };
}
