import { describe, expect, it } from 'vitest';

import { InvalidPersistenceValueError } from '../../../src/core/contracts';
import { toContractUser } from '../../../src/auth/auth.mapper';

describe('auth mapper', () => {
  it('maps a raw user record to the contract shape', () => {
    expect(
      toContractUser({
        id: '2c03a90b-4e8e-4a3c-8f5f-7cf4f7f3d7d1',
        email: 'seller@example.com',
        emailVerifiedAt: null,
        legalAcceptances: [],
        displayName: 'Demo Seller',
        slug: null,
        role: 'USER',
        status: 'ACTIVE',
        createdAt: new Date('2026-07-13T12:00:00.000Z'),
        updatedAt: new Date('2026-07-13T12:00:00.000Z'),
      }),
    ).toEqual({
      id: '2c03a90b-4e8e-4a3c-8f5f-7cf4f7f3d7d1',
      email: 'seller@example.com',
      phone: null,
      emailVerifiedAt: null,
      phoneVerifiedAt: null,
      acceptedRulesVersion: null,
      displayName: 'Demo Seller',
      slug: null,
      role: 'user',
      status: 'active',
      createdAt: '2026-07-13T12:00:00.000Z',
      updatedAt: '2026-07-13T12:00:00.000Z',
    });
  });

  it.each([
    ['role', { role: 'invalid' }],
    ['status', { status: 'invalid' }],
  ] as const)('rejects invalid user %s values', (_, patch) => {
    expect(() =>
      toContractUser({
        id: '2c03a90b-4e8e-4a3c-8f5f-7cf4f7f3d7d1',
        email: 'seller@example.com',
        emailVerifiedAt: null,
        legalAcceptances: [],
        displayName: 'Demo Seller',
        slug: null,
        role: 'USER',
        status: 'ACTIVE',
        createdAt: new Date('2026-07-13T12:00:00.000Z'),
        updatedAt: new Date('2026-07-13T12:00:00.000Z'),
        ...patch,
      } as never),
    ).toThrow(InvalidPersistenceValueError);
  });
});
