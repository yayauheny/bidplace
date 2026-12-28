import { copyFileSync, readdirSync } from 'node:fs';

const source = new URL('../src/generated/prisma/', import.meta.url);
const target = new URL('../dist/generated/prisma/', import.meta.url);
const engines = readdirSync(source).filter((file) => file.endsWith('.node'));
if (engines.length === 0) {
  throw new Error('Prisma native query engine missing; generate the client before building');
}
for (const engine of engines) {
  copyFileSync(new URL(engine, source), new URL(engine, target));
}
