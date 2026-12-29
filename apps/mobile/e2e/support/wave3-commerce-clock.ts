import { PrismaClient } from '../../../../packages/database/dist/index.js';

// Simulate the deadline crossing inside one disposable local browser scenario.
// Does not mutate bids, winning state or orders. The test must call the actual tick.
export async function expireCommerceAuction(listingId: string) {
  const databaseUrl = process.env.E2E_DATABASE_URL;
  if (!databaseUrl) throw Error('Explicit browser test database required');
  const target = new URL(databaseUrl);
  const socket = target.searchParams.get('host');
  if (
    !['127.0.0.1', 'localhost'].includes(target.hostname) ||
    (socket !== null && !socket.startsWith('/')) ||
    !/^auth_browser_[a-f0-9]{32}$/.test(
      target.searchParams.get('schema') ?? '',
    ) ||
    !/^[a-f0-9-]{36}$/i.test(listingId)
  )
    throw Error('A local, isolated auction fixture is required');
  const client = new PrismaClient({
    datasources: { db: { url: databaseUrl } },
  });
  try {
    const changed =
      await client.$executeRaw`UPDATE listings SET starts_at=clock_timestamp()-interval '2 days',
      original_ends_at=clock_timestamp()-interval '1 second', ends_at=clock_timestamp()-interval '1 millisecond'
      WHERE id=${listingId}::uuid AND type='AUCTION' AND status='LIVE'`;
    if (changed !== 1)
      throw Error('Expected exactly one active auction to expire');
  } finally {
    await client.$disconnect();
  }
}
