import { expect, test } from '@playwright/test';
import { installShareCapture, readSharedFile } from './support/share-capture';
import { createAuctionFixture } from './support/e2e-fixtures';

test('exports work cards in all four formats with a public link', async ({
  page,
}) => {
  const { product } = await createAuctionFixture();
  await page.goto(`/product/${product.publicId}`);
  await installShareCapture(page);
  await page.getByRole('button', { name: 'Поделиться работой' }).click();
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(() => document.fonts.check('16px Inter_500Medium')),
  ).toBe(true);
  const dialog = page.getByRole('dialog', { name: 'Поделиться' });
  let sequence = 0;
  for (const format of ['История', 'Публикация', 'Квадрат', 'Оригинал']) {
    await dialog.getByRole('button', { name: format, exact: true }).click();
    await dialog
      .getByRole('button', { name: 'Подготовить изображение' })
      .click();
    await expect(
      dialog.getByRole('img', { name: 'Превью карточки' }),
    ).toBeVisible();
    await dialog.getByRole('button', { name: 'Подготовить файл' }).click();
    sequence += 1;
    await dialog
      .getByRole('button', { name: 'Поделиться изображением' })
      .click();
    await expect
      .poll(async () => (await readSharedFile(page))?.sequence)
      .toBe(sequence);
    const shared = await readSharedFile(page);
    if (!shared) throw Error('OS share received no file');
    expect(shared.url).toContain(`/works/${product.publicId}`);
    expect(shared.text).toContain(`bid.place/works/${product.publicId}`);
    expect(shared.text).not.toContain('127.0.0.1');
    expect(shared.type).toBe('image/jpeg');
    const expected: Record<string, number[]> = {
      История: [1080, 1920],
      Публикация: [1080, 1350],
      Квадрат: [1080, 1080],
    };
    if (expected[format])
      expect([shared.width, shared.height]).toEqual(expected[format]);
    else
      expect(Math.max(shared.width, shared.height)).toBeLessThanOrEqual(2048);
    expect(shared.bytesLength).toBeGreaterThan(1000);
    expect(shared.signature.slice(0, 3)).toEqual([0xff, 0xd8, 0xff]);
  }
});
