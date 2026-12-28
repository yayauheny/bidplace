import type { PortfolioAuthor, SellerProfile } from '@bidplace/contracts';
import type { Prisma } from '@bidplace/database';
import { mediaAssetSelect, toMediaAsset } from '../core/media/media.mapper';

export const authorOwnerSelect = {
  id: true,
  userId: true,
  fullName: true,
  country: true,
  city: true,
  discipline: true,
  bio: true,
  websiteUrl: true,
  telegramUrl: true,
  instagramUrl: true,
  publicEmail: true,
  showContactsToBuyer: true,
  status: true,
  contentVersion: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { slug: true, status: true, emailVerifiedAt: true } },
  mediaAssets: {
    where: { kind: 'AVATAR', state: 'READY' },
    select: mediaAssetSelect,
  },
} satisfies Prisma.AuthorSelect;
export type AuthorProjection = Prisma.AuthorGetPayload<{
  select: typeof authorOwnerSelect;
}>;

export function mapOwnerAuthor(
  author: AuthorProjection,
  reason: string | null = null,
): SellerProfile {
  const avatar = author.mediaAssets[0]
    ? toMediaAsset(author.mediaAssets[0], 'private')
    : null;
  return {
    id: author.id,
    userId: author.userId,
    slug: author.user.slug,
    fullName: author.fullName,
    country: author.country,
    city: author.city,
    discipline: author.discipline,
    biography: author.bio,
    telegramUrl: author.telegramUrl,
    instagramUrl: author.instagramUrl,
    websiteUrl: author.websiteUrl,
    publicEmail: author.publicEmail,
    showContactsToBuyer: author.showContactsToBuyer,
    status: author.status,
    contentVersion: author.contentVersion,
    avatar,
    profilePhotoUrl: avatar?.previewUrl ?? null,
    lastModerationReason: reason,
    publicationReady: mapPublicAuthor(author) !== null,
    createdAt: author.createdAt.toISOString(),
    updatedAt: author.updatedAt.toISOString(),
  };
}
export function mapPublicAuthor(
  author: AuthorProjection,
): PortfolioAuthor | null {
  const card = mapAuthorCard(author);
  if (!card || !author.bio?.trim()) return null;
  return {
    ...card,
    biography: author.bio,
    telegramUrl: author.telegramUrl,
    instagramUrl: author.instagramUrl,
    websiteUrl: author.websiteUrl,
    publicEmail: author.publicEmail,
  };
}

export const authorCardSelect = {
  id: true,
  fullName: true,
  country: true,
  city: true,
  discipline: true,
  status: true,
  publishedAt: true,
  user: { select: { slug: true, status: true, emailVerifiedAt: true } },
  mediaAssets: {
    where: { kind: 'AVATAR', state: 'READY' },
    select: mediaAssetSelect,
  },
} satisfies Prisma.AuthorSelect;
export type AuthorCardProjection = Prisma.AuthorGetPayload<{
  select: typeof authorCardSelect;
}>;
export function mapAuthorCard(author: AuthorCardProjection) {
  const avatar = toMediaAsset(author.mediaAssets[0], 'public');
  if (
    author.status !== 'APPROVED' ||
    author.user.status !== 'ACTIVE' ||
    !author.user.emailVerifiedAt ||
    !author.discipline?.trim() ||
    !author.user.slug ||
    !author.fullName ||
    !author.country ||
    !author.publishedAt ||
    !avatar
  )
    return null;
  return {
    id: author.id,
    slug: author.user.slug,
    fullName: author.fullName,
    country: author.country,
    city: author.city,
    discipline: author.discipline,
    profilePhotoUrl: avatar.previewUrl,
    sharePath: `/authors/${author.user.slug}`,
  };
}
