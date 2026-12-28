import {
  productResponseSchema,
  productWriteRequestSchema,
  productUpdateRequestSchema,
  storyResponseSchema,
  storyWriteRequestSchema,
  versionRequestSchema,
  type StoryWriteRequest,
  type ProductWriteRequest,
  type ProductUpdateRequest,
} from '@bidplace/contracts';
import { parseRequest } from './errors/parse-request';
import { requestJson, requestEmpty, type RequestContext } from './request';
export function createProductsClient(context: RequestContext) {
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
    create(input: ProductWriteRequest) {
      return requestJson(context, '/api/products', productResponseSchema, {
        method: 'POST',
        body: parseRequest(productWriteRequestSchema, input),
      });
    },
    update(id: string, input: ProductUpdateRequest) {
      return requestJson(
        context,
        `/api/products/${id}`,
        productResponseSchema,
        {
          method: 'PATCH',
          body: parseRequest(productUpdateRequestSchema, input),
        },
      );
    },
    submit(id: string, expectedVersion: number) {
      return transition(id, 'submit', expectedVersion);
    },
    withdraw(id: string, expectedVersion: number) {
      return transition(id, 'withdraw', expectedVersion);
    },
    hide(id: string, expectedVersion: number) {
      return transition(id, 'hide', expectedVersion);
    },
    unhide(id: string, expectedVersion: number) {
      return transition(id, 'unhide', expectedVersion);
    },
    remove(id: string, expectedVersion: number) {
      return requestEmpty(context, `/api/products/${id}`, {
        method: 'DELETE',
        body: parseRequest(versionRequestSchema, { expectedVersion }),
      });
    },
    replaceCreation(id: string, input: StoryWriteRequest) {
      return requestJson(
        context,
        `/api/products/${id}/creation`,
        storyResponseSchema,
        { method: 'PUT', body: parseRequest(storyWriteRequestSchema, input) },
      );
    },
  };
}
