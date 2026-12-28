import { describe, expect, it } from 'vitest';
import {
  acceptCreatedContent,
  keepCurrentContent,
  canEditCurrentContent,
  draftBase,
  sameContentVersion,
} from '../../../../src/features/sellers/current-content';

describe('current content editor', () => {
  it('does not replace a confirmed submission with an older draft response', () => {
    const submitted = {
      id: 'one',
      contentVersion: 4,
      status: 'PENDING_REVIEW',
    };
    expect(
      keepCurrentContent(submitted, {
        id: 'one',
        contentVersion: 3,
        status: 'DRAFT',
      }),
    ).toBe(submitted);
    expect(
      keepCurrentContent(submitted, {
        id: 'one',
        contentVersion: 5,
        status: 'DRAFT',
      }).contentVersion,
    ).toBe(5);
    expect(
      keepCurrentContent(submitted, {
        id: 'two',
        contentVersion: 1,
        status: 'DRAFT',
      }).id,
    ).toBe('two');
  });

  it('edits only private drafts and matches the exact version the form was based on', () => {
    expect(canEditCurrentContent(undefined)).toBe(true);
    expect(canEditCurrentContent('DRAFT')).toBe(true);
    for (const status of [
      'PENDING_REVIEW',
      'APPROVED',
      'SUSPENDED',
      'ARCHIVED',
    ]) {
      expect(canEditCurrentContent(status)).toBe(false);
    }
    const draft = { id: 'one', contentVersion: 2 };
    expect(draftBase(draft)).toBe('one:2');
    expect(sameContentVersion(draft, 'one:1')).toBe(false);
    expect(sameContentVersion(draft, 'one:2')).toBe(true);
    expect(sameContentVersion(draft, 'two:2')).toBe(false);
  });
});

it('never upgrades a replayed create into an update when another device changed it', () => {
  const local = { title: 'Old draft', materials: 'Canvas' };
  expect(
    acceptCreatedContent({ status: 'DRAFT', contentVersion: 0 }, local, local),
  ).toBe(true);
  expect(
    acceptCreatedContent({ status: 'DRAFT', contentVersion: 1 }, local, {
      ...local,
      title: 'Another device edit',
    }),
  ).toBe(false);
  expect(
    acceptCreatedContent(
      { status: 'PENDING_REVIEW', contentVersion: 2 },
      local,
      local,
    ),
  ).toBe(false);
});
