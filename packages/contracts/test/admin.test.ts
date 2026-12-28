import { describe, expect, it } from 'vitest';
import {
  adminHistoryQuerySchema,
  adminModerationFilterSchema,
  adminModerationSummariesSchema,
  adminProductStatusUpdateRequestSchema,
  adminQueueQuerySchema,
  adminSellerStatusUpdateRequestSchema,
  adminUserRevokeSessionsRequestSchema,
  adminUserStatusUpdateRequestSchema,
  adminUserTradeBlockRequestSchema,
  encodeAdminModerationCursor,
  encodeAdminQueueCursor,
} from '../src/admin';

const now = '2026-12-28T12:00:00.000Z';
const id = '00000000-0000-4000-8000-000000000001';

describe('current admin contracts', () => {
  it('uses a current monotonic review version and reasons instead of revision IDs', () => {
    expect(
      adminSellerStatusUpdateRequestSchema.parse({
        status: 'APPROVED',
        expectedVersion: 2,
      }),
    ).toEqual({ status: 'APPROVED', expectedVersion: 2 });
    expect(
      adminSellerStatusUpdateRequestSchema.safeParse({ status: 'APPROVED' })
        .success,
    ).toBe(false);
    expect(
      adminProductStatusUpdateRequestSchema.safeParse({
        status: 'ARCHIVED',
        expectedVersion: 2,
      }).success,
    ).toBe(false);
    expect(
      adminSellerStatusUpdateRequestSchema.safeParse({
        status: 'DRAFT',
        expectedVersion: 2,
        reason: 'Repair',
      }).success,
    ).toBe(true);
    expect(
      adminProductStatusUpdateRequestSchema.safeParse({
        status: 'REJECTED',
        expectedVersion: 2,
        reason: 'Repair',
      }).success,
    ).toBe(false);
    expect(
      adminProductStatusUpdateRequestSchema.safeParse({
        status: 'APPROVED',
        target: { kind: 'revision', id, updatedAt: now },
      }).success,
    ).toBe(false);
  });
  it('bounds queues and round-trips the timestamp and UUID cursor', () => {
    const cursor = encodeAdminQueueCursor({ updatedAt: now, id });
    expect(adminQueueQuerySchema.parse({ cursor }).filter).toBe(
      'PENDING_REVIEW',
    );
    expect(
      adminQueueQuerySchema.parse({ limit: '100', search: '  Анна  ' }).search,
    ).toBe('Анна');
    expect(
      adminQueueQuerySchema.parse({ search: '   ' }).search,
    ).toBeUndefined();
    for (const input of [
      { cursor: 'bad' },
      { limit: '101' },
      { search: 'а'.repeat(201) },
      { filter: 'REJECTED' },
      { cursor: '' },
    ])
      expect(adminQueueQuerySchema.safeParse(input).success).toBe(false);
    expect(adminModerationFilterSchema.safeParse('DRAFT').success).toBe(true);
    expect(
      adminHistoryQuerySchema.parse({
        cursor: encodeAdminModerationCursor({ createdAt: now, id }),
      }).cursor,
    ).toBeDefined();
    expect(
      adminModerationSummariesSchema.parse({
        items: [
          {
            id,
            label: null,
            status: 'DRAFT',
            contentVersion: 0,
            updatedAt: now,
            publishedAt: null,
            author: null,
            thumbnail: null,
          },
        ],
        nextCursor: null,
      }).items,
    ).toHaveLength(1);
  });
  it('validates manual controls; only session revoke needs a retry key', () => {
    expect(
      adminUserStatusUpdateRequestSchema.safeParse({
        status: 'banned',
        reason: 'Abuse',
      }).success,
    ).toBe(true);
    expect(
      adminUserTradeBlockRequestSchema.safeParse({
        blocked: true,
        reason: 'Review',
      }).success,
    ).toBe(true);
    expect(
      adminUserTradeBlockRequestSchema.safeParse({
        blocked: false,
        reason: 'x'.repeat(256),
      }).success,
    ).toBe(false);
    expect(
      adminUserRevokeSessionsRequestSchema.safeParse({ reason: 'Revoke' })
        .success,
    ).toBe(false);
    expect(
      adminUserRevokeSessionsRequestSchema.safeParse({
        reason: 'Revoke',
        idempotencyKey: 'key-123456',
      }).success,
    ).toBe(true);
  });
});
