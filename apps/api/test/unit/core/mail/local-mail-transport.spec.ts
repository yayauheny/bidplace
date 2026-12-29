import { describe, expect, it } from 'vitest';
import { readFile, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { syntheticProductionServerEnv, syntheticServerEnv } from '../../../support/synthetic-server-env';
import { LocalMailTransport } from '../../../../src/core/mail/local-mail-transport';

describe('LocalMailTransport', () => {
  it('refuses to send on the injected production profile', async () => {
    const transport = new LocalMailTransport(syntheticProductionServerEnv());

    await expect(
      transport.send({
        to: 'user@example.com',
        subject: 'test',
        text: 'test',
      }),
    ).rejects.toThrow('Local mail transport cannot run in production');
  });

  it.each([
    'Код подтверждения почты bidplace',
    'Код для входа в bidplace',
  ])('captures the %s code only in the local test mailbox', async (subject) => {
    const path = join(tmpdir(), `bidplace-mail-${randomUUID()}.jsonl`);
    const transport = new LocalMailTransport({
      ...syntheticServerEnv(),
      TEST_EMAIL_FILE: path,
    });
    try {
      await transport.send({
        to: 'synthetic@example.test',
        subject,
        text: `${subject}: 123456.`,
      });
      const payload = JSON.parse(await readFile(path, 'utf8')) as { email?: string; code?: string };
      expect(payload).toMatchObject({ email: 'synthetic@example.test', code: '123456' });
    } finally {
      await rm(path, { force: true });
    }
  });

  it('refuses a mailbox file outside the local test profile', async () => {
    const path = join(tmpdir(), `bidplace-mail-${randomUUID()}.jsonl`);
    const transport = new LocalMailTransport({ ...syntheticServerEnv(), NODE_ENV: 'development', TEST_EMAIL_FILE: path });
    try {
      await expect(transport.send({ to: 'synthetic@example.test', subject: 'Код для входа в bidplace', text: 'Код для входа в bidplace: 123456.' })).rejects.toThrow('Local test mailbox requires NODE_ENV=test and APP_ENV=local');
      await expect(readFile(path, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(path, { force: true });
    }
  });
});
