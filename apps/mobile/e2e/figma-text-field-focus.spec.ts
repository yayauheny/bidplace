import { expect, test, type Locator, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import {
  commerceAvailabilitySchema,
  portfolioWorkDetailResponseSchema,
  sellerProfileResponseSchema,
  serviceRulesResponseSchema,
  type SellerProfile,
} from '@bidplace/contracts';
import { mockSessionHeaders } from './support/mock-session';
import { e2eApiBaseURL } from './support/e2e-env';

const focusBorder = 'rgb(18, 18, 18)';
const errorBorder = 'rgb(255, 0, 0)';
const disabledBorder = 'rgb(138, 138, 138)';
const now = '2026-10-06T12:00:00.000Z';
const userId = '11111111-1111-4111-8111-111111111111';
const profileId = '22222222-2222-4222-8222-222222222222';
const avatarId = '33333333-3333-4333-8333-333333333333';
const workImageId = '44444444-4444-4444-8444-444444444444';
const profileSlug = 'field-focus';

const anonymous = { status: 401, body: { message: 'Unauthorized' } };

function user(emailVerifiedAt: string | null) {
  return {
    id: userId,
    email: 'field-focus@bidplace.test',
    phone: null,
    emailVerifiedAt,
    phoneVerifiedAt: null,
    acceptedRulesVersion: null,
    displayName: 'Field Focus',
    slug: null,
    role: 'user',
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };
}

function profile(status: SellerProfile['status']) {
  return sellerProfileResponseSchema.parse({
    sellerProfile: {
      id: profileId,
      userId,
      slug: profileSlug,
      discipline: 'живопись',
      fullName: 'Field Focus',
      country: 'BY',
      city: 'Minsk',
      biography: 'Короткое описание для проверки поля.',
      telegramUrl: null,
      instagramUrl: null,
      websiteUrl: null,
      publicEmail: null,
      showContactsToBuyer: false,
      status,
      contentVersion: 1,
      avatar: {
        id: avatarId,
        kind: 'AVATAR',
        state: 'READY',
        position: null,
        previewUrl: `/api/images/${avatarId}`,
        fullUrl: null,
        width: 616,
        height: 616,
      },
      profilePhotoUrl: `/api/images/${avatarId}`,
      publicationReady: true,
      lastModerationReason: null,
      createdAt: now,
      updatedAt: now,
    },
  });
}

const profileUser = { ...user(now), slug: profileSlug };

async function mockApi(
  page: Page,
  routes: Record<string, { status: number; body: unknown }>,
) {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.port !== new URL(e2eApiBaseURL).port) {
      await route.continue();
      return;
    }
    const match = routes[`${route.request().method()} ${url.pathname}`];
    if (
      route.request().method() === 'GET' &&
      [`/api/images/${avatarId}`, `/api/images/${workImageId}`].includes(
        url.pathname,
      )
    ) {
      await route.fulfill({
        path: resolve(
          __dirname,
          url.pathname === `/api/images/${avatarId}`
            ? 'fixtures/author-portrait.png'
            : 'fixtures/work-photo.webp',
        ),
        contentType:
          url.pathname === `/api/images/${avatarId}`
            ? 'image/png'
            : 'image/webp',
      });
      return;
    }
    if (!match) {
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'not stubbed' }),
      });
      return;
    }
    await route.fulfill({
      status: match.status,
      ...(url.pathname === '/api/auth/me' && match.status === 200
        ? { headers: mockSessionHeaders }
        : {}),
      contentType: 'application/json',
      body: JSON.stringify(match.body),
    });
  });
}

function lockedField(node: HTMLElement) {
  if (
    !(node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement)
  )
    return false;
  return (
    node.disabled ||
    node.readOnly ||
    node.getAttribute('aria-disabled') === 'true'
  );
}

async function fieldChrome(field: Locator) {
  return field.evaluate((node) => {
    const normalize = (value: string) => {
      const match = value
        .replaceAll(' ', '')
        .match(/^rgba?\((\d+),(\d+),(\d+)/);
      return match ? `rgb(${match[1]}, ${match[2]}, ${match[3]})` : value;
    };
    const input = getComputedStyle(node);
    let borderColor = '';
    let current = node.parentElement;
    for (let depth = 0; depth < 6 && current; depth += 1) {
      const shell = getComputedStyle(current);
      if (shell.borderTopStyle !== 'none' && shell.borderTopWidth !== '0px') {
        borderColor = normalize(shell.borderTopColor);
        break;
      }
      current = current.parentElement;
    }
    return {
      outlineStyle: input.outlineStyle,
      outlineWidth: input.outlineWidth,
      borderColor,
    };
  });
}

test('global input focus ring stays available outside FigmaTextField', async ({
  page,
}) => {
  await mockApi(page, { 'GET /api/auth/me': anonymous });
  await page.goto('/login');
  await expect(
    page.getByRole('textbox', { name: 'Электронная почта', exact: true }),
  ).toBeVisible();
  // The login form lives in a trapped Radix focus scope since 99d22056, so page focus
  // cannot leave the auth sheet; park a plain probe input inside the sheet instead.
  await page.evaluate(() => {
    const probe = document.createElement('input');
    probe.type = 'text';
    probe.setAttribute('aria-label', 'Глобальный контур');
    document.querySelector('[role="dialog"]')?.prepend(probe);
  });
  const probe = page.getByRole('textbox', { name: 'Глобальный контур' });
  const close = page.getByRole('button', { name: 'Закрыть', exact: true });
  await close.click({ trial: true });
  await close.focus();
  await close.press('Shift+Tab');
  await expect(probe).toBeFocused();
  let chrome = await fieldChrome(probe);
  expect(chrome.outlineStyle).not.toBe('none');
  expect(chrome.outlineWidth).toBe('2px');
  // Same contract on the way back: keyboard-only, no scripted focus.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Закрыть' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(probe).toBeFocused();
  chrome = await fieldChrome(probe);
  expect(chrome.outlineStyle).not.toBe('none');
  expect(chrome.outlineWidth).toBe('2px');
});

test('field focus stays on the shell for click and tab', async ({ page }) => {
  await mockApi(page, { 'GET /api/auth/me': anonymous });
  await page.goto('/login');
  const email = page.getByRole('textbox', {
    name: 'Электронная почта',
    exact: true,
  });
  await email.click();
  await expect(email).toBeFocused();
  await expect
    .poll(async () => (await fieldChrome(email)).outlineStyle)
    .toBe('none');
  await expect
    .poll(async () => (await fieldChrome(email)).outlineWidth)
    .toBe('0px');
  await expect
    .poll(async () => (await fieldChrome(email)).borderColor)
    .toBe(focusBorder);

  await page.keyboard.press('Tab');
  const password = page.getByRole('textbox', { name: 'Пароль', exact: true });
  await expect(password).toBeFocused();
  await expect
    .poll(async () => (await fieldChrome(password)).outlineStyle)
    .toBe('none');
  await expect
    .poll(async () => (await fieldChrome(password)).borderColor)
    .toBe(focusBorder);

  await page.keyboard.press('Shift+Tab');
  await expect(email).toBeFocused();
  await expect
    .poll(async () => (await fieldChrome(email)).borderColor)
    .toBe(focusBorder);
  await expect
    .poll(async () => (await fieldChrome(email)).outlineStyle)
    .toBe('none');
});

test('verification field keeps the error shell without a native ring', async ({
  page,
}) => {
  await mockApi(page, {
    'GET /api/auth/me': { status: 200, body: { user: user(null) } },
    'GET /api/auth/email/state': {
      status: 200,
      body: {
        serverNow: now,
        email: 'field-focus@bidplace.test',
        verified: false,
        sendStatus: 'accepted',
        codeExpiresAt: null,
        resendAvailableAt: null,
        pausedUntil: null,
        quotaResetsAt: null,
      },
    },
    'POST /api/auth/email/request': {
      status: 200,
      body: { ok: true, delivery: 'accepted' },
    },
    'POST /api/auth/email/verify': {
      status: 403,
      body: { status: 403, code: 'OTP_INVALID', message: 'OTP is invalid' },
    },
  });
  // Sheet controls animate in; freeze motion so the submit button can settle (repo e2e pattern).
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/verify-email');
  const code = page.getByRole('textbox', { name: 'Код из письма' });
  await expect(code).toBeVisible();
  await code.click();
  // The submit stays disabled until six digits (current contract); a rejected code
  // paints the cells red without a native ring.
  await code.fill('000000');
  await page.getByRole('button', { name: 'Завершить', exact: true }).click();
  await expect(
    page.getByText('Код не подошёл. Измените его, затем повторите проверку.'),
  ).toBeVisible();
  await code.click();
  await expect(code).toBeFocused();
  await expect
    .poll(async () => (await fieldChrome(code)).outlineStyle)
    .toBe('none');
  const cellBorder = await page
    .locator('[data-auth-code-cell]')
    .first()
    .evaluate((node) => {
      const match = getComputedStyle(node)
        .borderTopColor.replaceAll(' ', '')
        .match(/^rgba?\((\d+),(\d+),(\d+)/);
      return match
        ? `rgb(${match[1]}, ${match[2]}, ${match[3]})`
        : getComputedStyle(node).borderTopColor;
    });
  expect(cellBorder).toBe(errorBorder);
});

test('login validation error keeps a single shell border', async ({ page }) => {
  await mockApi(page, { 'GET /api/auth/me': anonymous });
  await page.goto('/login');
  const email = page.getByRole('textbox', {
    name: 'Электронная почта',
    exact: true,
  });
  await email.fill('not-an-email');
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByText('Введите корректный email')).toBeVisible();
  await email.click();
  await expect(email).toBeFocused();
  await expect
    .poll(async () => (await fieldChrome(email)).outlineStyle)
    .toBe('none');
  await expect
    .poll(async () => (await fieldChrome(email)).borderColor)
    .toBe(errorBorder);
});

test('disabled fields do not take a native ring', async ({ page }) => {
  await mockApi(page, {
    'GET /api/auth/me': { status: 200, body: { user: profileUser } },
    'GET /api/seller/profile': { status: 200, body: profile('PENDING_REVIEW') },
  });
  await page.goto('/profile');
  // The profile form is single-line since the onboarding rework (3d9b4a87);
  // multiline field style is covered by figma-text-field-style.spec.
  const nickname = page
    .getByRole('textbox', { name: 'Никнейм', exact: true })
    .filter({ visible: true });
  const about = page
    .getByRole('textbox', { name: 'Коротко о себе *', exact: true })
    .filter({ visible: true });
  await expect(nickname).toBeVisible();
  await expect(about).toBeVisible();
  await expect.poll(async () => nickname.evaluate(lockedField)).toBe(true);
  await expect.poll(async () => about.evaluate(lockedField)).toBe(true);
  await nickname.click({ force: true });
  await expect
    .poll(async () => (await fieldChrome(nickname)).outlineStyle)
    .toBe('none');
  await expect
    .poll(async () => (await fieldChrome(nickname)).borderColor)
    .toBe(disabledBorder);
  await about.click({ force: true });
  await expect
    .poll(async () => (await fieldChrome(about)).outlineStyle)
    .toBe('none');
  await expect
    .poll(async () => (await fieldChrome(about)).borderColor)
    .toBe(disabledBorder);
});

test('calendar keyboard focus uses the shared monochrome role', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const publicId = 'fieldwork01';
  const rulesVersion = 'field-focus-rules';
  const detail = portfolioWorkDetailResponseSchema.parse({
    work: {
      id: '55555555-5555-4555-8555-555555555555',
      publicId,
      title: 'Работа для проверки календаря',
      categoryId: '66666666-6666-4666-8666-666666666666',
      story: null,
      technique: null,
      materials: 'Бумага',
      dimensions: null,
      year: null,
      uniqueness: null,
      condition: 'Новая',
      provenance: 'Работа автора',
      deliveryInfo: 'Лично',
      images: [
        {
          id: workImageId,
          kind: 'WORK_PHOTO',
          state: 'READY',
          position: 0,
          previewUrl: `/api/images/${workImageId}`,
          fullUrl: null,
          width: 200,
          height: 120,
        },
      ],
      creationStory: { blocks: [] },
      storyImages: [],
      publishedAt: now,
      sharePath: `/works/${publicId}`,
    },
    author: {
      id: profileId,
      slug: profileSlug,
      fullName: profileUser.displayName,
      country: 'Беларусь',
      city: 'Minsk',
      discipline: 'живопись',
      biography: 'Короткое описание для проверки поля.',
      telegramUrl: null,
      instagramUrl: null,
      websiteUrl: null,
      publicEmail: null,
      profilePhotoUrl: `/api/images/${avatarId}`,
      sharePath: `/authors/${profileSlug}`,
    },
    relatedWorks: [],
  });
  await mockApi(page, {
    'GET /api/auth/me': {
      status: 200,
      body: { user: { ...profileUser, acceptedRulesVersion: rulesVersion } },
    },
    'GET /api/seller/profile': { status: 200, body: profile('APPROVED') },
    [`GET /api/works/${publicId}`]: { status: 200, body: detail },
    [`GET /api/works/${publicId}/lot`]: { status: 200, body: null },
    'GET /api/commerce/availability': {
      status: 200,
      body: commerceAvailabilitySchema.parse({ auction: true, fixed: false }),
    },
    'GET /api/auth/rules': {
      status: 200,
      body: serviceRulesResponseSchema.parse({
        rules: {
          version: rulesVersion,
          owner: 'Тестовый оператор',
          contact: 'field-focus@bidplace.test',
          text: 'Тестовые правила для визуальной проверки.',
        },
      }),
    },
  });
  const mutations: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (
      request.method() !== 'GET' &&
      /\/api\/(works|listings|auth\/rules)/.test(path) &&
      request.method() !== 'OPTIONS'
    )
      mutations.push(path);
  });
  await page.goto(`/product/${publicId}`);
  await page
    .getByRole('button', { name: 'Выставить на продажу', exact: true })
    .click();
  const sale = page.getByRole('dialog', {
    name: 'Выставить на продажу',
    exact: true,
  });
  await expect(sale).toBeVisible();
  await sale.getByRole('button', { name: 'Дата и время', exact: true }).click();
  await sale.getByRole('button', { name: 'Дата начала', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Дата начала', exact: true });
  await expect(dialog).toBeVisible();
  const month = dialog.getByLabel('Месяц календаря', { exact: true });
  await month.focus();
  await month.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(month).toBeFocused();
  await expect(month).toHaveCSS('outline-color', focusBorder);
  await expect(month).toHaveCSS('outline-style', 'solid');
  const initialMonth = await month.inputValue();
  await dialog
    .getByRole('button', { name: 'Следующий месяц', exact: true })
    .click();
  await expect(month).not.toHaveValue(initialMonth);
  const days = dialog
    .getByRole('gridcell', { disabled: false })
    .getByRole('button', { disabled: false });
  const day = days.first();
  await day.focus();
  await expect(day).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(day).not.toBeFocused();
  await expect
    .poll(() =>
      days.evaluateAll((buttons) => {
        const focused = buttons.find(
          (button) => button.ownerDocument.activeElement === button,
        );
        if (!focused) return null;
        const { outlineColor, outlineStyle } = getComputedStyle(focused);
        return { outlineColor, outlineStyle };
      }),
    )
    .toEqual({ outlineColor: focusBorder, outlineStyle: 'solid' });
  await page.keyboard.press('Enter');
  const selected = dialog.getByText(/^Выбрано: \d{2}\.\d{2}\.\d{4}$/);
  await expect(selected).toBeVisible();
  const selectedDate = (await selected.innerText()).replace('Выбрано: ', '');
  await dialog.getByRole('button', { name: 'Выбрать', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(sale).toBeVisible();
  await expect(
    sale
      .getByRole('button', { name: 'Дата начала', exact: true })
      .getByText(selectedDate, { exact: true }),
  ).toBeVisible();
  expect(mutations).toEqual([]);
});

for (const touch of [true, false]) {
  test.describe(
    touch ? 'touch field typography' : 'desktop field typography',
    () => {
      test.use({
        viewport: { width: touch ? 390 : 1440, height: 844 },
        isMobile: touch,
        hasTouch: touch,
      });

      test('keeps auth and profile fields readable without changing desktop type', async ({
        page,
      }) => {
        const fontSize = touch ? '16px' : '14px';
        await mockApi(page, { 'GET /api/auth/me': anonymous });
        await page.goto('/login');
        const email = page.getByRole('textbox', {
          name: 'Электронная почта',
          exact: true,
        });
        const password = page.getByLabel('Пароль', { exact: true });
        await expect(email).toHaveCSS('font-size', fontSize);
        await expect(password).toHaveCSS('font-size', fontSize);
        await email.fill('reader@bidplace.test');
        await password.fill('local-input-probe');
        await expect(email).not.toBeFocused();
        await expect(password).toBeFocused();
        await expect(email).toHaveValue('reader@bidplace.test');
        await expect(password).toHaveValue('local-input-probe');
        const submit = page.getByRole('button', { name: 'Войти', exact: true });
        await submit.scrollIntoViewIfNeeded();
        await expect(submit).toBeInViewport();
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        const viewport = await page
          .locator('meta[name="viewport"]')
          .getAttribute('content');
        expect(viewport).not.toMatch(/maximum-scale|user-scalable/);

        await mockApi(page, {
          'GET /api/auth/me': { status: 200, body: { user: profileUser } },
          'GET /api/seller/profile': { status: 200, body: profile('DRAFT') },
        });
        await page.goto('/profile?step=1');
        const nickname = page
          .getByRole('textbox', { name: 'Никнейм', exact: true })
          .filter({ visible: true });
        await expect(nickname).toHaveCSS('font-size', fontSize);
        await expect(nickname).toHaveValue(profileSlug);
        await expect
          .poll(async () => nickname.evaluate(lockedField))
          .toBe(true);
        await page.goto('/profile?step=3');
        const about = page
          .getByRole('textbox', { name: 'Коротко о себе *', exact: true })
          .filter({ visible: true });
        await expect(about).toBeEditable();
        await about.scrollIntoViewIfNeeded();
        await about.fill('Описание после прокрутки');
        await expect(about).toHaveValue('Описание после прокрутки');
        await expect(about).toHaveCSS('font-size', fontSize);
        await expect(about).toBeInViewport();
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
      });

      test('covers browser editor controls and preserves larger OTP text', async ({
        page,
      }) => {
        await mockApi(page, { 'GET /api/auth/me': anonymous });
        await page.goto('/login');
        await expect(
          page.getByRole('textbox', { name: 'Электронная почта', exact: true }),
        ).toBeVisible();
        await page.evaluate((touch) => {
          const probes = document.createElement('section');
          for (const kind of [
            'text',
            'email',
            'password',
            'search',
            'textarea',
            'select',
            'contenteditable',
            'otp',
          ]) {
            const node = document.createElement(
              ['textarea', 'select'].includes(kind)
                ? kind
                : kind === 'contenteditable'
                  ? 'div'
                  : 'input',
            );
            node.dataset.fontProbe = kind;
            node.style.fontSize = kind === 'otp' ? '24px' : '14px';
            if (!touch) node.style.appearance = 'none';
            if (node instanceof HTMLInputElement) {
              node.type = kind === 'otp' ? 'text' : kind;
              if (kind === 'otp') node.autocomplete = 'one-time-code';
            }
            if (kind === 'contenteditable') node.contentEditable = 'true';
            probes.append(node);
          }
          document.body.append(probes);
        }, touch);
        for (const kind of [
          'text',
          'email',
          'password',
          'search',
          'textarea',
          'select',
          'contenteditable',
        ]) {
          await expect(page.locator(`[data-font-probe="${kind}"]`)).toHaveCSS(
            'font-size',
            touch ? '16px' : '14px',
          );
        }
        await expect(page.locator('[data-font-probe="otp"]')).toHaveCSS(
          'font-size',
          '24px',
        );
        await mockApi(page, {
          'GET /api/auth/me': { status: 200, body: { user: user(null) } },
          'GET /api/auth/email/state': {
            status: 200,
            body: {
              serverNow: now,
              email: 'field-focus@bidplace.test',
              verified: false,
              sendStatus: 'accepted',
              codeExpiresAt: null,
              resendAvailableAt: null,
              pausedUntil: null,
              quotaResetsAt: null,
            },
          },
        });
        await page.goto('/verify-email');
        await expect(
          page.getByRole('textbox', { name: 'Код из письма' }),
        ).toHaveCSS('font-size', '18px');
      });
    },
  );
}
