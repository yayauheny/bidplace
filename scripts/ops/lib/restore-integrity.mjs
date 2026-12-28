import { createHash } from 'node:crypto';

// Inspect the stored bytes, not only object metadata; sample both tiers independently.
export async function verifyReadyMedia(prisma, sampleSize, readObject) {
  let verified = 0;
  for (const tier of ['PRIVATE', 'PUBLIC']) {
    const samples = await prisma.mediaObject.findMany({
      where: { state: 'READY', tier },
      take: sampleSize,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { objectKey: true, sha256: true, byteLength: true },
    });
    for (const sample of samples) {
      const bytes = await readObject(tier, sample.objectKey);
      const computed = createHash('sha256').update(bytes).digest('hex');
      if (computed !== sample.sha256 || bytes.byteLength !== sample.byteLength)
        throw new Error('Media integrity mismatch');
      verified++;
    }
  }
  return verified;
}
