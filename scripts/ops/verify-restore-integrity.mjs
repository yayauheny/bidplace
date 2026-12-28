import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyReadyMedia } from './lib/restore-integrity.mjs';

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const requireFromApi = createRequire(
  join(scriptDirectory, '../../apps/api/package.json'),
);
const requireFromDatabase = createRequire(
  join(scriptDirectory, '../../packages/database/package.json'),
);
const { GetObjectCommand, S3Client } = requireFromApi('@aws-sdk/client-s3');
const { PrismaClient } = requireFromDatabase(
  join(scriptDirectory, '../../packages/database/dist/index.js'),
);

const targetDatabaseUrl = process.env.TARGET_DATABASE_URL;
const requiredS3Keys = [
  'S3_ENDPOINT',
  'S3_REGION',
  'S3_BUCKET',
  'S3_PUBLIC_BUCKET',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
];

if (!targetDatabaseUrl || requiredS3Keys.some((key) => !process.env[key]) ||
    process.env.S3_BUCKET === process.env.S3_PUBLIC_BUCKET) {
  console.error(
    'Set TARGET_DATABASE_URL and distinct private/public S3 buckets before running restore integrity checks.',
  );
  process.exit(1);
}

const sampleSize = Number(process.env.INTEGRITY_SAMPLE_SIZE ?? 5);
if (!Number.isInteger(sampleSize) || sampleSize < 1 || sampleSize > 100) {
  console.error('INTEGRITY_SAMPLE_SIZE must be an integer between 1 and 100.');
  process.exit(1);
}
const prisma = new PrismaClient({
  datasources: {
    db: {
      url: targetDatabaseUrl,
    },
  },
});
const s3 = new S3Client({
  endpoint: process.env.S3_ENDPOINT,
  region: process.env.S3_REGION,
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY_ID,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
  },
});

async function main() {
  const [users, authors, works, listings, bids, orders, mediaByTier] = await Promise.all([
    prisma.user.count(),
    prisma.author.count(),
    prisma.work.count(),
    prisma.listing.count(),
    prisma.bid.count(),
    prisma.order.count(),
    prisma.mediaObject.groupBy({ by: ['tier'], where: { state: 'READY' }, _count: true }),
  ]);

  console.log(
    JSON.stringify(
      {
        users,
        authors,
        works,
        listings,
        bids,
        orders,
        readyMediaObjects: Object.fromEntries(mediaByTier.map(({ tier, _count }) => [tier, _count])),
      },
      null,
      2,
    ),
  );

  const verified = await verifyReadyMedia(prisma, sampleSize, async (tier, key) => {
    const bucket = tier === 'PRIVATE' ? process.env.S3_BUCKET : process.env.S3_PUBLIC_BUCKET;
    const object = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!object.Body) throw new Error('Missing media object');
    return object.Body.transformToByteArray();
  });
  console.log(`Verified ${verified} ready media object checksum(s) across both tiers.`);
}

main()
  .catch(() => {
    console.error('Restore integrity check failed; inspect on the trusted operator machine.');
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
