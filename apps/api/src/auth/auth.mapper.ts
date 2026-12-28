import { type User as ContractUser } from '@bidplace/contracts';
import { type Prisma } from '@bidplace/database';
import { parseUserRole, parseUserStatus } from '../core/contracts';

export const authUserContractSelect = {
  id: true,
  email: true,
  emailVerifiedAt: true,
  displayName: true,
  slug: true,
  role: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  legalAcceptances: {
    where: { documentKind: 'COMMERCE_RULES', action: 'ACCEPTED' },
    select: { documentVersion: true },
    orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
    take: 1,
  },
} satisfies Prisma.UserSelect;

export type AuthUserContractRecord = Prisma.UserGetPayload<{
  select: typeof authUserContractSelect;
}>;
export const authCredentialsSelect = {
  ...authUserContractSelect,
  passwordHash: true,
  sessionVersion: true,
} satisfies Prisma.UserSelect;
export type AuthCredentialsRecord = Prisma.UserGetPayload<{
  select: typeof authCredentialsSelect;
}>;

export function toContractUser(user: AuthUserContractRecord): ContractUser {
  return {
    id: user.id,
    email: user.email,
    // Legacy wire fields; do not expose the private deal contact as account phone.
    phone: null,
    emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
    phoneVerifiedAt: null,
    acceptedRulesVersion: user.legalAcceptances[0]?.documentVersion ?? null,
    displayName: user.displayName,
    slug: user.slug,
    role: parseUserRole(user.role, user.id),
    status: parseUserStatus(user.status, user.id),
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}
