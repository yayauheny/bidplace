import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const database = resolve(import.meta.dirname, '..');
const scratch = mkdtempSync(join(tmpdir(), 'bidplace-codegen-'));
try {
  // Generate from an isolated schema so Prisma never discovers repository dotenv files.
  mkdirSync(join(scratch, 'prisma'));
  copyFileSync(
    join(database, 'prisma/schema.prisma'),
    join(scratch, 'prisma/schema.prisma'),
  );
  symlinkSync(
    join(database, 'node_modules'),
    join(scratch, 'node_modules'),
    'junction',
  );
  symlinkSync(join(database, 'src'), join(scratch, 'src'), 'junction');
  writeFileSync(
    join(scratch, 'package.json'),
    '{"name":"bidplace-codegen","private":true}',
  );
  execFileSync(
    process.execPath,
    [
      join(database, 'node_modules/prisma/build/index.js'),
      'generate',
      '--schema=prisma/schema.prisma',
    ],
    {
      cwd: scratch,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        TMPDIR: process.env.TMPDIR,
        PRISMA_GENERATE_SKIP_AUTOINSTALL: '1',
        DATABASE_URL: 'postgresql://unused@127.0.0.1:1/bidplace_codegen',
      },
      stdio: 'inherit',
    },
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
