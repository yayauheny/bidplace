import { describe, expect, it, vi } from 'vitest';
vi.mock('../../../src/antifraud', () => ({ AuthAbuseService: class {} }));
import { safeAuthReturnPath } from '../../../src/auth/auth-flow.service';
import { OidcProvidersService } from '../../../src/auth/oidc-providers.service';

describe('OIDC public boundary', () => {
  it('only accepts local return paths, including encoded redirect edge cases', () => {
    expect(safeAuthReturnPath('/account?tab=profile')).toBe(
      '/account?tab=profile',
    );
    for (const unsafe of [
      'https://outside.test',
      '//outside.test',
      '/%2foutside.test',
      '/%5coutside.test',
      '/\\outside.test',
      '/%0aoutside.test',
    ])
      expect(() => safeAuthReturnPath(unsafe)).toThrow();
  });
  it('does not advertise a half-configured provider', () => {
    const service = new OidcProvidersService({
      GOOGLE_CLIENT_ID: 'test-id',
    } as never);
    expect(service.options()).toEqual({
      google: false,
      telegram: false,
      emailCode: true,
    });
  });
});
