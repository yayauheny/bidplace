import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiErrorCode } from '@bidplace/contracts';

import {
  syntheticProductionServerEnv,
  syntheticServerEnv,
} from '../../support/synthetic-server-env';
import { AuthController } from '../../../src/auth/auth.controller';

const sessions = {
  login: vi.fn(),
  destroy: vi.fn().mockResolvedValue(undefined),
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('AuthController nickname availability', () => {
  function setup() {
    const slugAvailability = vi.fn().mockResolvedValue({ available: false });
    const controller = new AuthController(
      { slugAvailability } as never,
      sessions as never,
      {} as never,
      syntheticServerEnv(),
    );
    return { controller, slugAvailability };
  }

  it('returns 400 for an invalid nickname before calling the service', async () => {
    const { controller, slugAvailability } = setup();
    await expect(controller.slugAvailability('ab')).rejects.toMatchObject({
      apiCode: ApiErrorCode.VALIDATION_ERROR,
      status: 400,
    });
    expect(slugAvailability).not.toHaveBeenCalled();
  });

  it('returns the service result for a valid nickname', async () => {
    const { controller, slugAvailability } = setup();
    await expect(controller.slugAvailability('author')).resolves.toEqual({
      available: false,
    });
    expect(slugAvailability).toHaveBeenCalledWith('author');
  });
});

describe('AuthController logout', () => {
  it('clears the cookie without invalidating a server session when auth is absent', async () => {
    const authService = {
      logout: vi.fn(),
    };
    const controller = new AuthController(
      authService as never,
      sessions as never,
      {} as never,
      syntheticServerEnv(),
    );
    const response = {
      clearCookie: vi.fn(),
    };

    await expect(
      controller.logout(undefined, {} as never, response),
    ).resolves.toEqual({
      ok: true,
    });

    expect(authService.logout).not.toHaveBeenCalled();
    expect(response.clearCookie).toHaveBeenCalledWith('bidplace_session', {
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
      path: '/',
    });
  });

  it('invalidates a valid authenticated session without clearing a possibly newer browser cookie', async () => {
    const authService = {
      logout: vi.fn(),
    };
    const controller = new AuthController(
      authService as never,
      sessions as never,
      {} as never,
      syntheticServerEnv(),
    );
    const response = {
      clearCookie: vi.fn(),
    };

    await controller.logout(
      {
        sub: '2c03a90b-4e8e-4a3c-8f5f-7cf4f7f3d7d1',
        email: 'seller@example.com',
        role: 'user',
        sessionVersion: 2,
      },
      {} as never,
      response,
    );

    expect(authService.logout).toHaveBeenCalledWith(
      expect.objectContaining({
        sub: '2c03a90b-4e8e-4a3c-8f5f-7cf4f7f3d7d1',
        sessionVersion: 2,
      }),
    );
    expect(response.clearCookie).not.toHaveBeenCalled();
  });

  it('sets the secure cookie flag from the injected production profile', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('APP_ENV', 'local');

    const authService = {
      logout: vi.fn(),
    };
    const controller = new AuthController(
      authService as never,
      sessions as never,
      {} as never,
      syntheticProductionServerEnv(),
    );
    const response = {
      clearCookie: vi.fn(),
    };

    await controller.logout(undefined, {} as never, response);

    expect(response.clearCookie).toHaveBeenCalledWith('bidplace_session', {
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      path: '/',
    });
  });
});
