import { readFile } from 'node:fs/promises';
import { test, expect, type APIRequestContext } from '@playwright/test';
import { assignAuthClientIp } from './support/auth-client-ip';
import { installTurnstileFixture } from './support/turnstile-fixture';
import {
  assertFixtureDatabaseIsolation,
  e2eApiBaseURL,
  e2eDatabaseURL,
  e2eWebBaseURL,
} from './support/e2e-env';
import { PrismaClient } from '../../../packages/database/dist/index.js';

test.use({
  actionTimeout: 12_000,
  navigationTimeout: 15_000,
  trace: 'off',
  screenshot: 'off',
  video: 'off',
});

type Credential = { email: string; password: string };
type Fixture = {
  buyer: Credential;
  seller: Credential;
  spare: { id: string; publicId: string; title: string };
};
test('moderator resolves a private complaint without changing the order, then explicitly corrects the observed outcome', async ({
  browser,
  browserName,
  playwright,
}) => {
  test.setTimeout(120_000);
  const fixturePath = process.env.E2E_COMMERCE_FIXTURE_FILE;
  if (!fixturePath) throw Error('Use the disposable commerce browser harness');
  const fixture = (
    JSON.parse(await readFile(fixturePath, 'utf8')) as Record<string, Fixture>
  )[browserName]!;
  const api = e2eApiBaseURL + '/api',
    sessions: APIRequestContext[] = [];
  async function postAs(credentials: Credential) {
    const session = await playwright.request.newContext({
      extraHTTPHeaders: { origin: e2eWebBaseURL, 'x-bidplace-request': '1' },
    });
    sessions.push(session);
    const login = await session.post(api + '/auth/login', {
      data: { email: credentials.email, password: credentials.password },
    });
    expect(login.ok(), 'Synthetic prerequisite login').toBe(true);
    const headers = {
      'x-bidplace-session': login.headers()['x-bidplace-session']!,
    };
    expect(headers['x-bidplace-session']).toBeTruthy();
    return {
      post: async (path: string, data: unknown) => {
        const response = await session.post(api + path, { data, headers });
        expect(response.ok(), path + ' => ' + response.status()).toBe(true);
        return response.json();
      },
      get: async (path: string) => {
        const res = await session.get(api + path, { headers });
        expect(res.ok()).toBe(true);
        return res.json();
      },
    };
  }
  const ctx = await browser.newContext({ baseURL: e2eWebBaseURL });
  await assignAuthClientIp(ctx);
  const page = await ctx.newPage();
  await installTurnstileFixture(page);
  try {
    const seller = await postAs(fixture.seller),
      buyer = await postAs(fixture.buyer);
    const { id: listingId } = await seller.post(
      '/works/' + fixture.spare.id + '/listings',
      { type: 'FIXED', startMode: 'now', priceMinor: 1500, currency: 'BYN' },
    );
    const { order } = await buyer.post('/listings/' + listingId + '/purchase', {
      amountMinor: 1500,
      confirmed: true,
      idempotencyKey: 'admin-smoke-' + browserName,
    });
    const report = await buyer.post('/orders/' + order.publicId + '/reports', {
      reason: 'OTHER',
      text: 'Требуется проверка ' + order.publicId,
    });
    await page.goto('/login?redirectTo=%2Fadmin');
    await page
      .getByRole('textbox', { name: 'Электронная почта', exact: true })
      .fill('moderator@bidplace.test');
    await page
      .getByLabel('Пароль', { exact: true })
      .fill('synthetic-portfolio-moderator-2030');
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    // Keep the real first page; fail the next page once before letting the same cursor reach the API.
    const reportsPath = '**/api/admin/reports?*';
    let pageRequests = 0;
    await page.route(reportsPath, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const cursor = new URL(route.request().url()).searchParams.get('cursor');
      if (cursor && ++pageRequests === 1) {
        const response = await route.fetch();
        return route.fulfill({
          response,
          status: 503,
          json: { message: 'Temporary outage' },
        });
      }
      if (cursor && pageRequests === 2) {
        const response = await route.fetch();
        const body = await response.json();
        return route.fulfill({
          response,
          json: { ...body, nextCursor: report.id },
        });
      }
      if (!cursor && pageRequests === 0) {
        const response = await route.fetch();
        const body = await response.json();
        return route.fulfill({
          response,
          json: { ...body, nextCursor: report.id },
        });
      }
      await route.continue();
    });
    await page
      .getByRole('button', { name: 'Сделки и жалобы', exact: true })
      .click();
    await expect(
      page.getByText('Требуется проверка ' + order.publicId, { exact: true }),
    ).toBeVisible();
    const reportRows = page.getByTestId('report-' + report.id);
    // Expo retains previous Stack screens in the DOM. Work on the active
    // accessible row while requiring all stale rows to disappear on denial.
    const reportRow = reportRows.filter({
      has: page.getByRole('button', { name: 'Открыть сделку', exact: true }),
    });
    await page.getByRole('button', { name: 'Ещё жалобы', exact: true }).click();
    await expect(
      page.getByText('Не удалось обновить жалобы.', { exact: true }),
    ).toBeVisible();
    await expect(reportRow).toContainText(
      'Требуется проверка ' + order.publicId,
    );
    await expect(
      reportRow.getByRole('button', { name: 'Подтвердить жалобу' }),
    ).toHaveCount(0);
    await page
      .getByRole('button', { name: 'Повторить загрузку', exact: true })
      .click();
    await expect(
      reportRow.getByRole('button', { name: 'Подтвердить жалобу' }),
    ).toBeVisible();
    expect(pageRequests).toBe(2);
    await reportRow.getByRole('button', { name: 'Открыть сделку' }).click();
    await expect(
      page.getByRole('button', { name: 'Отметить состоявшейся' }),
    ).toBeVisible();
    // Real shared guard denial: only the disposable moderator loses email
    // verification. Role-only moderation must stay available after /me.
    assertFixtureDatabaseIsolation(e2eDatabaseURL);
    expect(new URL(e2eDatabaseURL).searchParams.get('schema')).toMatch(
      /^auth_browser_[a-f0-9]{32}$/,
    );
    const db = new PrismaClient({
      datasources: { db: { url: e2eDatabaseURL } },
    });
    try {
      const moderator = await db.user.findUniqueOrThrow({
        where: { email: 'moderator@bidplace.test' },
        select: { id: true, role: true, emailVerifiedAt: true },
      });
      expect(moderator.role).toBe('ADMIN');
      expect(moderator.emailVerifiedAt).not.toBeNull();
      await db.user.update({
        where: { id: moderator.id },
        data: { emailVerifiedAt: null },
      });
      try {
        const denied = page.waitForResponse(
          (r) => r.url().includes('/api/admin/reports?') && r.status() === 403,
        );
        await page
          .getByRole('button', { name: 'Ещё жалобы', exact: true })
          .click();
        await denied;
        await expect(
          page.getByRole('button', { name: 'Проверить доступ' }),
        ).toBeVisible();
        await expect(reportRows).toHaveCount(0);
        await expect(
          page.getByRole('button', { name: 'Отметить состоявшейся' }),
        ).toHaveCount(0);
        expect(pageRequests).toBe(3);
        await page.unroute(reportsPath);
        const rechecked = page.waitForResponse(
          (r) => r.url().endsWith('/api/auth/me') && r.ok(),
        );
        await page.getByRole('button', { name: 'Проверить доступ' }).click();
        await rechecked;
        await expect(
          page.getByText(/Не удалось подтвердить доступ/),
        ).toBeVisible();
        await expect(reportRows).toHaveCount(0);

        const moderation = page.waitForResponse(
          (r) => r.url().includes('/api/admin/products/summary') && r.ok(),
        );
        await page
          .getByRole('link', { name: 'Модерация', exact: true })
          .click();
        await moderation;
        await expect(
          page.getByRole('button', { name: 'Сделки и жалобы', exact: true }),
        ).toBeVisible();
        await page
          .getByRole('button', { name: 'Сделки и жалобы', exact: true })
          .click();
        await expect(
          page.getByRole('button', { name: 'Проверить доступ' }),
        ).toBeVisible();
        await expect(reportRows).toHaveCount(0);
      } finally {
        await db.user.update({
          where: { id: moderator.id },
          data: { emailVerifiedAt: moderator.emailVerifiedAt },
        });
      }
    } finally {
      await db.$disconnect();
    }
    const verified = page.waitForResponse(
      (r) => r.url().endsWith('/api/auth/me') && r.ok(),
    );
    await page.getByRole('button', { name: 'Проверить доступ' }).click();
    await verified;
    await expect(reportRow).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Отметить состоявшейся' }),
    ).toHaveCount(0);
    await reportRow
      .getByRole('button', { name: 'Подтвердить жалобу', exact: true })
      .click();
    const dialog = page.getByRole('dialog', {
      name: 'Подтвердить жалобу',
      exact: true,
    });
    await expect(
      dialog.getByRole('button', { name: 'Подтвердить', exact: true }),
    ).toBeDisabled();
    await dialog
      .getByRole('textbox', { name: 'Основание решения' })
      .fill('Проверено модератором');
    const resolved = page.waitForResponse(
      (r) =>
        r.request().method() === 'POST' &&
        r.url().endsWith('/reports/' + report.id + '/resolve'),
    );
    await dialog
      .getByRole('button', { name: 'Подтвердить', exact: true })
      .click();
    expect((await resolved).ok()).toBe(true);
    await expect(
      page.getByText('Требуется проверка ' + order.publicId, { exact: true }),
    ).toHaveCount(0);
    expect((await buyer.get('/orders/' + order.publicId)).status).toBe(
      'ACTIVE',
    );
    await page
      .getByRole('textbox', { name: 'Публичный ID сделки' })
      .fill(order.publicId);
    await page
      .getByRole('button', { name: 'Найти сделку', exact: true })
      .click();
    await page
      .getByRole('button', { name: 'Отметить состоявшейся', exact: true })
      .click();
    const outcome = page.getByRole('dialog', { name: 'Отметить состоявшейся' });
    await outcome
      .getByRole('textbox', { name: 'Основание решения' })
      .fill('Подтверждена передача');
    const corrected = page.waitForResponse(
      (r) =>
        r.request().method() === 'POST' &&
        r.url().endsWith('/orders/' + order.publicId + '/outcome'),
    );
    await outcome
      .getByRole('button', { name: 'Подтвердить', exact: true })
      .click();
    const response = await corrected;
    expect(response.ok()).toBe(true);
    expect(response.request().postDataJSON()).toEqual({
      to: 'COMPLETED',
      expectedStatus: 'ACTIVE',
      reason: 'Подтверждена передача',
    });
    expect((await buyer.get('/orders/' + order.publicId)).status).toBe(
      'COMPLETED',
    );
  } finally {
    await ctx.close();
    await Promise.all(sessions.map((s) => s.dispose()));
  }
});
