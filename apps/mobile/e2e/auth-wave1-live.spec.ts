import { randomUUID } from 'node:crypto';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import { AUTH_RECOVERY_ACCEPTED_COPY } from '../src/errors/copy';
import { assignAuthClientIp } from './support/auth-client-ip';
import { e2eApiBaseURL, e2eWebBaseURL } from './support/e2e-env';
import { e2eRequestHeaders } from './support/auth-session';
import { expectInvisibleTurnstile, installTurnstileFixture } from './support/turnstile-fixture';
import { localTestMailHas, localTestMailValue } from './support/task-mail';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

// This auth-only scenario creates its account through the real HTTP flow. It
// does not depend on portfolio/commerce seed data or intercept business APIs.
test('verified registration, session, password recovery and email-code login', async ({ browser, page, context }) => {
  await assignAuthClientIp(context);
  await installTurnstileFixture(page);
  const nonce = randomUUID().slice(0, 8);
  const email = `w1-${nonce}@bidplace.test`;
  const password = 'Synthetic-W1-password-123!';
  const recoveredPassword = 'Synthetic-W1-new-password-456!';

  async function expectSession(browser: BrowserContext, expectedId?: string) {
    const response = await browser.request.get(`${e2eApiBaseURL}/api/auth/me`);
    expect(response.status()).toBe(200);
    const { user } = await response.json();
    expect(user.email).toBe(email);
    expect(user.emailVerifiedAt).not.toBeNull();
    if (expectedId) expect(user.id).toBe(expectedId);
    return user.id as string;
  }

  async function expectSettings() {
    await expect(page).toHaveURL('/account/settings');
    await expect(page.getByText('Настройки', { exact: true }).filter({ visible: true })).toBeVisible();
  }

  async function logout() {
    // Do not hard-reload a settings view that the login flow has just mounted.
    if (new URL(page.url()).pathname !== '/account/settings') await page.goto('/account/settings');
    await expectSettings();
    const button = page.getByRole('button', { name: 'Выйти', exact: true });
    const [response] = await Promise.all([postResponse(page, '/api/auth/logout'), button.click()]);
    expect(response.status()).toBe(201);
    await expect.poll(async () => (
      await context.request.get(`${e2eApiBaseURL}/api/auth/me`)
    ).status()).toBe(401);
  }

  async function passwordLogin(value: string, expectedStatus: number) {
    await page.goto('/login?redirectTo=%2Faccount%2Fsettings');
    await page.getByRole('textbox', { name: 'Электронная почта', exact: true }).fill(email);
    await page.getByLabel('Пароль', { exact: true }).fill(value);
    const response = postResponse(page, '/api/auth/login');
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    expect((await response).status()).toBe(expectedStatus);
    if (expectedStatus === 201) await expectSettings();
  }

  await test.step('Register with the current legal documents and a delivered email proof', async () => {
    await page.goto('/register');
    await page.getByRole('textbox', { name: 'Электронная почта', exact: true }).fill(email);
    const consent = page.getByRole('checkbox', { name: /принимаю/ });
    await expect(consent).toBeEnabled();
    await consent.check();
    await page.getByRole('button', { name: 'Дальше', exact: true }).click();
    await page.getByLabel('Никнейм', { exact: true }).fill(`w1-${nonce}`);
    await page.getByRole('button', { name: 'Дальше', exact: true }).click();
    await page.getByLabel('Введите пароль', { exact: true }).fill(password);
    await page.getByLabel('Подтвердите пароль', { exact: true }).fill(password);
    await expectInvisibleTurnstile(page);
    const send = postResponse(page, '/api/auth/register/email/request');
    await page.getByRole('button', { name: 'Дальше', exact: true }).click();
    expect((await send).status()).toBe(201);
    await expect(page.getByText('Подтвердите почту', { exact: true })).toBeVisible();
    await page.getByLabel('Код из письма').fill(await localTestMailValue(email, 'code'));
    const register = postResponse(page, '/api/auth/register');
    await page.getByRole('button', { name: 'Подтвердить и зарегистрироваться', exact: true }).click();
    expect((await register).status()).toBe(201);
    await expect(page).toHaveURL(/\/$/);
  });
  const userId = await expectSession(context);

  await test.step('An old tab cannot log out a different account in the shared browser cookie', async () => {
    const fixture = await browser.newContext({ extraHTTPHeaders: e2eRequestHeaders });
    const otherEmail = `w1-other-${nonce}@bidplace.test`;
    await assignAuthClientIp(fixture);
    try {
      const docs = await fixture.request.get(`${e2eApiBaseURL}/api/auth/legal`);
      expect(docs.ok()).toBeTruthy();
      const { version } = await docs.json();
      const send = await fixture.request.post(`${e2eApiBaseURL}/api/auth/register/email/request`, {
        headers: e2eRequestHeaders,
        data: { email: otherEmail, idempotencyKey: randomUUID(), turnstileToken: `pass:register:localhost:${randomUUID()}` },
      });
      expect(send.status()).toBe(201);
      const proof = await fixture.request.post(`${e2eApiBaseURL}/api/auth/register/email/verify`, {
        headers: e2eRequestHeaders,
        data: { code: await localTestMailValue(otherEmail, 'code'), idempotencyKey: randomUUID() },
      });
      expect(proof.status()).toBe(201);
      const register = await fixture.request.post(`${e2eApiBaseURL}/api/auth/register`, {
        headers: e2eRequestHeaders,
        data: { email: otherEmail, password, slug: `other-${nonce}`, legal: {
          agreement: { version, confirmed: true }, privacy: { version, confirmed: true },
          dataConsent: { version, confirmed: true }, age18Confirmed: true,
        } },
      });
      expect(register.status()).toBe(201);
    } finally { await fixture.close(); }
    await page.goto('/account/settings');
    const old = await context.request.get(`${e2eApiBaseURL}/api/auth/me`);
    const oldBinding = old.headers()['x-bidplace-session'];
    expect(oldBinding).toBeTruthy();
    const oldLogout = page.getByRole('button', { name: 'Выйти', exact: true });
    await expect(oldLogout).toBeVisible();

    // Delay only rediscovery in the old tab, so it still holds its own rendered client.
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/auth/me', async route => { await wait; await route.continue(); });
    const newTab = await context.newPage();
    try {
      const installed = await context.request.post(`${e2eApiBaseURL}/api/auth/login`, {
        headers: { ...e2eRequestHeaders, 'x-bidplace-session': oldBinding! },
        data: { email: otherEmail, password },
      });
      expect(installed.status()).toBe(201);
      const currentBinding = installed.headers()['x-bidplace-session'];
      expect(currentBinding).toBeTruthy();
      expect(currentBinding).not.toBe(oldBinding);
      await newTab.goto(`${e2eWebBaseURL}/account/settings`);
      await expect(newTab.getByRole('button', { name: 'Выйти', exact: true })).toBeVisible();
      const stale = postResponse(page, '/api/auth/logout');
      await oldLogout.click();
      const rejected = await stale;
      expect(rejected.status()).toBe(401);
      expect(await rejected.request().headerValue('x-bidplace-session')).toBe(oldBinding);
      expect(await rejected.json()).toMatchObject({ code: 'SESSION_CHANGED' });
      release();
      const actual = await context.request.get(`${e2eApiBaseURL}/api/auth/me`);
      expect(actual.status()).toBe(200);
      expect(actual.headers()['x-bidplace-session']).toBe(currentBinding);
      expect((await actual.json()).user.email).toBe(otherEmail);
      // Restore A through a deliberate, bound login for the rest of the original flow.
      const restored = await context.request.post(`${e2eApiBaseURL}/api/auth/login`, {
        headers: { ...e2eRequestHeaders, 'x-bidplace-session': currentBinding! },
        data: { email, password },
      });
      expect(restored.status()).toBe(201);
      await expectSession(context, userId);
    } finally { release(); await newTab.close(); await page.unroute('**/api/auth/me'); }
  });

  await test.step('Log out, log in with the password, reload and confirm the same verified session', async () => {
    await logout();
    await passwordLogin(password, 201);
    await expect(page).toHaveURL(/\/account\/settings$/);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Выйти', exact: true })).toBeVisible();
    await expectSession(context, userId);
    await logout();
  });

  await test.step('Recover the password using the real email transport and reject reuse', async () => {
    await page.goto('/forgot-password');
    const unknownEmail = `missing-${nonce}@bidplace.test`;
    const field = page.getByRole('textbox', { name: 'Электронная почта', exact: true });
    await field.fill(unknownEmail);
    await page.getByRole('button', { name: 'Отправить ссылку' }).click();
    await expect(page.getByText(AUTH_RECOVERY_ACCEPTED_COPY, { exact: true })).toBeVisible();
    expect(await localTestMailHas(unknownEmail, 'token')).toBe(false);
    await page.getByRole('button', { name: 'Отправить ещё раз' }).click();
    await field.fill(email);
    await page.getByRole('button', { name: 'Отправить ссылку' }).click();
    await expect(page.getByText(AUTH_RECOVERY_ACCEPTED_COPY, { exact: true })).toBeVisible();
    const token = await localTestMailValue(email, 'token');
    const resetPath = `/reset-password?token=${encodeURIComponent(token)}`;
    for (const reused of [false, true]) {
      await page.goto(resetPath);
      await page.getByRole('textbox', { name: 'Новый пароль', exact: true }).fill(recoveredPassword);
      await page.getByRole('textbox', { name: 'Подтверждение пароля', exact: true }).fill(recoveredPassword);
      await page.getByRole('button', { name: 'Сохранить пароль', exact: true }).click();
      await expect(page.getByText(reused
        ? 'Ссылка недействительна или устарела. Запросите новую.'
        : 'Пароль обновлён', { exact: true })).toBeVisible();
    }
    await passwordLogin(password, 401);
    await passwordLogin(recoveredPassword, 201);
    await expectSession(context, userId);
    await logout();
  });

  await test.step('Log in with a freshly delivered email code and close the session', async () => {
    await page.goto('/email-login?redirectTo=%2Faccount%2Fsettings');
    await page.getByRole('textbox', { name: 'Электронная почта', exact: true }).fill(email);
    const send = postResponse(page, '/api/auth/email-login/request');
    await page.getByRole('button', { name: 'Получить код', exact: true }).click();
    expect((await send).status()).toBe(201);
    await page.getByLabel('Код из письма').fill(await localTestMailValue(email, 'code'));
    const verify = postResponse(page, '/api/auth/email-login/verify');
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    expect((await verify).status()).toBe(201);
    await expect(page).toHaveURL(/\/account\/settings$/);
    await expectSession(context, userId);
    await logout();
  });
});

function postResponse(page: Page, path: string) {
  return page.waitForResponse((response) =>
    response.url() === `${e2eApiBaseURL}${path}` && response.request().method() === 'POST',
  );
}
