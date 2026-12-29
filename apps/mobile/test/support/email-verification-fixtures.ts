import type { EmailVerificationState, User } from '@bidplace/contracts';

export const OWNER_ID = '2c03a90b-4e8e-4a3c-8f5f-7cf4f7f3d7d1';

export function account(overrides: Partial<User> = {}): User {
  return {
    id: OWNER_ID,
    email: 'author@example.com',
    phone: null,
    emailVerifiedAt: null,
    phoneVerifiedAt: null,
    acceptedRulesVersion: 'synthetic-commerce-legal-fixture',
    displayName: 'Author',
    slug: 'author',
    role: 'user',
    status: 'active',
    createdAt: '2026-10-10T08:00:00.000Z',
    updatedAt: '2026-10-10T08:00:00.000Z',
    ...overrides,
  };
}

export function verificationState(
  overrides: Partial<EmailVerificationState> = {},
): EmailVerificationState {
  return {
    serverNow: '2026-10-10T08:00:00.000Z',
    email: 'author@example.com',
    verified: false,
    sendStatus: 'none',
    codeExpiresAt: null,
    resendAvailableAt: null,
    pausedUntil: null,
    quotaResetsAt: null,
    ...overrides,
  };
}
