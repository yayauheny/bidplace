import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { verifyReadyMedia } from './restore-integrity.mjs';

test('samples ready objects on both tiers and fails on altered bytes', async () => {
  const bytes = Uint8Array.of(1, 2, 3);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const queried = [];
  const read = [];
  const prisma = {
    mediaObject: {
      async findMany(query) {
        queried.push(query);
        return [{ objectKey: 'synthetic-key', sha256, byteLength: bytes.length }];
      },
    },
  };
  assert.equal(await verifyReadyMedia(prisma, 5, async (tier, key) => {
    read.push([tier, key]); return bytes;
  }), 2);
  assert.deepEqual(queried.map(({ where, take }) => ({ where, take })), [
    { where: { state: 'READY', tier: 'PRIVATE' }, take: 5 },
    { where: { state: 'READY', tier: 'PUBLIC' }, take: 5 },
  ]);
  assert.deepEqual(read, [['PRIVATE', 'synthetic-key'], ['PUBLIC', 'synthetic-key']]);
  await assert.rejects(verifyReadyMedia(prisma, 5, async (tier) =>
    tier === 'PRIVATE' ? bytes : Uint8Array.of(3, 2, 1)
  ), /Media integrity mismatch/);
});
