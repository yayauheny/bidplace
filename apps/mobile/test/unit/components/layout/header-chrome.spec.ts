import { legalDocumentIdSchema } from '@bidplace/contracts';
import { footerLegalLinks, footerSupportLinks } from '../../../../src/components/layout/footer-links';
import { describe, expect, it } from 'vitest';

import {
  getMobileCreateHref,
  getProfileHref,
  hasDesktopNavigation,
} from '../../../../src/components/layout/header-chrome';

describe('shared public navigation', () => {
  it.each([
    ['web', 1023, true, false],
    ['web', 1024, true, true],
    ['web', 1800, true, true],
    ['ios', 1366, true, false],
    ['web', 1440, false, false],
  ] as const)(
    'selects desktop chrome for %s at %ipx, public=%s',
    (platform, width, publicRoute, expected) => {
      expect(hasDesktopNavigation(platform, width, publicRoute)).toBe(expected);
    },
  );

  it.each([
    { status: null, destination: '/profile' },
    { status: 'PENDING_REVIEW', destination: '/profile' },
    { status: 'APPROVED', destination: '/products/new' },
  ] as const)(
    'keeps author onboarding separate from creation for $status',
    ({ status, destination }) => {
      expect(
        getMobileCreateHref({
          isAuthenticated: true,
          sellerStatus: status,
          returnPath: '/works',
        }),
      ).toBe(destination);
    },
  );

  it('preserves the requested destination for guest onboarding and returns admins to their cabinet', () => {
    expect(
      getMobileCreateHref({
        isAuthenticated: false,
        sellerStatus: null,
        returnPath: '/profile',
      }),
    ).toEqual({ pathname: '/login', params: { redirectTo: '/profile' } });
    expect(
      getMobileCreateHref({
        isAuthenticated: false,
        sellerStatus: null,
        returnPath: '/works',
      }),
    ).toEqual({ pathname: '/login', params: { redirectTo: '/works' } });
    expect(
      getProfileHref({
        isAdmin: true,
        isAuthenticated: true,
        returnPath: '/works',
      }),
    ).toBe('/account');
  });

  it.each([
    [false, false, '/', '/login'],
    [
      false,
      false,
      '/seller/vex',
      { pathname: '/login', params: { redirectTo: '/seller/vex' } },
    ],
    [false, true, '/works', '/account'],
    [true, true, '/works', '/account'],
  ] as const)(
    'preserves profile destination for admin=%s authenticated=%s',
    (isAdmin, isAuthenticated, returnPath, expected) => {
      expect(getProfileHref({ isAdmin, isAuthenticated, returnPath })).toEqual(
        expected,
      );
    },
  );
});

describe('footer legal destinations', () => {
  it('keeps all existing MVP documents reachable without commerce placeholders', () => {
    const ids = [...footerLegalLinks, ...footerSupportLinks].map((item) =>
      item.href.replace('/legal/', ''),
    );
    expect(new Set(ids)).toEqual(new Set(legalDocumentIdSchema.options));
  });
});

describe('create navigation availability', () => {
  it.each([
    [null, false, false, true, '/profile?intro=1'],
    ['DRAFT', false, false, false, '/profile'],
    ['PENDING_REVIEW', false, false, false, '/profile'],
    ['APPROVED', false, false, false, '/products/new'],
    ['SUSPENDED', false, false, false, '/cabinet'],
    [null, true, false, false, '/profile'],
    [null, false, true, false, '/profile'],
    [null, false, false, false, '/profile'],
    [null, false, true, true, '/profile'],
    ['APPROVED', false, true, false, '/profile'],
  ] as const)(
    'routes status=%s loading=%s error=%s absent=%s to %s',
    (status, isLoading, isError, isAbsent, destination) => {
      expect(
        getMobileCreateHref({
          isAuthenticated: true,
          sellerStatus: status,
          sellerState: { isLoading, isError, isAbsent },
        }),
      ).toBe(destination);
    },
  );
});
