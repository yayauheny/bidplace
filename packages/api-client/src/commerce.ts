import type { z } from 'zod';

import {
  type AdminOrderOutcomeRequest,
  type AdminRemoveListingRequest,
  type CreateListingRequest,
  type CreateReportRequest,
  type FailOrderRequest,
  type OrdersListQuery,
  type PlaceBidRequest,
  type PurchaseRequest,
  type ResolveReportRequest,
  type UserContactsRequest,
  adminOrderOutcomeRequestSchema,
  adminRemovedListingSchema,
  authorCancelledListingSchema,
  commerceAvailabilitySchema,
  createdListingSchema,
  placeBidResponseSchema,
  purchaseResponseSchema,
  adminRemoveListingRequestSchema,
  adminReviewOrdersQuerySchema,
  adminReviewOrdersResponseSchema,
  adminReportsQuerySchema,
  adminReportsResponseSchema,
  bidHistoryResponseSchema,
  createListingRequestSchema,
  createReportRequestSchema,
  failOrderRequestSchema,
  orderDetailSchema,
  orderReceiptDataSchema,
  orderNoteRequestSchema,
  ordersListQuerySchema,
  ordersListResponseSchema,
  placeBidRequestSchema,
  publicLotSchema,
  purchaseRequestSchema,
  reportSchema,
  resolveReportRequestSchema,
  userContactsRequestSchema,
  userContactsResponseSchema,
} from '@bidplace/contracts';

import { parseRequest } from './errors/parse-request';
import {
  requestJson,
  signalRequestOptions,
  type ReadCallOptions,
  type RequestContext,
} from './request';

type OrderNoteRequest = z.infer<typeof orderNoteRequestSchema>;
type AdminReportsQuery = z.input<typeof adminReportsQuerySchema>;

export function createCommerceClient(context: RequestContext) {
  return {
    getAvailability(options?: ReadCallOptions) {
      return requestJson(
        context,
        '/api/commerce/availability',
        commerceAvailabilitySchema,
        signalRequestOptions(options),
      );
    },
    createListing(workId: string, input: CreateListingRequest) {
      return requestJson(
        context,
        `/api/works/${workId}/listings`,
        createdListingSchema,
        {
          method: 'POST',
          body: parseRequest(createListingRequestSchema, input),
        },
      );
    },
    cancelListing(id: string) {
      return requestJson(
        context,
        `/api/listings/${id}/cancel`,
        authorCancelledListingSchema,
        { method: 'POST' },
      );
    },
    removeListing(id: string, input: AdminRemoveListingRequest) {
      return requestJson(
        context,
        `/api/admin/listings/${id}/remove`,
        adminRemovedListingSchema,
        {
          method: 'POST',
          body: parseRequest(adminRemoveListingRequestSchema, input),
        },
      );
    },
    getLot(publicId: string, options?: ReadCallOptions) {
      return requestJson(
        context,
        `/api/works/${publicId}/lot`,
        publicLotSchema.nullable(),
        signalRequestOptions(options),
      );
    },
    listBids(id: string, options?: ReadCallOptions) {
      return requestJson(
        context,
        `/api/listings/${id}/bids`,
        bidHistoryResponseSchema,
        signalRequestOptions(options),
      );
    },
    placeBid(id: string, input: PlaceBidRequest) {
      return requestJson(
        context,
        `/api/listings/${id}/bids`,
        placeBidResponseSchema,
        {
          method: 'POST',
          body: parseRequest(placeBidRequestSchema, input),
        },
      );
    },
    purchase(id: string, input: PurchaseRequest) {
      return requestJson(
        context,
        `/api/listings/${id}/purchase`,
        purchaseResponseSchema,
        {
          method: 'POST',
          body: parseRequest(purchaseRequestSchema, input),
        },
      );
    },
    listOrders(query: OrdersListQuery, options?: ReadCallOptions) {
      return requestJson(context, '/api/me/orders', ordersListResponseSchema, {
        query: parseRequest(ordersListQuerySchema, query),
        ...signalRequestOptions(options),
      });
    },
    getOrder(publicId: string, options?: ReadCallOptions) {
      return requestJson(
        context,
        `/api/orders/${publicId}`,
        orderDetailSchema,
        signalRequestOptions(options),
      );
    },
    getOrderReceiptData(publicId: string, options?: ReadCallOptions) {
      return requestJson(
        context,
        `/api/orders/${publicId}/receipt-data`,
        orderReceiptDataSchema,
        signalRequestOptions(options),
      );
    },
    completeOrder(publicId: string) {
      return requestJson(
        context,
        `/api/orders/${publicId}/complete`,
        orderDetailSchema,
        { method: 'POST' },
      );
    },
    failOrder(publicId: string, input: FailOrderRequest) {
      return requestJson(
        context,
        `/api/orders/${publicId}/fail`,
        orderDetailSchema,
        {
          method: 'POST',
          body: parseRequest(failOrderRequestSchema, input),
        },
      );
    },
    updateOrderNote(publicId: string, input: OrderNoteRequest) {
      return requestJson(
        context,
        `/api/orders/${publicId}/note`,
        orderDetailSchema,
        {
          method: 'PUT',
          body: parseRequest(orderNoteRequestSchema, input),
        },
      );
    },
    setOrderOutcome(publicId: string, input: AdminOrderOutcomeRequest) {
      return requestJson(
        context,
        `/api/admin/orders/${publicId}/outcome`,
        orderDetailSchema,
        {
          method: 'POST',
          body: parseRequest(adminOrderOutcomeRequestSchema, input),
        },
      );
    },
    createOrderReport(publicId: string, input: CreateReportRequest) {
      return requestJson(
        context,
        `/api/orders/${publicId}/reports`,
        reportSchema,
        {
          method: 'POST',
          body: parseRequest(createReportRequestSchema, input),
        },
      );
    },
    listReviewOrders(
      query: z.input<typeof adminReviewOrdersQuerySchema> = {},
      options?: ReadCallOptions,
    ) {
      return requestJson(
        context,
        '/api/admin/orders/review',
        adminReviewOrdersResponseSchema,
        {
          query: parseRequest(adminReviewOrdersQuerySchema, query),
          ...signalRequestOptions(options),
        },
      );
    },
    listReports(query: AdminReportsQuery = {}, options?: ReadCallOptions) {
      return requestJson(
        context,
        '/api/admin/reports',
        adminReportsResponseSchema,
        {
          query: parseRequest(adminReportsQuerySchema, query),
          ...signalRequestOptions(options),
        },
      );
    },
    resolveReport(id: string, input: ResolveReportRequest) {
      return requestJson(
        context,
        `/api/admin/reports/${id}/resolve`,
        reportSchema,
        {
          method: 'POST',
          body: parseRequest(resolveReportRequestSchema, input),
        },
      );
    },
    getContacts(options?: ReadCallOptions) {
      return requestJson(
        context,
        '/api/me/contacts',
        userContactsResponseSchema,
        signalRequestOptions(options),
      );
    },
    updateContacts(input: UserContactsRequest, options?: ReadCallOptions) {
      return requestJson(
        context,
        '/api/me/contacts',
        userContactsResponseSchema,
        {
          method: 'PUT',
          body: parseRequest(userContactsRequestSchema, input),
          ...signalRequestOptions(options),
        },
      );
    },
  };
}
