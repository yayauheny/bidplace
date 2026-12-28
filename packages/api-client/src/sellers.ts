import {
  sellerProductListResponseSchema,
  sellerProductDetailResponseSchema,
  sellerProfileCreateRequestSchema,
  sellerProfileResponseSchema,
  sellerProfileUpdateRequestSchema,
  versionRequestSchema,
  sellerProductsQuerySchema,
  type SellerProfileCreateRequest,
  type SellerProfileUpdateRequest,
} from '@bidplace/contracts';
import { parseRequest } from './errors/parse-request';
import { requestJson, type RequestContext } from './request';

export function createSellersClient(context: RequestContext) {
  return {
    getMyProfile() {
      return requestJson(
        context,
        '/api/seller/profile',
        sellerProfileResponseSchema,
      );
    },
    listProducts(query?: { page?: number; limit?: number }) {
      return requestJson(
        context,
        '/api/seller/products',
        sellerProductListResponseSchema,
        { query: sellerProductsQuerySchema.parse(query ?? {}) },
      );
    },
    getProduct(id: string) {
      return requestJson(
        context,
        `/api/seller/products/${id}`,
        sellerProductDetailResponseSchema,
      );
    },
    createProfile(input: SellerProfileCreateRequest) {
      return requestJson(
        context,
        '/api/seller/profile',
        sellerProfileResponseSchema,
        {
          method: 'POST',
          body: parseRequest(sellerProfileCreateRequestSchema, input),
        },
      );
    },
    updateProfile(input: SellerProfileUpdateRequest) {
      return requestJson(
        context,
        '/api/seller/profile',
        sellerProfileResponseSchema,
        {
          method: 'PATCH',
          body: parseRequest(sellerProfileUpdateRequestSchema, input),
        },
      );
    },
    withdrawProfile(expectedVersion: number) {
      return requestJson(
        context,
        '/api/seller/profile/withdraw',
        sellerProfileResponseSchema,
        {
          method: 'POST',
          body: parseRequest(versionRequestSchema, { expectedVersion }),
        },
      );
    },
  };
}
