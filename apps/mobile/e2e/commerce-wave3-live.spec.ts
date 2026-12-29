import { readFile } from 'node:fs/promises';
import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import { installShareCapture, readSharedFile } from './support/share-capture';
import { assignAuthClientIp } from './support/auth-client-ip';
import { installTurnstileFixture } from './support/turnstile-fixture';
import { e2eApiBaseURL, e2eWebBaseURL } from './support/e2e-env';
import { expireCommerceAuction } from './support/wave3-commerce-clock';
type Credential = { email: string; password: string; slug: string };
type Work = { id: string; publicId: string; title: string };
type Fixture = {
  seller: Credential;
  buyer: Credential;
  other: Credential;
  fixed: Work;
  auction: Work & { listingId: string };
  spare: Work;
};
const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
test.use({
  trace: 'off',
  screenshot: 'off',
  video: 'off',
  actionTimeout: 14_000,
  navigationTimeout: 20_000,
});
test('seller lists a work, participants settle a purchase and an auction without exposing private data', async ({
  browser,
  browserName,
}, info) => {
  test.setTimeout(180_000);
  const file = process.env.E2E_COMMERCE_FIXTURE_FILE;
  if (!file) throw Error('Use the disposable commerce browser harness');
  const fixture = (
    JSON.parse(await readFile(file, 'utf8')) as Record<string, Fixture>
  )[browserName]!;
  const contexts: BrowserContext[] = [];
  async function login(creds: Credential) {
    const context = await browser.newContext({ baseURL: e2eWebBaseURL });
    contexts.push(context);
    await assignAuthClientIp(context);
    const page = await context.newPage();
    await installTurnstileFixture(page);
    await page.goto('/login?redirectTo=%2Faccount%2Fsettings');
    await page
      .getByRole('textbox', { name: 'Электронная почта', exact: true })
      .fill(creds.email);
    await page.getByLabel('Пароль', { exact: true }).fill(creds.password);
    const response = page.waitForResponse(
      (r) =>
        r.url().endsWith('/api/auth/login') && r.request().method() === 'POST',
    );
    await button(page, 'Войти').click();
    expect((await response).ok()).toBe(true);
    await expect(page).not.toHaveURL(/\/login/);
    const me = await page.request.get(e2eApiBaseURL + '/api/auth/me');
    expect(me.ok()).toBe(true);
    const binding = me.headers()['x-bidplace-session'];
    expect(binding).toBeTruthy();
    return { page, context, headers: { 'x-bidplace-session': binding! } };
  }
  try {
    const seller = await login(fixture.seller),
      buyer = await login(fixture.buyer),
      other = await login(fixture.other);
    await seller.page.setViewportSize({ width: 1024, height: 768 });
    await buyer.page.setViewportSize(
      browserName === 'webkit'
        ? { width: 390, height: 844 }
        : { width: 1440, height: 900 },
    );
    let orderId = '';
    await test.step('Owner can review the current legal terms on an existing auction', async () => {
      await seller.page.goto('/product/' + fixture.auction.publicId);
      await button(seller.page, 'Правила сделок').click();
      const rules = seller.page.getByRole('dialog', { name: 'Правила сделок' });
      await expect(rules.getByText(/Вы приняли эти правила/)).toBeVisible();
      await rules.getByRole('button', { name: 'Понятно' }).click();
      await expect(rules).toBeHidden();
    });
    await test.step('Owner lists at a fixed price; buyer explicitly confirms the displayed amount', async () => {
      await seller.page.goto('/product/' + fixture.fixed.publicId + '?sell=1');
      const dialog = seller.page.getByRole('dialog', {
        name: 'Выставить на продажу',
      });
      await dialog
        .getByRole('textbox', { name: 'Цена', exact: true })
        .fill('15');
      const created = seller.page.waitForResponse(
        (r) => r.url().endsWith('/listings') && r.request().method() === 'POST',
      );
      await dialog
        .getByRole('button', { name: 'Выставить', exact: true })
        .click();
      const response = await created;
      expect(response.ok()).toBe(true);
      expect(response.request().headers()['x-bidplace-session']).toBe(
        seller.headers['x-bidplace-session'],
      );
      await other.page.goto('/product/' + fixture.fixed.publicId);
      await button(other.page, 'Купить').click();
      const rules = other.page.getByRole('dialog', { name: 'Правила сделок' });
      await expect(rules).toBeVisible();
      const accepted = other.page.waitForResponse(
        (r) =>
          r.url().endsWith('/api/auth/rules/accept') &&
          r.request().method() === 'POST',
      );
      await rules
        .getByRole('button', { name: 'Принять правила сделок', exact: true })
        .click();
      const decision = await accepted;
      expect(decision.ok()).toBe(true);
      expect(decision.request().headers()['x-bidplace-session']).toBe(
        other.headers['x-bidplace-session'],
      );
      await expect(rules).toBeHidden();
      await expect(button(other.page, 'Купить')).toBeVisible();
      await expect(
        other.page.getByRole('dialog', { name: 'Купить работу' }),
      ).toHaveCount(0);
      await buyer.page.goto('/product/' + fixture.fixed.publicId);
      await button(buyer.page, 'Купить').click();
      const purchase = buyer.page.getByRole('dialog', {
        name: 'Купить работу',
      });
      await expect(purchase.getByText('15 BYN', { exact: true })).toBeVisible();
      expect(
        await buyer.page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth + 1,
        ),
      ).toBe(true);
      await buyer.page.screenshot({
        path: info.outputPath('confirmed-price.png'),
      });
      // Commit the first request on the real server, then lose only the response.
      let firstBody: unknown;
      let firstOrderId: string | undefined;
      await buyer.page.route(
        '**/purchase',
        async (route) => {
          firstBody = route.request().postDataJSON();
          const committed = await route.fetch();
          expect(committed.ok()).toBe(true);
          firstOrderId = (await committed.json()).order.publicId;
          await route.abort('failed');
        },
        { times: 1 },
      );
      await purchase.getByRole('button', { name: /Купить/ }).click();
      await expect(purchase.getByText(/Ответ не получен/)).toBeVisible();
      // The next real poll closes admission. The original receipt must remain
      // reachable even though the work can no longer be bought a second time.
      await expect(buyer.page.getByTestId('lot-panel')).toContainText(
        'Забронировано',
        { timeout: 20_000 },
      );
      await expect(
        purchase.getByRole('button', { name: 'Вернуться к оформлению' }),
      ).toHaveCount(0);
      const purchased = buyer.page.waitForResponse(
        (r) => r.url().endsWith('/purchase') && r.request().method() === 'POST',
      );
      await purchase
        .getByRole('button', { name: 'Повторить за 15 BYN' })
        .click();
      const sale = await purchased;
      expect(sale.request().postDataJSON()).toEqual(firstBody);
      expect((await sale.json()).order.publicId).toBe(firstOrderId);
      expect(sale.ok()).toBe(true);
      expect(sale.request().postDataJSON()).toMatchObject({
        amountMinor: 1500,
        confirmed: true,
        idempotencyKey: expect.any(String),
      });
      expect(sale.request().headers()['x-bidplace-session']).toBe(
        buyer.headers['x-bidplace-session'],
      );
      await expect(buyer.page).toHaveURL(/\/account\/orders\/[A-Za-z0-9_-]+$/);
      orderId = buyer.page.url().split('/').pop()!;
      await expect(
        buyer.page.getByText('Ждёт связи', { exact: true }),
      ).toBeVisible();
    });
    await test.step('Private snapshot, participant settlement and retained receipt', async () => {
      const path = '/api/orders/' + orderId;
      const order = await buyer.page.request.get(e2eApiBaseURL + path, {
        headers: buyer.headers,
      });
      expect(order.ok()).toBe(true);
      const detail = await order.json();
      expect(detail.coverImageUrl).toMatch(/^\/api\/images\//);
      expect(JSON.stringify(detail)).not.toContain(fixture.seller.email);
      for (const url of [path, detail.coverImageUrl, path + '/receipt-data']) {
        const denied = await other.page.request.get(e2eApiBaseURL + url, {
          headers: other.headers,
        });
        expect([403, 404]).toContain(denied.status());
      }
      await seller.page.goto('/account/orders/' + orderId);
      await button(seller.page, 'Сделка состоялась').click();
      await seller.page
        .getByRole('dialog')
        .getByRole('button', { name: 'Подтвердить', exact: true })
        .click();
      await expect(
        seller.page.getByText('Состоялась', { exact: true }),
      ).toBeVisible();
      await buyer.page.reload();
      await installShareCapture(buyer.page);
      const receipt = buyer.page.waitForResponse(
        (r) =>
          r.url().endsWith('/receipt-data') && r.request().method() === 'GET',
      );
      const cover = buyer.page.waitForResponse(
        (r) =>
          r.url().endsWith(detail.coverImageUrl) &&
          r.request().headers()['x-bidplace-session'] ===
            buyer.headers['x-bidplace-session'],
      );
      await button(buyer.page, 'Подготовить подтверждение').click();
      const response = await receipt;
      expect(response.ok()).toBe(true);
      const snapshot = await response.json();
      expect((await cover).ok()).toBe(true);
      await button(buyer.page, 'Поделиться подтверждением').click();
      await expect
        .poll(() => readSharedFile(buyer.page))
        .toMatchObject({
          name: 'bidplace-order-' + orderId + '.png',
          type: 'image/png',
          signature: [137, 80, 78, 71, 13, 10, 26, 10],
          text: expect.stringContaining(snapshot.sellerNameSnapshot),
        });
      const { text } = (await readSharedFile(buyer.page))!;
      expect(text).toContain(snapshot.dealCode);
      expect(text).toContain('Не является кассовым чеком');
      expect(text).not.toContain(fixture.seller.email);
      expect(detail.sellerContacts.telegram).toBeTruthy();
      expect(text).not.toContain(detail.sellerContacts.telegram);
      await buyer.page.screenshot({
        path: info.outputPath('completed-receipt.png'),
      });
    });
    await test.step('Confirmed bid, real deadline close, manual refusal and new listing only after explicit relist', async () => {
      await buyer.page.goto('/product/' + fixture.auction.publicId);
      await button(buyer.page, 'Сделать ставку').click();
      const sheet = buyer.page.getByRole('dialog', {
        name: 'Участие в торгах',
      });
      await buyer.page.setViewportSize({ width: 390, height: 844 });
      const field = sheet.getByRole('textbox', { name: 'Сумма ставки' });
      const displayed = await field.inputValue();
      const firstMinor = Math.round(Number(displayed.replace(',', '.')) * 100);
      for (const draft of ['', '12,', 'текст']) {
        await field.fill(draft);
        await expect(field).toHaveValue(draft);
        await expect(field).toHaveAccessibleDescription(/Введите сумму/);
        await expect(
          sheet.getByRole('button', { name: 'Сделать ставку', exact: true }),
        ).toBeDisabled();
      }
      await field.fill('1000001');
      await expect(field).toHaveAccessibleDescription(/Максимальная ставка:/);
      await field.fill(displayed);
      const bidsUrl = `${e2eApiBaseURL}/api/listings/${fixture.auction.listingId}/bids`;
      await other.page.goto('/product/' + fixture.auction.publicId);
      await button(other.page, 'Сделать ставку').click();
      const rivalSheet = other.page.getByRole('dialog', {
        name: 'Участие в торгах',
      });
      // Hold the submitted quote until another signed-in buyer has placed a real bid.
      await buyer.page.route(bidsUrl, async (route) => {
        if (route.request().method() === 'POST') {
          const competingBid = other.page.waitForResponse(
            (r) => r.url() === bidsUrl && r.request().method() === 'POST',
          );
          await rivalSheet
            .getByRole('button', { name: /^Сделать ставку / })
            .click();
          expect((await competingBid).status()).toBe(200);
        }
        await route.continue();
      });
      const quoteUrl = `${e2eApiBaseURL}/api/works/${fixture.auction.publicId}/lot`;
      let releaseQuote!: () => void;
      const heldQuote = new Promise<void>((resolve) => {
        releaseQuote = resolve;
      });
      await buyer.page.route(quoteUrl, async (route) => {
        await heldQuote;
        await route.continue();
      });
      const refused = buyer.page.waitForResponse(
        (r) => r.url() === bidsUrl && r.request().method() === 'POST',
      );
      await sheet.getByRole('button', { name: /^Сделать ставку / }).click();
      expect(await (await refused).json()).toMatchObject({
        code: 'BID_TOO_LOW',
      });
      await buyer.page.unroute(bidsUrl);
      try {
        await expect(sheet.getByRole('alert')).toHaveText(
          'Ставка ниже минимальной.',
        );
        const submit = sheet.getByRole('button', { name: /^Сделать ставку/ });
        await expect(submit).toBeDisabled();
        await sheet.getByRole('button', { name: 'Закрыть окно' }).click();
        await expect(sheet).not.toBeVisible();
        await button(buyer.page, 'Сделать ставку').click();
        await expect(submit).toBeDisabled();
      } finally {
        releaseQuote();
      }
      await expect(field).toHaveValue(displayed);
      await expect(field).toHaveAccessibleDescription('Минимум: 10,50 BYN.');
      await expect(sheet.getByRole('alert')).toHaveCount(0);
      await buyer.page.screenshot({
        path: info.outputPath('bid-quote-error.png'),
      });
      await expect(
        sheet.getByRole('button', { name: 'Сделать ставку', exact: true }),
      ).toBeDisabled();
      const amount = firstMinor * 3;
      await field.fill(String(amount / 100));
      await expect(field).not.toHaveAttribute('aria-invalid', 'true');
      await expect(sheet.getByRole('alert')).toHaveCount(0);
      await sheet.getByRole('button', { name: /^Сделать ставку / }).click();
      const placed = buyer.page.waitForResponse(
        (r) => r.url().endsWith('/bids') && r.request().method() === 'POST',
      );
      await sheet.getByRole('button', { name: /Подтвердите ставку/ }).click();
      const bid = await placed;
      if (!bid.ok()) {
        const refusal = await bid.json();
        throw new Error(
          `Bid returned HTTP ${bid.status()}: ${refusal.code ?? 'unknown'}`,
        );
      }
      expect(bid.request().postDataJSON()).toMatchObject({
        amountMinor: amount,
        confirmed: true,
      });
      await expect(
        buyer.page.getByText('Ваша ставка лидирует', { exact: true }),
      ).toBeVisible();
      expect((await bid.json()).lot.bidCount).toBe(2);
      await buyer.page.screenshot({
        path: info.outputPath('auction-leading.png'),
      });
      await expireCommerceAuction(fixture.auction.listingId);
      const tick = await buyer.page.request.post(
        e2eApiBaseURL + '/api/internal/tick',
        {
          headers: { 'X-Internal-Tick': 'synthetic-internal-tick-test-key-32' },
        },
      );
      expect(tick.ok()).toBe(true);
      const closedOrders = (url: URL) =>
        url.pathname === '/api/me/orders' &&
        url.searchParams.get('state') === 'closed';
      let deny = false;
      await buyer.page.route(closedOrders, async (route) => {
        if (route.request().method() !== 'GET') return route.continue();
        const response = await route.fetch();
        await route.fulfill({
          response,
          status: deny ? 403 : 503,
          json: { message: deny ? 'Access denied' : 'History unavailable' },
        });
      });
      await buyer.page.goto('/account/deals');
      await expect(
        buyer.page.getByText('Не удалось загрузить сделки.', { exact: true }),
      ).toBeVisible();
      await expect(
        buyer.page.getByRole('button', {
          name: new RegExp(fixture.auction.title),
        }),
      ).toBeVisible();
      deny = true;
      await button(buyer.page, 'Повторить загрузку').click();
      await expect(button(buyer.page, 'Проверить доступ')).toBeVisible();
      await expect(
        buyer.page.getByRole('button', {
          name: new RegExp(fixture.auction.title),
        }),
      ).toHaveCount(0);
      await buyer.page.unroute(closedOrders);
      const verified = buyer.page.waitForResponse(
        (r) => r.url().endsWith('/api/auth/me') && r.ok(),
      );
      await button(buyer.page, 'Проверить доступ').click();
      await verified;
      await expect(
        buyer.page.getByRole('button', {
          name: new RegExp(fixture.auction.title),
        }),
      ).toBeVisible();
      await expect(
        buyer.page.getByText('Не удалось загрузить сделки.', { exact: true }),
      ).toHaveCount(0);
      await buyer.page
        .getByRole('button', { name: new RegExp(fixture.auction.title) })
        .click();
      await expect(buyer.page).toHaveURL(/\/account\/orders\//);
      await expect(button(buyer.page, 'Отказаться от покупки')).toBeVisible();
      const orderPanel = buyer.page.getByTestId('form-page').filter({
        has: buyer.page.getByText('Назовите друг другу при связи', {
          exact: true,
        }),
      });
      await expect(
        orderPanel.getByText('Ждёт связи', { exact: true }),
      ).toBeVisible();
      const orderUrl = buyer.page.url();
      await button(buyer.page, 'Отказаться от покупки').click();
      await buyer.page
        .getByRole('dialog')
        .getByRole('button', { name: 'Подтвердить', exact: true })
        .click();
      await expect(
        orderPanel.getByText(/Не состоялась: покупатель отказался/i),
      ).toBeVisible();
      await seller.page.goto(orderUrl);
      await button(seller.page, 'Выставить снова').click();
      await expect(
        seller.page.getByRole('dialog', { name: 'Выставить на продажу' }),
      ).toBeVisible();
      const notRelisted = await other.page.request.get(
        e2eApiBaseURL + '/api/works/' + fixture.auction.publicId + '/lot',
        { headers: other.headers },
      );
      expect(notRelisted.ok()).toBe(true);
      const current = await notRelisted.json();
      expect(
        current === null ||
          current.effectiveStatus === 'ENDED' ||
          current.effectiveStatus === 'CANCELLED',
      ).toBe(true);
    });
  } finally {
    await Promise.all(contexts.map((ctx) => ctx.close()));
  }
});
