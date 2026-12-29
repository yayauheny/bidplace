import { useQueryClient } from '@tanstack/react-query';
import type { PublicLot, User } from '@bidplace/contracts';
import {
  authKeys,
  commerceKeys,
  invalidateWorkSurfaces,
} from '../../lib/query-cache';
import { useApiClient } from '../../providers/api-provider';
import { AdminReasonAction } from './AdminReasonAction';

export function AdminRemoveListing({
  publicId,
  listingId,
}: {
  publicId: string;
  listingId: string;
}) {
  const client = useQueryClient(),
    api = useApiClient();
  const viewer = client.getQueryData<User>(authKeys.session);
  const key = commerceKeys.lot(publicId, viewer?.id ?? null);
  function isCurrent() {
    const state = client.getQueryState<PublicLot | null>(key);
    const lot = state?.data;
    return (
      state?.status === 'success' &&
      lot?.id === listingId &&
      lot.viewer?.role === 'admin' &&
      (lot.effectiveStatus === 'SCHEDULED' || lot.effectiveStatus === 'LIVE')
    );
  }
  return (
    <AdminReasonAction
      key={listingId}
      requireVerifiedEmail={false}
      label="Снять лот"
      description={`Снять лот ${listingId} с работы ${publicId}. Новые ставки и покупки станут недоступны.`}
      isCurrent={isCurrent}
      apply={(reason) => api.commerce.removeListing(listingId, { reason })}
      refresh={() => invalidateWorkSurfaces(client, { publicId })}
    />
  );
}
