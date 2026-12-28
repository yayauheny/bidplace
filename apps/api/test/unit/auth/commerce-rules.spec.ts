import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readPublishedTradeRules } from '../../../src/auth/legal-documents';

const fixture = vi.hoisted(() => ({
  edition: 'portfolio-legal-2026-10-12',
  rules: '',
  pack: 'Agreement',
}));
vi.mock('node:fs', () => ({
  existsSync: (path: string) =>
    !path.endsWith('05-deal-rules.md') || Boolean(fixture.rules),
  readFileSync: (path: string) =>
    path.endsWith('05-deal-rules.md')
      ? fixture.rules
      : `Редакция: \`${fixture.edition}\`\n\n${fixture.pack}`,
}));
describe('published commerce rules', () => {
  beforeEach(() => {
    fixture.edition = 'portfolio-legal-2026-10-12';
    fixture.rules = '';
    fixture.pack = 'Agreement';
  });
  it('fails closed for the portfolio-only pack, even if an isolated rules file is present', () => {
    fixture.rules = 'Редакция: `commerce-legal-2026-12-28`\nTerms';
    expect(() => readPublishedTradeRules()).toThrow();
  });
  it('requires the complete commerce edition and binds its version to exact text', () => {
    fixture.edition = 'commerce-legal-2026-12-28';
    fixture.rules = 'Редакция: `commerce-legal-2026-12-28`\nTerms';
    const version = readPublishedTradeRules().version;
    fixture.rules += ' Revised';
    expect(readPublishedTradeRules().version).not.toBe(version);
    fixture.pack = '[unfinished]';
    expect(() => readPublishedTradeRules()).toThrow();
  });
});
