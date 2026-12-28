import { ApiClientError } from '@bidplace/api-client';
import type { SellerProfileResponse } from '@bidplace/contracts';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';

import {
  canWritePrivateCache,
  currentAuthEpoch,
  sellerKeys,
} from '../../lib/query-cache';
import { useApiClient } from '../../providers/api-provider';
import { normalizeInstagram, normalizeTelegram } from './contact-normalization';
import type { ProfileFields } from './seller-profile-steps';
import { keepCurrentContent } from './current-content';

export const sellerProfileQueryKey = sellerKeys.profile;

// One shared option set for every ['seller', 'profile'] consumer, so dock,
// account, cabinet and the editor deduplicate on a single request.
export const sellerProfileStaleMs = 60_000;
export const sellerProfileGcMs = 5 * 60_000;

export async function fetchSellerProfile(
  api: { getMyProfile(): Promise<SellerProfileResponse> },
  queryClient: QueryClient,
): Promise<SellerProfileResponse | null> {
  const epoch = currentAuthEpoch(queryClient);
  let result: SellerProfileResponse | null;
  try {
    result = await api.getMyProfile();
  } catch (error) {
    // Known absence is cached as null so remounting consumers do not refetch
    // on every open; network errors and 401 stay errors and never read as
    // "the author profile is absent".
    if (error instanceof ApiClientError && error.kind === 'not_found') {
      result = null;
    } else {
      throw error;
    }
  }
  if (!canWritePrivateCache(queryClient, epoch)) {
    const current = queryClient.getQueryData<SellerProfileResponse | null>(
      sellerProfileQueryKey,
    );
    if (current !== undefined) return current;
    // Absence carries no private payload: when the cache refuses the write
    // (session switched mid-flight), keep the not_found semantics so
    // consumers read "absent" instead of a broken screen. Payload races
    // still throw below and never populate the cache.
    if (result === null) {
      throw new ApiClientError('Seller profile not found', {
        kind: 'not_found',
        status: 404,
      });
    }
    throw new Error('Private cache is closed');
  }
  const previous = queryClient.getQueryData<SellerProfileResponse | null>(
    sellerProfileQueryKey,
  );
  if (
    previous &&
    result &&
    keepCurrentContent(previous.sellerProfile, result.sellerProfile) ===
      previous.sellerProfile
  )
    return previous;
  return result;
}

// Single classification of the shared query state: a current error outranks a
// stale cached null. Absence is a successful null or an actual not_found —
// never null on top of another error (network, 5xx, 401).
export function classifySellerProfileQuery(query: {
  data: SellerProfileResponse | null | undefined;
  isError: boolean;
  error: unknown;
}): { absent: boolean; isError: boolean } {
  const notFound =
    query.isError &&
    query.error instanceof ApiClientError &&
    query.error.kind === 'not_found';
  if (query.isError) return { absent: notFound, isError: !notFound };
  return { absent: query.data === null, isError: false };
}

export const profileFieldOrder = [
  'slug',
  'fullName',
  'country',
  'city',
  'telegramUrl',
  'instagramUrl',
  'websiteUrl',
  'publicEmail',
  'discipline',
  'biography',
] as const;

export function toFields(
  profile: SellerProfileResponse['sellerProfile'],
): ProfileFields {
  return {
    slug: profile.slug ?? '',
    fullName: profile.fullName ?? '',
    discipline: profile.discipline ?? '',
    country: profile.country ?? '',
    city: profile.city ?? '',
    telegramUrl: profile.telegramUrl ?? '',
    instagramUrl: profile.instagramUrl ?? '',
    websiteUrl: profile.websiteUrl ?? '',
    publicEmail: profile.publicEmail ?? '',
    biography: profile.biography ?? '',
  };
}

export function profileFieldsToWrite(fields: ProfileFields) {
  return {
    fullName: fields.fullName.trim() || null,
    country: fields.country.trim() || null,
    city: fields.city.trim() || null,
    discipline: fields.discipline.trim() || null,
    biography: fields.biography.trim() || null,
    telegramUrl: normalizeTelegram(fields.telegramUrl) ?? null,
    instagramUrl: normalizeInstagram(fields.instagramUrl) ?? null,
    websiteUrl: fields.websiteUrl.trim() || null,
    publicEmail: fields.publicEmail.trim() || null,
  };
}

function isSellerProfileResponse(
  value: unknown,
): value is SellerProfileResponse {
  return (
    typeof value === 'object' && value !== null && 'sellerProfile' in value
  );
}

export function keepCurrentProfile(previous: unknown, next: unknown): unknown {
  if (!isSellerProfileResponse(previous) || !isSellerProfileResponse(next))
    return next;
  return keepCurrentContent(previous.sellerProfile, next.sellerProfile) ===
    previous.sellerProfile
    ? previous
    : next;
}

export function useProfileData() {
  const api = useApiClient();
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: sellerProfileQueryKey,
    queryFn: () => fetchSellerProfile(api.sellers, queryClient),
    retry: false,
    staleTime: sellerProfileStaleMs,
    gcTime: sellerProfileGcMs,
    structuralSharing: keepCurrentProfile,
  });
}
