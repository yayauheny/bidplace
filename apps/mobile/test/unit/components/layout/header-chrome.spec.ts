import { legalDocumentIdSchema } from '@bidplace/contracts';
import {
  footerLegalLinks,
  footerSupportLinks,
} from '../../../../src/components/layout/footer-links';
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
    ['ios', 1366, true, false],
    ['web', 1440, false, false],
  ] as const)(
    'selects desktop chrome for %s at %ipx, public=%s',
    (platform, width, publicRoute, expected) => {
      expect(hasDesktopNavigation(platform, width, publicRoute)).toBe(expected);
    },
  );

  it('preserves the current route for a guest creating a work, defaulting to home', () => {
    const guest = { isAuthenticated: false, sellerStatus: null };
    expect(getMobileCreateHref({ ...guest, returnPath: '/works' })).toEqual({
      pathname: '/login',
      params: { redirectTo: '/works' },
    });
    expect(getMobileCreateHref(guest)).toEqual({
      pathname: '/login',
      params: { redirectTo: '/' },
    });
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
    ['APPROVED', '/products/new'],
    ['SUSPENDED', '/cabinet'],
    [null, '/profile'],
  ] as const)('maps create for %s to %s', (sellerStatus, destination) => {
    expect(getMobileCreateHref({ isAuthenticated: true, sellerStatus })).toBe(
      destination,
    );
  });

  it('forwards confirmed absence to onboarding', () => {
    expect(
      getMobileCreateHref({
        isAuthenticated: true,
        sellerStatus: null,
        sellerState: { isLoading: false, isError: false, isAbsent: true },
      }),
    ).toBe('/profile?intro=1');
  });

  it('does not open creation on a stale approval after a failed profile lookup', () => {
    expect(
      getMobileCreateHref({
        isAuthenticated: true,
        sellerStatus: 'APPROVED',
        sellerState: { isLoading: false, isError: true, isAbsent: false },
      }),
    ).toBe('/profile');
  });
});
