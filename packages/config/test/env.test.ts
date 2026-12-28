import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createEnvInput, loadEnvFile, parseEnv } from '../src';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function writeSyntheticEnv(contents: string): string {
  const directory = mkdtempSync(join(tmpdir(), 'bidplace-config-'));
  directories.push(directory);
  const filePath = join(directory, 'synthetic.env');
  writeFileSync(filePath, contents);
  return filePath;
}

describe('loadEnvFile', () => {
  it('treats missing or empty files as no overrides', () => {
    const directory = mkdtempSync(join(tmpdir(), 'bidplace-config-'));
    directories.push(directory);

    const absent = join(directory, 'missing.env');
    expect(loadEnvFile(absent)).toEqual({});
    expect(loadEnvFile(writeSyntheticEnv(''))).toEqual({});
    expect(createEnvInput(absent, { ONLY: 'env' })).toEqual({ ONLY: 'env' });
  });

  it('uses Node env syntax for CRLF, comments, quoted values, duplicates and escapes', () => {
    const filePath = writeSyntheticEnv(
      [
        '# comment',
        '',
        'FOO=bar',
        'QUOTED="bar baz"',
        "SINGLE='bar baz'",
        'EMPTY=',
        'DUP=one',
        'DUP=two',
        'SPACED=" hello "',
        'export EXPORTED=yes',
        'INLINE=bar # comment',
        'QUOTED_HASH="bar # stays"',
        String.raw`ESCAPED="hello\nworld"`,
      ].join('\r\n'),
    );

    expect(loadEnvFile(filePath)).toEqual({
      FOO: 'bar',
      QUOTED: 'bar baz',
      SINGLE: 'bar baz',
      EMPTY: '',
      DUP: 'two',
      SPACED: ' hello ',
      EXPORTED: 'yes',
      INLINE: 'bar',
      QUOTED_HASH: 'bar # stays',
      ESCAPED: 'hello\nworld',
    });
  });

  it('strips one leading BOM and keeps a BOM inside a quoted value', () => {
    const filePath = writeSyntheticEnv(
      `\uFEFFFOO=bar\nQUOTED="pre\uFEFFpost"\n\uFEFFSECOND=kept\n\uFEFF\uFEFFDOUBLE=kept`,
    );

    expect(loadEnvFile(filePath)).toEqual({
      FOO: 'bar',
      QUOTED: 'pre\uFEFFpost',
      '\uFEFFSECOND': 'kept',
      '\uFEFF\uFEFFDOUBLE': 'kept',
    });
    expect(loadEnvFile(writeSyntheticEnv('\uFEFF\uFEFFFOO=bar'))).toEqual({
      '\uFEFFFOO': 'bar',
    });
  });
});

describe('createEnvInput', () => {
  it('lets the explicit env override file values', () => {
    const filePath = writeSyntheticEnv(
      ['SHARED=from-file', 'FILE_ONLY=file', 'EMPTY_OVERRIDE=from-file'].join('\n'),
    );

    expect(
      createEnvInput(filePath, {
        SHARED: 'from-env',
        ENV_ONLY: 'env',
        EMPTY_OVERRIDE: '',
      }),
    ).toMatchObject({
      SHARED: 'from-env',
      FILE_ONLY: 'file',
      ENV_ONLY: 'env',
      EMPTY_OVERRIDE: '',
    });
  });

});

describe('parseEnv', () => {
  it('validates the supplied env with the caller schema', () => {
    const schema = z.object({
      PORT: z.coerce.number().int().positive(),
    });

    expect(parseEnv(schema, { PORT: '3001' })).toEqual({ PORT: 3001 });
    expect(() => parseEnv(schema, { PORT: '0' })).toThrow();
  });
});
