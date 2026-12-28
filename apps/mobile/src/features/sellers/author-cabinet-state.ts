import type { PortfolioCabinetWorksResponse } from '@bidplace/contracts';
import { uniqueCatalogItems } from '../discovery/catalog-pagination';
export const AUTHOR_CABINET_PAGE_SIZE = 20;
export function authorCabinetWorksFromPages(
  pages: PortfolioCabinetWorksResponse[],
) {
  return uniqueCatalogItems(
    pages.flatMap((page) => page.works),
    (work) => work.id,
  );
}
export function authorCabinetWorkState(input: {
  status: string;
  publicationReady?: boolean;
  moderationMessage?: string | null;
}) {
  if (input.status === 'ARCHIVED') return 'Скрыто';
  if (input.status === 'APPROVED')
    return input.publicationReady ? 'Опубликовано' : 'Подготовка публикации';
  if (input.status === 'PENDING_REVIEW') return 'На модерации';
  if (input.status === 'DRAFT' && input.moderationMessage)
    return 'Нужны правки';
  return 'Черновик';
}
export function authorCabinetPrimaryAction(input: {
  status: string;
  isSuspended: boolean;
}) {
  return input.isSuspended || input.status !== 'DRAFT'
    ? 'Открыть'
    : 'Редактировать';
}
export function authorCabinetVisibilityActions(input: {
  status: string;
  isSuspended: boolean;
}) {
  return {
    canHide: !input.isSuspended && input.status === 'APPROVED',
    canRestore: !input.isSuspended && input.status === 'ARCHIVED',
  };
}
