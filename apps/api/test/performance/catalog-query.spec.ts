import { performance } from 'node:perf_hooks';
import { expect, it } from 'vitest';
import { PrismaClient, type Prisma } from '@bidplace/database';
import type { PrismaService } from '../../src/core/database';
import { PortfolioService } from '../../src/portfolio/portfolio.service';
import { createIntegrationDatabaseContext } from '../integration/test-database';

// Synthetic representative metadata, no object storage traffic and no production SLA claim.
// This benchmark belongs to the explicit performance suite, not ordinary unit/integration runs.
it('reports actual catalog queries at 1000 authors and 10000 works', async () => {
  const context = await createIntegrationDatabaseContext();
  const db = context.prisma;
  const logged = new PrismaClient({
    datasourceUrl: context.databaseUrl,
    log: [{ emit: 'event', level: 'query' }],
  });
  try {
    await db.$executeRaw`INSERT INTO users (email,slug,email_verified_at)
      SELECT 'perf-'||n||'@catalog.test','perf-'||n,now() FROM generate_series(1,1000) n`;
    await db.$executeRaw`INSERT INTO authors (user_id,full_name,country,city,bio,discipline,status,published_at)
      SELECT id,'Perf Author '||slug,'BY','Minsk','Synthetic profile','Ceramics','APPROVED',now() FROM users`;
    await db.$executeRaw`WITH owners AS (SELECT id,row_number() OVER (ORDER BY id) i FROM authors),
      cats AS (SELECT id,row_number() OVER (ORDER BY id) i FROM categories)
      INSERT INTO works (public_id,author_id,category_id,title,materials,status,published_at)
      SELECT 'p'||lpad(n::text,10,'0'),o.id,c.id,
        CASE WHEN n%37=0 THEN 'Rare-cobalt ceramic '||n ELSE 'Ceramic work '||n END,
        'Clay, glaze','APPROVED',now()-n*interval '1 second'
      FROM generate_series(1,10000) n JOIN owners o ON o.i=(n%1000)+1 JOIN cats c ON c.i=(n%18)+1`;
    await db.$executeRaw`INSERT INTO media_assets(author_id,work_id,kind,state,position,generation)
      SELECT id,NULL,'AVATAR'::"MediaKind",'READY'::"MediaAssetState",NULL,1 FROM authors
      UNION ALL SELECT author_id,id,'WORK_PHOTO'::"MediaKind",'READY'::"MediaAssetState",0,1 FROM works`;
    await db.$executeRaw`INSERT INTO media_objects(asset_id,variant,tier,pipeline_version,publication_generation,
        object_key,mime_type,byte_length,sha256,width,height,public_url,state)
      SELECT a.id,v::"MediaVariant",'PUBLIC','p2',1,
        'assets/'||a.id||'/g1/p2/'||lower(v)||'.webp','image/webp',100,repeat('a',64),640,640,
        'https://images.example.test/assets/'||a.id||'/g1/p2/'||lower(v)||'.webp','READY'
      FROM media_assets a CROSS JOIN LATERAL unnest(CASE WHEN a.kind='AVATAR' THEN ARRAY['PREVIEW'] ELSE ARRAY['PREVIEW','FULL'] END) v`;
    await db.$executeRaw`INSERT INTO media_objects(asset_id,variant,tier,pipeline_version,publication_generation,object_key,mime_type,byte_length,sha256,width,height,state)
      SELECT a.id,v::"MediaVariant",'PRIVATE','p2',0,'fixture/'||a.id||'/'||lower(v),'image/webp',100,repeat('a',64),640,640,'READY'
      FROM media_assets a CROSS JOIN unnest(ARRAY['SOURCE','PREVIEW']) v`;
    for (const table of [
      'users',
      'authors',
      'works',
      'media_assets',
      'media_objects',
      'work_story_blocks',
    ]) {
      // Fixed names only, scoped by the disposable schema URL.
      await db.$executeRawUnsafe(`ANALYZE "${table}"`);
    }
    const category = await db.category.findUniqueOrThrow({
      where: { slug: 'other' },
    });
    const queries: Prisma.QueryEvent[] = [];
    let capture = false;
    logged.$on('query', (event) => {
      if (capture) queries.push(event);
    });
    const service = new PortfolioService(logged as PrismaService);
    const report = async (label: string, call: () => Promise<unknown>) => {
      queries.length = 0;
      capture = true;
      const start = performance.now();
      let result: unknown;
      try {
        result = await call();
      } finally {
        capture = false;
      }
      const elapsed = performance.now() - start;
      expect(queries.length).toBeGreaterThan(0);
      expect(queries.length).toBeLessThan(12);
      console.log(
        `${label}: ${elapsed.toFixed(2)} ms client, ${queries.length} statements`,
      );
      const main = queries[0]!;
      // Prisma debug query parameters lose pg's UUID/enum parameter types when rebound
      // through $queryRaw. Use quoted literals for *these generated synthetic values*
      // to let PostgreSQL infer the original types and inspect the actual query shape.
      const params: unknown[] = JSON.parse(main.params);
      const sql = main.query.replace(/\$(\d+)/g, (_, index: string) => {
        const value = params[Number(index) - 1];
        if (typeof value === 'string')
          return `'${value.replaceAll("'", "''")}'`;
        if (typeof value === 'number' && Number.isFinite(value))
          return String(value);
        if (typeof value === 'boolean' || value === null) return String(value);
        throw new Error('Unsupported synthetic benchmark parameter');
      });
      const plan = await logged.$queryRawUnsafe<
        Array<{ 'QUERY PLAN': string }>
      >('EXPLAIN (ANALYZE, BUFFERS) ' + sql);
      console.log(plan.map((row) => row['QUERY PLAN']).join('\n'));
      return result;
    };
    await report('Category newest', async () => {
      const result = await service.listWorks({
        page: 1,
        limit: 20,
        sort: 'newest',
        category: category.id,
      });
      expect(result.works).toHaveLength(20);
      return result;
    });
    await report('Rare q + category', async () => {
      const result = await service.listWorks({
        page: 1,
        limit: 20,
        sort: 'newest',
        category: category.id,
        q: 'Rare-cobalt',
      });
      expect(result.works.length).toBeGreaterThan(0);
      return result;
    });
    await report('Global rare q', async () => {
      const result = await service.listWorks({
        page: 1,
        limit: 20,
        sort: 'newest',
        q: 'Rare-cobalt',
      });
      expect(result.works).toHaveLength(20);
      return result;
    });
    await report('Author q', async () => {
      const result = await service.listAuthors({
        page: 1,
        limit: 20,
        sort: 'added',
        q: 'Perf Author perf-99',
      });
      expect(result.authors.length).toBeGreaterThan(0);
      return result;
    });
  } finally {
    await logged.$disconnect();
    await context.cleanup();
  }
});
