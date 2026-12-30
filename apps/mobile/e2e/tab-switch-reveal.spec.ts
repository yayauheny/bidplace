import { expect, test, type Page } from '@playwright/test';
import { designTokens } from '@bidplace/design-tokens';

import {
  mockMotionAuthor,
  mockMotionWork,
  MOTION_WORK_PUBLIC_ID as PUBLIC_ID,
} from './support/motion-portfolio-fixtures';

const AUTHOR_SLUG = 'tab-reveal-author';
const SECTION_GAP = designTokens.space.sectionGap;
const TOLERANCE = 3;

const LONG_STORY = Array.from(
  { length: 36 },
  (_, index) =>
    `Параграф ${index + 1} длинной истории работы, чтобы вкладка История уходила далеко ниже дока и проверяла начало следующей вкладки.`,
).join('\n\n');

const LONG_BIO =
  'Длинная биография автора для проверки начала вкладки Об авторе после переключения вкладки. '.repeat(40);

async function scrollLabeled(page: Page, testId: string, top: number) {
  await page.evaluate(
    ({ id, nextTop }) => {
      const labeled = document.querySelector(`[data-testid="${id}"]`);
      if (!(labeled instanceof HTMLElement)) {
        throw new Error(`missing ${id}`);
      }
      const port =
        [labeled, ...labeled.querySelectorAll<HTMLElement>('*')].find(
          (node) => node.scrollHeight > node.clientHeight + 1,
        ) ?? labeled;
      port.scrollTop = nextTop;
      port.dispatchEvent(new Event('scroll', { bubbles: false }));
    },
    { id: testId, nextTop: top },
  );
}

async function scrollToMax(page: Page, testId: string) {
  await page.evaluate((id) => {
    const labeled = document.querySelector(`[data-testid="${id}"]`);
    if (!(labeled instanceof HTMLElement)) {
      throw new Error(`missing ${id}`);
    }
    const port =
      [labeled, ...labeled.querySelectorAll<HTMLElement>('*')].find(
        (node) => node.scrollHeight > node.clientHeight + 1,
      ) ?? labeled;
    port.scrollTop = port.scrollHeight - port.clientHeight;
    port.dispatchEvent(new Event('scroll', { bubbles: false }));
  }, testId);
}

async function workGeometry(page: Page) {
  return page.evaluate(() => {
    const header = document.querySelector('[data-testid="work-sticky-header"]');
    const tabs = document.querySelector('[data-testid="work-sticky-tabs"]');
    const panel = document.querySelector('[role="tabpanel"]');
    const media = document.querySelector('[data-testid="work-gallery-media"]');
    const selected = document.querySelector('[role="tab"][aria-selected="true"]');
    return {
      state: header?.getAttribute('data-state'),
      tabs: tabs?.getBoundingClientRect().toJSON(),
      panel: panel?.getBoundingClientRect().toJSON(),
      media: media?.getBoundingClientRect().toJSON(),
      focusedRole: document.activeElement?.getAttribute('role'),
      selectedTab: selected?.textContent?.trim() ?? '',
    };
  });
}

async function creatorGeometry(page: Page) {
  return page.evaluate(() => {
    const header = document.querySelector('[data-testid="creator-static-header"]');
    const tabs = header?.querySelector('[role="tablist"]');
    const panel = document.querySelector('[data-testid="author-content"]');
    const avatar = document.querySelector('[data-testid="creator-avatar"]');
    return {
      header: header?.getBoundingClientRect().toJSON(),
      tabs: tabs?.getBoundingClientRect().toJSON(),
      panel: panel?.getBoundingClientRect().toJSON(),
      avatar: avatar?.getBoundingClientRect().toJSON(),
      focusedRole: document.activeElement?.getAttribute('role'),
      viewportHeight: window.innerHeight,
    };
  });
}

function expectPanelStart(panelTop: number | undefined, desiredTop: number) {
  expect(panelTop).toBeGreaterThanOrEqual(desiredTop - TOLERANCE);
  expect(panelTop).toBeLessThanOrEqual(desiredTop + TOLERANCE);
}

async function waitForWorkPanelStart(page: Page) {
  await expect
    .poll(
      async () => {
        const geom = await workGeometry(page);
        const desired = (geom.tabs?.bottom ?? 0) + SECTION_GAP;
        return Math.abs((geom.panel?.top ?? -999) - desired);
      },
      { timeout: 4000 },
    )
    .toBeLessThanOrEqual(TOLERANCE);
  const geom = await workGeometry(page);
  expectPanelStart(geom.panel?.top, (geom.tabs?.bottom ?? 0) + SECTION_GAP);
  expect(geom.focusedRole).not.toBe('tabpanel');
  return geom;
}

async function waitForCreatorPanelStart(page: Page) {
  await expect
    .poll(
      async () => {
        const geom = await creatorGeometry(page);
        return Math.abs((geom.panel?.top ?? -999) - (geom.header?.bottom ?? 0));
      },
      { timeout: 4000 },
    )
    .toBeLessThanOrEqual(TOLERANCE);
  const geom = await creatorGeometry(page);
  // Confirmed static Creator header includes the category toolbar (Works)
  // and its row gap; panel starts at that full header boundary, not the tabs.
  expectPanelStart(geom.panel?.top, geom.header?.bottom ?? 0);
  expect(geom.panel?.top ?? -999).toBeGreaterThanOrEqual(0);
  expect(geom.panel?.top ?? 9999).toBeLessThan(geom.viewportHeight);
  expect(geom.focusedRole).not.toBe('tabpanel');
  return geom;
}

test('Work rest switch does not dock; deep switch reveals the new start', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 860 });
  await mockMotionWork(page, {
    story: LONG_STORY,
    heading: 'История работы',
    related: 2,
  });
  await page.goto(`/product/${PUBLIC_ID}`);
  await expect(page.getByTestId('work-history')).toBeVisible();

  await page.getByRole('tab', { name: 'Детали', exact: true }).click();
  await expect(page.getByText('Техника', { exact: true })).toBeVisible();
  const rest = await waitForWorkPanelStart(page);
  expect(rest.state).toBe('overlay');
  expect(rest.media?.y).toBeLessThan(8);

  await page.getByRole('tab', { name: 'История', exact: true }).click();
  await expect(page.getByTestId('work-history')).toBeVisible();
  await scrollToMax(page, 'product-scroll-view');
  await expect
    .poll(async () => (await workGeometry(page)).state, { timeout: 2000 })
    .toBe('docked');
  await page.getByRole('tab', { name: 'Детали', exact: true }).click();
  await expect(page.getByText('Техника', { exact: true })).toBeVisible();
  const details = await waitForWorkPanelStart(page);
  expect(details.state).toBe('docked');

  await page.getByRole('tab', { name: 'История', exact: true }).click();
  await expect(page.getByTestId('work-history')).toBeVisible();
  const story = await waitForWorkPanelStart(page);
  expect(story.state).toBe('docked');
});

test('keeps a direct Work ?tab= load at the page start', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 860 });
  await mockMotionWork(page, {
    story: LONG_STORY,
    heading: 'История работы',
    related: 2,
  });
  await page.goto(`/product/${PUBLIC_ID}?tab=details`);
  await expect(page.getByText('Техника', { exact: true })).toBeVisible();
  const geom = await workGeometry(page);
  expect(geom.state).toBe('overlay');
  expect(geom.media?.y).toBeLessThan(8);
  expect(geom.selectedTab).toContain('Детали');
});

test('keyboard Work tab switch reveals the new panel and keeps tab focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 860 });
  await mockMotionWork(page, {
    story: LONG_STORY,
    heading: 'История работы',
    related: 2,
  });
  await page.goto(`/product/${PUBLIC_ID}`);
  await expect(page.getByTestId('work-history')).toBeVisible();
  await scrollToMax(page, 'product-scroll-view');
  await expect
    .poll(async () => (await workGeometry(page)).state, { timeout: 2000 })
    .toBe('docked');
  await page.getByRole('tab', { name: 'История', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Детали', exact: true })).toBeFocused();
  await expect(page.getByText('Техника', { exact: true })).toBeVisible();
  const geom = await waitForWorkPanelStart(page);
  expect(geom.state).toBe('docked');
  expect(geom.focusedRole).toBe('tab');
});

test('short current deal panel can undock and still starts at the deal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 860 });
  await mockMotionWork(page, {
    story: LONG_STORY,
    heading: 'История работы',
    sale: true,
  });
  await page.goto(`/product/${PUBLIC_ID}`);
  await expect(page.getByTestId('work-history')).toBeVisible();
  await scrollToMax(page, 'product-scroll-view');
  await expect
    .poll(async () => (await workGeometry(page)).state, { timeout: 2000 })
    .toBe('docked');
  await page.getByRole('tab', { name: 'Как проходит сделка', exact: true }).click();
  await expect(
    page.getByTestId('work-deal').getByText('Работа бронируется.', { exact: true }),
  ).toBeVisible();
  const payment = await waitForWorkPanelStart(page);
  expect(payment.panel?.top ?? -1).toBeGreaterThanOrEqual(0);
});

test('Creator tabs switch normally after scrolling back into view', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 860 });
  await mockMotionAuthor(page, AUTHOR_SLUG, {
    works: 8,
    biography: LONG_BIO,
    colored: true,
  });
  await page.goto(`/seller/${AUTHOR_SLUG}`);
  await expect(page.getByTestId('creator-static-header')).toBeVisible();

  await page.getByRole('tab', { name: 'Об авторе', exact: true }).click();
  await expect(page.getByText('Биография', { exact: true })).toBeVisible();
  const rest = await waitForCreatorPanelStart(page);
  expect(rest.avatar?.width ?? 0).toBeGreaterThan(80);

  await page.getByRole('tab', { name: /^Работы/ }).click();
  await expect(page.getByRole('tab', { name: /^Работы/ }))
    .toHaveAttribute('aria-selected', 'true');
  await scrollLabeled(page, 'creator-scroll', 650);
  const deep = await creatorGeometry(page);
  expect(deep.header?.y ?? 999).toBeLessThan((rest.header?.y ?? 0) - 100);

  await page.getByRole('tab', { name: 'Об авторе', exact: true }).click();
  await expect(page.getByText('Биография', { exact: true })).toBeVisible();
  await waitForCreatorPanelStart(page);

  await page.getByRole('tab', { name: /^Работы/ }).click();
  await waitForCreatorPanelStart(page);
});
