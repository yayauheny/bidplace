import { expect, test } from '@playwright/test';
import { withCurrentWorkDraft } from './support/current-work-draft';

// Device copy recovery is now inline and covered in product-story-revision.spec.ts.
// Exercise real remaining modal surfaces rather than recreating the retired copy dialog.
test('destructive draft confirmation and catalog sheet remain usable on short screens and resize', async ({
  browser,
}) => {
  await withCurrentWorkDraft(browser, async ({ page, id, read }) => {
    await page.setViewportSize({ width: 390, height: 400 });
    await page.goto('/products/' + id + '?flow=creation&step=4');
    const remove = page.getByRole('button', {
      name: 'Удалить черновик',
      exact: true,
    });
    await remove.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Удалить', exact: true }),
    ).toBeEnabled();
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await dialog.getByRole('button', { name: 'Отмена', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect((await read()).status).toBe('DRAFT');
    await page.setViewportSize({ width: 390, height: 400 });
    await page.goto('/works');
    const filters = page.getByRole('button', { name: 'Фильтры', exact: true });
    await filters.click();
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Применить', exact: true }),
    ).toBeEnabled();
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });
});
