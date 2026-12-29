import { expect, test } from '@playwright/test';
import {
  withCurrentWorkDraft,
  uploadDraftPhoto,
} from './support/current-work-draft';

test('a stale device story is recoverable as text but never silently replaces the current work', async ({
  browser,
}) => {
  await withCurrentWorkDraft(browser, async ({ page, id, userId, read }) => {
    const route = '/products/' + id + '?flow=creation&step=3';
    await page.goto('/products/' + id + '?flow=creation&step=2');
    await uploadDraftPhoto(page, id);
    await page.getByRole('button', { name: 'Продолжить', exact: true }).click();
    const text = page.getByPlaceholder('Начните писать здесь');
    await text.fill('История, сохранённая автором');
    await page.getByRole('button', { name: 'Закончить', exact: true }).click();
    await expect(page).toHaveURL(/step=4/);
    const before = await read();
    expect(before.storyBlocks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: 'История, сохранённая автором' }),
      ]),
    );
    const key = 'bidplace:draft:' + userId + ':product-story:' + id;
    const stale = 'Текст с другого устройства';
    await page.goto('/');
    await page.evaluate(
      ({ key, id, stale }) =>
        window.localStorage.setItem(
          key,
          JSON.stringify({
            base: id + ':0',
            values: {
              blocks: [{ key: 'local', type: 'PARAGRAPH', text: stale }],
            },
          }),
        ),
      { key, id, stale },
    );
    await page.goto(route);
    await expect(text).toHaveValue('История, сохранённая автором');
    await expect(page.getByText(stale, { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText(stale, { exact: true })).toBeVisible();
    await page
      .getByRole('button', {
        name: 'Удалить сохранённую копию текста',
        exact: true,
      })
      .click();
    await expect(page.getByText(stale, { exact: true })).toHaveCount(0);
    expect(
      await page.evaluate((k) => localStorage.getItem(k + '~recovery'), key),
    ).toBeNull();
    const after = await read();
    expect([after.contentVersion, after.storyBlocks]).toEqual([
      before.contentVersion,
      before.storyBlocks,
    ]);
  });
});
