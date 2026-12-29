// Playwright runs this after its owned API has prepared the disposable DB.
import { seedPublicPortfolio } from './e2e-fixtures';

export default async function setup() {
  await seedPublicPortfolio();
}
