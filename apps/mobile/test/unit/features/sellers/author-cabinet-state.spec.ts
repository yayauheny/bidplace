import { describe, it, expect } from 'vitest';
import {
  authorCabinetWorkState,
  authorCabinetPrimaryAction,
  authorCabinetVisibilityActions,
} from '../../../../src/features/sellers/author-cabinet-state';
describe('current work status in cabinet', () => {
  it('never claims unready media is published', () => {
    expect(
      authorCabinetWorkState({ status: 'APPROVED', publicationReady: false }),
    ).toBe('Подготовка публикации');
    expect(
      authorCabinetWorkState({ status: 'APPROVED', publicationReady: true }),
    ).toBe('Опубликовано');
  });
  it('keeps returned draft editable, pending and suspended read-only', () => {
    expect(
      authorCabinetWorkState({ status: 'DRAFT', moderationMessage: 'reason' }),
    ).toBe('Нужны правки');
    expect(
      authorCabinetPrimaryAction({ status: 'DRAFT', isSuspended: false }),
    ).toBe('Редактировать');
    expect(
      authorCabinetPrimaryAction({
        status: 'PENDING_REVIEW',
        isSuspended: false,
      }),
    ).toBe('Открыть');
    expect(
      authorCabinetVisibilityActions({ status: 'ARCHIVED', isSuspended: true }),
    ).toEqual({ canHide: false, canRestore: false });
    expect(
      authorCabinetVisibilityActions({
        status: 'ARCHIVED',
        isSuspended: false,
      }),
    ).toEqual({ canHide: false, canRestore: true });
  });
});
