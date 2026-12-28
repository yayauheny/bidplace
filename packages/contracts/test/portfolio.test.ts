import { describe, expect, it } from 'vitest';
import {
  portfolioCabinetWorksQuerySchema,
  portfolioWorksQuerySchema,
  sellerProfileCreateRequestSchema,
  sellerProfileUpdateRequestSchema,
  productWriteRequestSchema,
  productUpdateRequestSchema,
  storyWriteRequestSchema,
} from '../src';

const id = '10000000-0000-4000-8000-000000000099';

describe('direct catalog and drafts', () => {
  it('creates a resumable partial author and requires the current version to update', () => {
    expect(sellerProfileCreateRequestSchema.parse({})).toEqual({});
    expect(
      sellerProfileUpdateRequestSchema.parse({
        expectedVersion: 0,
        biography: 'Bio',
      }),
    ).toEqual({ expectedVersion: 0, biography: 'Bio' });
    expect(
      sellerProfileUpdateRequestSchema.safeParse({ fullName: 'Author' })
        .success,
    ).toBe(false);
    expect(
      sellerProfileUpdateRequestSchema.safeParse({
        expectedVersion: 0,
        country: 'INVALID',
      }).success,
    ).toBe(false);
  });
  it('accepts free-text materials and uniqueness and requires version for updates', () => {
    expect(productWriteRequestSchema.parse({ title: 'Personal item' })).toEqual({ title: 'Personal item' });
    expect(
      productWriteRequestSchema.parse({
        materials: 'Clay',
        technique: 'Handmade',
        uniqueness: '1 of 5',
      }),
    ).toMatchObject({
      materials: 'Clay',
      technique: 'Handmade',
      uniqueness: '1 of 5',
    });
    expect(productUpdateRequestSchema.safeParse({ title: 'New' }).success).toBe(
      false,
    );
    expect(
      productWriteRequestSchema.safeParse({ uniqueness: 'x'.repeat(241) })
        .success,
    ).toBe(false);
    expect(
      productWriteRequestSchema.safeParse({ materialTermIds: [id] }).success,
    ).toBe(false);
  });
  it('keeps bounded, typed story blocks under the single work version', () => {
    const blocks = [
      { type: 'HEADING', text: 'Making it' },
      { type: 'IMAGE', mediaAssetId: id },
      { type: 'PARAGRAPH', text: 'Clay' },
    ];
    expect(
      storyWriteRequestSchema.parse({ expectedVersion: 3, blocks }),
    ).toEqual({ expectedVersion: 3, blocks });
    expect(
      storyWriteRequestSchema.safeParse({ storyToken: 3, blocks }).success,
    ).toBe(false);
    expect(
      storyWriteRequestSchema.safeParse({
        expectedVersion: 3,
        blocks: Array(21).fill(blocks[0]),
      }).success,
    ).toBe(false);
    expect(
      storyWriteRequestSchema.safeParse({
        expectedVersion: 3,
        blocks: Array(6).fill(blocks[1]),
      }).success,
    ).toBe(false);
  });
  it('accepts useful bounded pagination and category filters without term IDs', () => {
    expect(portfolioCabinetWorksQuerySchema.parse({})).toEqual({
      page: 1,
      limit: 20,
    });
    expect(
      portfolioWorksQuerySchema.parse({ categories: `${id},${id}` }).categories,
    ).toEqual([id, id]);
    expect(portfolioWorksQuerySchema.parse({ category: id }).category).toBe(id);
    expect(
      portfolioWorksQuerySchema.safeParse({ categories: [] }).success,
    ).toBe(false);
    expect(
      portfolioWorksQuerySchema.safeParse({ categories: Array(21).fill(id) })
        .success,
    ).toBe(false);
    expect(
      portfolioWorksQuerySchema.safeParse({ materialId: id }).success,
    ).toBe(false);
  });
});
