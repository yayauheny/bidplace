import { expect, test, type Page } from '@playwright/test';

import {
  mockMotionAuthor,
  mockMotionWork,
  MOTION_WORK_PUBLIC_ID as PUBLIC_ID,
} from './support/motion-portfolio-fixtures';

const story = 'История работы для шаринга.';

function dialog(page: Page) {
  return page.getByRole('dialog', { name: 'Поделиться' });
}

async function expectOneSheet(page: Page) {
  await expect(dialog(page)).toHaveCount(1);
  await expect(dialog(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Закрыть окно' })).toHaveCount(
    1,
  );
}

async function closeWithX(page: Page) {
  await page.getByRole('button', { name: 'Закрыть окно' }).click();
  await expect(dialog(page)).toHaveCount(0, { timeout: 2000 });
}

async function expectClosed(page: Page) {
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Закрыть окно' })).toHaveCount(
    0,
  );
}

test.describe('share sheet motion', () => {
  test('opens one Work sheet and closes it with X', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 860 });
    await mockMotionWork(page, { story });
    await page.goto(`/product/${PUBLIC_ID}`);
    await expect(
      page.getByRole('button', { name: 'Поделиться работой' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Поделиться работой' }).click();
    await expectOneSheet(page);
    await closeWithX(page);
    await expectClosed(page);
  });

  test('does not duplicate the Work sheet on rapid open and close', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 860 });
    await mockMotionWork(page, { story });
    await page.goto(`/product/${PUBLIC_ID}`);
    const share = page.getByRole('button', { name: 'Поделиться работой' });
    await expect(share).toBeVisible();
    await share.evaluate((button) => {
      if (!(button instanceof HTMLElement)) {
        throw new Error('missing share control');
      }
      button.click();
      button.click();
    });
    await expectOneSheet(page);
    await closeWithX(page);
    await share.click();
    await expectOneSheet(page);
    await page.getByRole('button', { name: 'Закрыть окно' }).click();
    await share.click();
    await expectOneSheet(page);
    await closeWithX(page);
    await expectClosed(page);
  });

  test('opens one compact Creator sheet and closes it with Escape', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 860 });
    await mockMotionAuthor(page, 'motion-share');
    await page.goto('/seller/motion-share');
    const share = page.getByRole('button', { name: 'Поделиться профилем' });
    await expect(share).toBeVisible();
    const expectOneCompactSheet = async () => {
      await expect(dialog(page)).toHaveCount(1);
      await expect(dialog(page)).toBeVisible();
      await expect(dialog(page).getByRole('button', { name: 'Ссылка на профиль', exact: true })).toHaveCount(1);
      await expect(dialog(page).getByRole('button', { name: 'Пожаловаться на автора', exact: true })).toHaveCount(1);
      // Creator uses the approved compact FilterSheet, whose handle/backdrop and
      // Escape dismiss it; the Work ShareSheet retains its separate X control.
      await expect(dialog(page).getByRole('button', { name: 'Закрыть окно' })).toHaveCount(0);
    };
    const closeCompactSheet = async () => {
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toHaveCount(0, { timeout: 2000 });
      await expect(share).toBeFocused();
    };
    await share.evaluate((button) => {
      if (!(button instanceof HTMLElement)) {
        throw new Error('missing share control');
      }
      button.click();
      button.click();
    });
    await expectOneCompactSheet();
    await closeCompactSheet();
    await share.click();
    await expectOneCompactSheet();
    await closeCompactSheet();
    await expectClosed(page);
  });
});
