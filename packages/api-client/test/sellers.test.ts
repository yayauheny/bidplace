import { describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../src/errors';
import { createRequestContext } from '../src/request';
import { createSellersClient } from '../src/sellers';

export const savedProfileResponse = {
  sellerProfile: {
    id: '22222222-2222-4222-8222-222222222222',
    userId: '11111111-1111-4111-8111-111111111111',
    slug: 'synthetic-author',
    fullName: 'Synthetic Author',
    country: 'BY',
    city: 'Minsk',
    discipline: null,
    biography: null,
    telegramUrl: null,
    instagramUrl: null,
    websiteUrl: null,
    publicEmail: null,
    showContactsToBuyer: true,
    avatar: null,
    profilePhotoUrl: null,
    status: 'DRAFT',
    contentVersion: 1,
    lastModerationReason: null,
    publicationReady: false,
    createdAt: '2026-10-06T14:14:00.000Z',
    updatedAt: '2026-10-06T14:14:00.000Z',
  },
};
const profile = { fullName: 'Synthetic Author', country: 'BY', city: 'Minsk' };
const client = (fetchImpl: typeof fetch) =>
  createSellersClient(
    createRequestContext({ baseUrl: 'https://api.example.test', fetchImpl }),
  );
describe('direct author profile', () => {
  it('rejects independent slug and invalid public email before the request', () => {
    const fetchImpl = vi.fn<typeof fetch>();
    expect(() =>
      client(fetchImpl).createProfile({ ...profile, slug: 'author' } as never),
    ).toThrow(ApiClientError);
    expect(() =>
      client(fetchImpl).createProfile({ ...profile, publicEmail: 'invalid' }),
    ).toThrow(ApiClientError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it('creates a partial draft as JSON without requiring a photo', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      Response.json(savedProfileResponse),
    );
    const response = await client(fetchImpl).createProfile({});
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe('https://api.example.test/api/seller/profile');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({});
    expect(response.sellerProfile.slug).toBe('synthetic-author');
  });
  it('sends null city and CAS version, and explicitly withdraws before editing', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      Response.json(savedProfileResponse),
    );
    const sellers = client(fetchImpl);
    await sellers.updateProfile({ expectedVersion: 0, city: null });
    await sellers.withdrawProfile(1);
    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]?.body))).toEqual({
      expectedVersion: 0,
      city: null,
    });
    expect(String(fetchImpl.mock.calls[1]![0])).toContain(
      '/seller/profile/withdraw',
    );
    expect(JSON.parse(String(fetchImpl.mock.calls[1]![1]?.body))).toEqual({
      expectedVersion: 1,
    });
  });
});
