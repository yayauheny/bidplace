import { describe, expect, it } from 'vitest';

import { Decimal, Prisma, PrismaClient } from '../src';

describe('database public exports', () => {
  it('exports the database client and canonical Decimal type through the package entry', () => {
    expect(typeof PrismaClient).toBe('function');
    expect(Prisma.Decimal).toBe(Decimal);
  });
});
