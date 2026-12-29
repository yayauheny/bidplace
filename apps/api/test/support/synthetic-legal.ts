import { join } from 'node:path';
import { writeFileSync } from 'node:fs';

const portfolioFiles = [
  '01-user-agreement.md',
  '02-privacy-policy.md',
  '03-pd-consent.md',
  '04-author-rules.md',
  '06-prohibited.md',
] as const;

/** Only inside a disposable test directory, never a published legal edition. */
export function writeSyntheticLegalPack(
  directory: string,
  scope: 'portfolio' | 'commerce',
) {
  const files =
    scope === 'commerce'
      ? [...portfolioFiles, '05-deal-rules.md']
      : portfolioFiles;
  for (const file of files)
    writeFileSync(
      join(directory, file),
      `Редакция: \`${scope}-legal-2030-01-01\`\n\n# Тестовый документ: ${file}\n\nТолько для изолированного тестирования.\n`,
      { flag: 'wx', mode: 0o600 },
    );
}
