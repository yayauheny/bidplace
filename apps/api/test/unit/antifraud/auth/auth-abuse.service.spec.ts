import { ApiErrorCode } from '@bidplace/contracts';
import { describe, expect, it, vi } from 'vitest';
import { AuthAbuseService, type AuthAbuseStore, DisposableEmailList } from '../../../../src/antifraud';
import { syntheticServerEnv } from '../../../../src/core/config/synthetic-server-env';

function setup() {
  const verify = vi.fn().mockResolvedValue({ outcome: 'accepted' });
  const service = new AuthAbuseService({} as AuthAbuseStore, { send: vi.fn() }, { verify }, new DisposableEmailList(), syntheticServerEnv());
  return { service, verify };
}

describe('auth abuse admission', () => {
  it.each([['accepted', 'passed'], ['rejected', 'failed'], ['unavailable', 'failed']])('reports %s as the nonblocking legacy commerce signal %s', async (outcome, result) => {
    const { service, verify } = setup();
    verify.mockResolvedValue({ outcome });
    await expect(service.verifySignal('sale', 'proof', '192.0.2.1')).resolves.toBe(result);
  });
  it('keeps required verification blocking and uses stable validation identity on retry', async () => {
    const { service, verify } = setup();
    await expect(service.verifyRequired('register', '', '192.0.2.1')).rejects.toMatchObject({ apiCode: ApiErrorCode.TURNSTILE_REQUIRED });
    const input = { operationKey: 'operation', contentHash: 'content' };
    await service.verifyRequired('register', 'proof', '192.0.2.1', input);
    await service.verifyRequired('register', 'proof', '192.0.2.1', input);
    expect(verify.mock.calls[0]?.[0]).toEqual(verify.mock.calls[1]?.[0]);
    verify.mockResolvedValue({ outcome: 'unavailable' });
    await expect(service.verifyRequired('register', 'proof', '192.0.2.1')).rejects.toMatchObject({ apiCode: ApiErrorCode.TURNSTILE_UNAVAILABLE });
  });
});
