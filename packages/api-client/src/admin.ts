import {
  adminQueueQuerySchema,
  adminHistoryQuerySchema,
  adminHistoryResponseSchema,
  adminModerationSummariesSchema,
  adminSellerDetailSchema,
  adminProductDetailSchema,
  adminProductStatusUpdateRequestSchema,
  adminProductStatusResponseSchema,
  adminSellerStatusResponseSchema,
  adminSellerStatusUpdateRequestSchema,
  adminUserCardSchema,
  adminUserRevokeSessionsRequestSchema,
  adminUserStatusResponseSchema,
  adminUserStatusUpdateRequestSchema,
  adminUserTradeBlockRequestSchema,
  adminUsersLookupQuerySchema,
  adminUsersLookupResponseSchema,
  type AdminQueueQuery,
  type AdminProductStatusUpdateRequest,
  type AdminSellerStatusUpdateRequest,
  type AdminUserRevokeSessionsRequest,
  type AdminUserStatusUpdateRequest,
  type AdminUserTradeBlockRequest,
  type AdminUsersLookupQuery,
} from '@bidplace/contracts';
import {
  requestBlob,
  requestJson,
  signalRequestOptions,
  type ReadCallOptions,
  type RequestContext,
} from './request';
import { parseRequest } from './errors/parse-request';

export function createAdminClient(context: RequestContext) {
  return {
    listSellerSummaries(
      query: Partial<AdminQueueQuery> = {},
      options?: ReadCallOptions,
    ) {
      return requestJson(
        context,
        '/api/admin/seller-profiles/summary',
        adminModerationSummariesSchema,
        {
          query: parseRequest(adminQueueQuerySchema, query),
          ...signalRequestOptions(options),
        },
      );
    },
    listProductSummaries(
      query: Partial<AdminQueueQuery> = {},
      options?: ReadCallOptions,
    ) {
      return requestJson(
        context,
        '/api/admin/products/summary',
        adminModerationSummariesSchema,
        {
          query: parseRequest(adminQueueQuerySchema, query),
          ...signalRequestOptions(options),
        },
      );
    },
    getSellerDetail(id: string, options?: ReadCallOptions) {
      return requestJson(
        context,
        `/api/admin/seller-profiles/${id}`,
        adminSellerDetailSchema,
        signalRequestOptions(options),
      );
    },
    getProductDetail(id: string, options?: ReadCallOptions) {
      return requestJson(
        context,
        `/api/admin/products/${id}`,
        adminProductDetailSchema,
        signalRequestOptions(options),
      );
    },
    getSellerHistory(
      id: string,
      query: { limit?: number; cursor?: string } = {},
      options?: ReadCallOptions,
    ) {
      return requestJson(
        context,
        `/api/admin/seller-profiles/${id}/history`,
        adminHistoryResponseSchema,
        {
          query: parseRequest(adminHistoryQuerySchema, query),
          ...signalRequestOptions(options),
        },
      );
    },
    getProductHistory(
      id: string,
      query: { limit?: number; cursor?: string } = {},
      options?: ReadCallOptions,
    ) {
      return requestJson(
        context,
        `/api/admin/products/${id}/history`,
        adminHistoryResponseSchema,
        {
          query: parseRequest(adminHistoryQuerySchema, query),
          ...signalRequestOptions(options),
        },
      );
    },
    getProductImage(assetId: string, options?: ReadCallOptions) {
      return requestBlob(
        context,
        `/api/images/${assetId}`,
        signalRequestOptions(options),
      );
    },
    updateSellerStatus(id: string, input: AdminSellerStatusUpdateRequest) {
      return requestJson(
        context,
        `/api/admin/seller-profiles/${id}/status`,
        adminSellerStatusResponseSchema,
        {
          method: 'PATCH',
          body: parseRequest(adminSellerStatusUpdateRequestSchema, input),
        },
      );
    },
    updateProductStatus(id: string, input: AdminProductStatusUpdateRequest) {
      return requestJson(
        context,
        `/api/admin/products/${id}/status`,
        adminProductStatusResponseSchema,
        {
          method: 'PATCH',
          body: parseRequest(adminProductStatusUpdateRequestSchema, input),
        },
      );
    },
    lookupUsers(query: AdminUsersLookupQuery, options?: ReadCallOptions) {
      return requestJson(
        context,
        '/api/admin/users',
        adminUsersLookupResponseSchema,
        {
          query: parseRequest(adminUsersLookupQuerySchema, query),
          ...signalRequestOptions(options),
        },
      );
    },
    getUserCard(id: string, options?: ReadCallOptions) {
      return requestJson(
        context,
        `/api/admin/users/${id}`,
        adminUserCardSchema,
        signalRequestOptions(options),
      );
    },
    updateUserStatus(id: string, input: AdminUserStatusUpdateRequest) {
      return requestJson(
        context,
        `/api/admin/users/${id}/status`,
        adminUserStatusResponseSchema,
        {
          method: 'PATCH',
          body: parseRequest(adminUserStatusUpdateRequestSchema, input),
        },
      );
    },
    updateTradeBlock(id: string, input: AdminUserTradeBlockRequest) {
      return requestJson(
        context,
        `/api/admin/users/${id}/trade-block`,
        adminUserStatusResponseSchema,
        {
          method: 'PATCH',
          body: parseRequest(adminUserTradeBlockRequestSchema, input),
        },
      );
    },
    revokeUserSessions(id: string, input: AdminUserRevokeSessionsRequest) {
      return requestJson(
        context,
        `/api/admin/users/${id}/revoke-sessions`,
        adminUserStatusResponseSchema,
        {
          method: 'POST',
          body: parseRequest(adminUserRevokeSessionsRequestSchema, input),
        },
      );
    },
  };
}
