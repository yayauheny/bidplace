import { describe, expect, it } from 'vitest';
import {
  acceptRulesResponseSchema,
  emailOtpRequestSchema,
  emailOtpVerifyRequestSchema,
  forgotPasswordRequestSchema,
  loginRequestSchema,
  registerRequestSchema,
  registrationEmailRequestSchema,
  claimSlugRequestSchema,
  claimSlugResponseSchema,
  newAccountSlugSchema,
  ApiErrorCode,
  apiErrorResponseSchema,
  isCountryCode,
  isEditableProductStatus,
  listCountries,
  listingStatusSchema,
  productWriteRequestSchema,
  portfolioWorksQuerySchema,
  portfolioWorkListItemSchema,
  portfolioDiscoveryFacetsResponseSchema,
  sellerProfileCreateRequestSchema,
  sellerProfileUpdateRequestSchema,
  slugSchema,
} from '../src';

const registrationLegal = {
  agreement: { version: 'portfolio-legal-2026-10-12', confirmed: true },
  privacy: { version: 'portfolio-legal-2026-10-12', confirmed: true },
  dataConsent: { version: 'portfolio-legal-2026-10-12', confirmed: true },
  age18Confirmed: true,
};

describe('shared contracts', () => {
  it.each(['PRODUCT_STATE_CONFLICT', 'PRODUCT_IN_SALE'])(
    'accepts public %s errors',
    (code) => {
      expect(
        apiErrorResponseSchema.parse({
          status: 409,
          code,
          message: 'Product conflict',
        }),
      ).toMatchObject({ code, status: 409 });
    },
  );

  it.each([2, 3, 20, 21, 121])(
    'validates %i-character new nicknames at every write boundary',
    (length) => {
      const slug = 'a'.repeat(length);
      const valid = length >= 3 && length <= 20;
      expect(newAccountSlugSchema.safeParse(slug).success).toBe(valid);
      expect(
        registerRequestSchema.safeParse({
          email: 'author@example.com',
          password: 'password123',
          slug,
          legal: registrationLegal,
        }).success,
      ).toBe(valid);
      expect(claimSlugRequestSchema.safeParse({ slug }).success).toBe(valid);
    },
  );

  it.each(['ab', 'a'.repeat(120)])(
    'reads a historical nickname %s without applying new-choice limits',
    (slug) => {
      expect(claimSlugResponseSchema.parse({ slug })).toEqual({ slug });
    },
  );

  it('keeps discovery facets strict, non-empty, and normalized', () => {
    expect(
      portfolioDiscoveryFacetsResponseSchema.parse({
        materials: [' Холст '],
        cities: ['Минск'],
        tags: ['Живопись'],
      }),
    ).toEqual({
      materials: ['Холст'],
      cities: ['Минск'],
      tags: ['Живопись'],
    });
    expect(
      portfolioDiscoveryFacetsResponseSchema.safeParse({
        materials: [''],
        cities: [],
        tags: [],
      }).success,
    ).toBe(false);
    expect(
      portfolioDiscoveryFacetsResponseSchema.safeParse({
        materials: [],
        cities: [],
        tags: [],
        privateTag: ['draft'],
      }).success,
    ).toBe(false);
  });

  it('uses the authenticated user response for rules acceptance', () => {
    const user = {
      id: '2c03a90b-4e8e-4a3c-8f5f-7cf4f7f3d7d1',
      email: 'seller@example.com',
      phone: '+375291234567',
      emailVerifiedAt: null,
      phoneVerifiedAt: null,
      acceptedRulesVersion: 'MVP_RULES_V1',
      displayName: 'Seller',
      slug: 'a'.repeat(120),
      role: 'user',
      status: 'active',
      createdAt: '2026-09-23T00:00:00.000Z',
      updatedAt: '2026-09-23T00:00:00.000Z',
    };

    expect(acceptRulesResponseSchema.parse({ user })).toEqual({ user });
    expect(acceptRulesResponseSchema.safeParse({ ok: true }).success).toBe(
      false,
    );
  });

  it('keeps public cards free of commerce and private fields', () => {
    const id = '2c03a90b-4e8e-4a3c-8f5f-7cf4f7f3d7d1';
    const work = {
      id,
      publicId: 'portfolio01',
      title: 'Work',
      categoryId: id,
      images: [{ id, previewUrl: `/api/images/${id}`, width: 1, height: 1 }],
      publishedAt: '2026-09-08T00:00:00.000Z',
      sharePath: '/works/portfolio01',
    };
    const author = {
      id,
      slug: 'author',
      fullName: 'Author',
      country: 'BY',
      city: null,
      discipline: 'Painting',
      profilePhotoUrl: `/api/images/${id}`,
      sharePath: '/authors/author',
    };
    expect(
      portfolioWorkListItemSchema.safeParse({ work, author }).success,
    ).toBe(true);
    expect(
      portfolioWorkListItemSchema.safeParse({
        work: { ...work, listing: null },
        author,
      }).success,
    ).toBe(false);
    expect(
      portfolioWorkListItemSchema.safeParse({
        work,
        author: { ...author, privateEmail: 'hidden@example.test' },
      }).success,
    ).toBe(false);
  });

  it('accepts only portfolio newest or oldest work sorting', () => {
    expect(portfolioWorksQuerySchema.parse({ sort: 'oldest' }).sort).toBe(
      'oldest',
    );
    expect(
      portfolioWorksQuerySchema.safeParse({ sort: 'priceAsc' }).success,
    ).toBe(false);
  });

  it('normalizes explicit public email', () => {
    expect(
      sellerProfileCreateRequestSchema.parse({
        publicEmail: ' AUTHOR@EXAMPLE.COM ',
      }).publicEmail,
    ).toBe('author@example.com');
  });

  it('accepts free text or partial work without requiring catalog terms', () => {
    expect(
      productWriteRequestSchema.safeParse({ title: 'Personal item' }).success,
    ).toBe(true);
    expect(
      productWriteRequestSchema.safeParse({
        materials: 'Clay',
        technique: 'Oil',
      }).success,
    ).toBe(true);
    expect(
      productWriteRequestSchema.safeParse({ materialTermIds: ['old'] }).success,
    ).toBe(false);
  });

  it('rejects an unknown listing leftover status', () => {
    expect(listingStatusSchema.safeParse('active').success).toBe(false);
  });

  it('accepts only the country picker list', () => {
    const listed = listCountries();
    expect(listed.length).toBeGreaterThan(200);
    expect(listed.every((country) => isCountryCode(country.code))).toBe(true);
    expect(isCountryCode('BY')).toBe(true);
    expect(isCountryCode('GB')).toBe(true);
    expect(isCountryCode('EU')).toBe(false);
    expect(isCountryCode('UN')).toBe(false);
    expect(isCountryCode('UK')).toBe(false);
    expect(isCountryCode('Belarus')).toBe(false);
  });

  it('keeps discipline validation aligned with the VARCHAR(160) column', () => {
    const base = {
      discipline: 'Керамика',
      fullName: 'Creator',
      country: 'BY',
      city: 'Minsk',
      websiteUrl: 'https://example.com/creator',
      biography: 'About creator',
    };

    expect(sellerProfileCreateRequestSchema.safeParse(base).success).toBe(true);
    expect(
      sellerProfileCreateRequestSchema.safeParse({
        ...base,
        websiteUrl: undefined,
      }).success,
    ).toBe(true);
    expect(
      sellerProfileCreateRequestSchema.safeParse({
        ...base,
        websiteUrl: null,
      }).success,
    ).toBe(true);
    expect(
      sellerProfileCreateRequestSchema.safeParse({
        ...base,
        city: undefined,
      }).success,
    ).toBe(true);
    expect(
      sellerProfileCreateRequestSchema.safeParse({
        ...base,
        city: '',
      }).success,
    ).toBe(false);
    expect(
      sellerProfileUpdateRequestSchema.safeParse({
        expectedVersion: 0,
        discipline: 'a'.repeat(161),
      }).success,
    ).toBe(false);
  });

  it.each([
    ['https://example.com/creator', true],
    ['https://t.me/creator_name', true],
    ['http://example.com/creator', false],
    ['javascript:alert(1)', false],
    ['data:text/html,hi', false],
    ['file:///etc/passwd', false],
    ['/relative/path', false],
    ['ftp://example.com/file', false],
    ['https://user:pass@example.com', false],
    ['not a URL', false],
  ])('accepts only HTTPS public seller URLs: %s', (websiteUrl, expected) => {
    const parsed = sellerProfileCreateRequestSchema.safeParse({
      discipline: 'Керамика',
      fullName: 'Creator',
      country: 'BY',
      city: 'Minsk',
      websiteUrl,
      biography: 'About creator',
    });
    expect(parsed.success).toBe(expected);
  });

  it('accepts each structured public link independently and rejects empty strings', () => {
    const base = {
      discipline: 'Керамика',
      fullName: 'Creator',
      country: 'BY',
      city: 'Minsk',
      biography: 'About creator',
    };

    expect(
      sellerProfileCreateRequestSchema.safeParse({
        ...base,
        telegramUrl: 'https://t.me/creator_name',
      }).success,
    ).toBe(true);
    expect(
      sellerProfileCreateRequestSchema.safeParse({
        ...base,
        instagramUrl: 'https://instagram.com/creator',
      }).success,
    ).toBe(true);
    expect(
      sellerProfileCreateRequestSchema.safeParse({
        ...base,
        websiteUrl: 'https://creator.example.com',
      }).success,
    ).toBe(true);
    expect(
      sellerProfileCreateRequestSchema.safeParse({
        ...base,
        websiteUrl: '',
      }).success,
    ).toBe(false);
  });

  it('rejects future-commerce handoff fields in author creation', () => {
    expect(
      sellerProfileCreateRequestSchema.safeParse({
        discipline: 'Керамика',
        fullName: 'Creator',
        country: 'BY',
        city: 'Minsk',
        websiteUrl: 'https://example.com/creator',
        biography: 'About creator',
        handoffContactType: 'TELEGRAM',
        handoffContactValue: '@creator_name',
      }).success,
    ).toBe(false);
  });

  it('accepts unified API errors with business codes and optional details', () => {
    expect(
      apiErrorResponseSchema.safeParse({
        status: 400,
        code: ApiErrorCode.BID_TOO_LOW,
        message: 'Bid must be at least 11.50',
        details: { minimumBid: '11.50' },
      }).success,
    ).toBe(true);
    expect(
      apiErrorResponseSchema.safeParse({
        status: 400,
        code: ApiErrorCode.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: {
          formErrors: [],
          fieldErrors: { amount: ['Required'] },
        },
      }).success,
    ).toBe(true);
    expect(
      apiErrorResponseSchema.safeParse({
        status: 500,
        code: ApiErrorCode.INTERNAL_ERROR,
        message: 'Internal server error',
      }).success,
    ).toBe(true);
    expect(
      apiErrorResponseSchema.safeParse({
        status: 500,
        code: ApiErrorCode.INTERNAL_ERROR,
        message: 'Internal server error',
        requestId: 'req-123',
      }).success,
    ).toBe(true);
    expect(
      apiErrorResponseSchema.safeParse({
        status: 400,
        code: 'UNKNOWN_CODE',
        message: 'nope',
      }).success,
    ).toBe(false);
  });
  it('only permits owner editing in a draft state', () => {
    expect(isEditableProductStatus('DRAFT')).toBe(true);
    expect(isEditableProductStatus('PENDING_REVIEW')).toBe(false);
    expect(isEditableProductStatus('APPROVED')).toBe(false);
    expect(isEditableProductStatus('ARCHIVED')).toBe(false);
  });
});

const proof = 'synthetic-turnstile-proof';
const key = 'idem-key-1';

describe('auth challenge requests', () => {
  it('requires a Turnstile proof and idempotency key on OTP send, OTP verify, and forgot password', () => {
    expect(emailOtpRequestSchema.safeParse({}).success).toBe(false);
    expect(
      emailOtpRequestSchema.safeParse({ idempotencyKey: key }).success,
    ).toBe(false);
    expect(
      emailOtpRequestSchema.safeParse({ turnstileToken: proof }).success,
    ).toBe(false);
    expect(
      emailOtpRequestSchema.safeParse({
        idempotencyKey: 'short',
        turnstileToken: proof,
      }).success,
    ).toBe(false);
    expect(
      emailOtpRequestSchema.safeParse({
        idempotencyKey: key,
        turnstileToken: '',
      }).success,
    ).toBe(false);
    expect(
      emailOtpRequestSchema.parse({
        idempotencyKey: key,
        turnstileToken: proof,
      }),
    ).toEqual({
      idempotencyKey: key,
      turnstileToken: proof,
    });

    expect(
      emailOtpVerifyRequestSchema.safeParse({ code: '123456' }).success,
    ).toBe(false);
    expect(
      emailOtpVerifyRequestSchema.safeParse({
        code: '123456',
        idempotencyKey: 'short',
      }).success,
    ).toBe(false);
    expect(
      emailOtpVerifyRequestSchema.parse({
        code: '123456',
        idempotencyKey: key,
      }),
    ).toEqual({
      code: '123456',
      idempotencyKey: key,
    });

    expect(
      forgotPasswordRequestSchema.safeParse({ email: 'author@example.com' })
        .success,
    ).toBe(false);
    expect(
      forgotPasswordRequestSchema.safeParse({
        email: 'author@example.com',
        idempotencyKey: key,
      }).success,
    ).toBe(false);
    expect(
      forgotPasswordRequestSchema.safeParse({
        email: 'author@example.com',
        turnstileToken: proof,
      }).success,
    ).toBe(false);
    expect(
      forgotPasswordRequestSchema.parse({
        email: 'Author@Example.com',
        idempotencyKey: key,
        turnstileToken: proof,
      }),
    ).toEqual({
      email: 'author@example.com',
      idempotencyKey: key,
      turnstileToken: proof,
    });
  });

  it('requires proof on registration email send and keeps it optional for password login', () => {
    expect(
      registerRequestSchema.safeParse({
        email: 'author@example.com',
        password: 'password123',
        slug: 'author',
      }).success,
    ).toBe(false);
    expect(
      registrationEmailRequestSchema.safeParse({
        email: 'author@example.com',
        idempotencyKey: key,
      }).success,
    ).toBe(false);
    expect(
      registrationEmailRequestSchema.parse({
        email: 'author@example.com',
        idempotencyKey: key,
        turnstileToken: proof,
      }).turnstileToken,
    ).toBe(proof);
    expect(
      registerRequestSchema.parse({
        email: 'author@example.com',
        password: 'password123',
        slug: 'author',
        legal: registrationLegal,
      }),
    ).not.toHaveProperty('turnstileToken');

    expect(
      registerRequestSchema.safeParse({
        email: 'author@example.com',
        password: 'password123',
        slug: 'author',
        legal: { ...registrationLegal, age18Confirmed: false },
      }).success,
    ).toBe(false);
    expect(
      registerRequestSchema.safeParse({
        email: 'author@example.com',
        password: 'password123',
        slug: 'author',
        legal: {
          ...registrationLegal,
          dataConsent: {
            version: registrationLegal.dataConsent.version,
            confirmed: false,
          },
        },
      }).success,
    ).toBe(false);

    const login = { email: 'author@example.com', password: 'password123' };
    expect(loginRequestSchema.parse(login)).toEqual(login);
    expect(
      loginRequestSchema.parse({ ...login, turnstileToken: proof })
        .turnstileToken,
    ).toBe(proof);
    expect(
      loginRequestSchema.safeParse({ ...login, turnstileToken: '' }).success,
    ).toBe(false);
  });
});

it('bounds new analytics windows and forbids raw paths, identities and timestamps', async () => {
  const { analyticsFoundationQuerySchema, webAnalyticsRequestSchema } =
    await import('../src/analytics');
  expect(
    analyticsFoundationQuerySchema.safeParse({
      from: '2026-01-01T00:00:00.000Z',
      to: '2027-01-01T00:00:00.000Z',
    }).success,
  ).toBe(false);
  for (const payload of [
    {
      events: [
        {
          eventId: '00000000-0000-4000-8000-000000000001',
          page: { page: 'home', url: '/?q=private' },
        },
      ],
    },
    { events: [], environment: 'production' },
    {
      events: [
        {
          eventId: '00000000-0000-4000-8000-000000000001',
          page: { page: 'author', slug: 'x'.repeat(121) },
        },
      ],
    },
  ])
    expect(webAnalyticsRequestSchema.safeParse(payload).success).toBe(false);
});
