import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { e2eEvidenceDir } from './support/evidence-dir';
import {
  expect,
  test,
  type Locator,
  type Page,
  type Request,
} from '@playwright/test';
import { authenticatedPage } from './support/auth-session';
import { createBuyerFixture } from './support/e2e-fixtures';
import { e2eApiBaseURL } from './support/e2e-env';
import { readFileSync } from 'node:fs';
import {
  selectDraftPhoto,
  uploadDraftPhoto,
  withCurrentWorkDraft,
} from './support/current-work-draft';

async function captureWorkStep(page: Page, name: string) {
  const directory = resolve(e2eEvidenceDir, '2026-10-21-work-editor');
  await mkdir(directory, { recursive: true });
  for (const width of [390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 874 });
    await page.evaluate(() => document.fonts.ready);
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      )
      .toBe(true);
    await page.screenshot({
      path: resolve(
        directory,
        `${test.info().project.name}-${name}-${width}.png`,
      ),
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 390, height: 874 });
}

// The retired two-revision publication flow is covered on the current schema by
// portfolio-wave2-live (real UI) and mvp-media.integration (R2/purge faults).
// Keep editor/gesture scenarios below: server-level tests cannot prove these.
function workUpload(request: Request, id: string) {
  return (
    request.method() === 'POST' &&
    new URL(request.url()).pathname === `/api/author/works/${id}/images`
  );
}

function uploadIdentity(request: Request) {
  const body = request.postDataBuffer()?.toString('latin1') ?? '';
  const field = (name: string) =>
    new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r\\n]+)`).exec(body)?.[1];
  return {
    key: request.headers()['idempotency-key'],
    expectedVersion: Number(field('expectedVersion')),
    kind: field('kind'),
    replaceAssetId: field('replaceAssetId'),
  };
}

async function expectDecodedPhoto(page: Page, index: number) {
  const photo = page.getByRole('img', { name: `Фото ${index}`, exact: true });
  await expect(photo).toBeVisible();
  await expect
    .poll(() =>
      photo.evaluate((node) => {
        const image =
          node instanceof HTMLImageElement ? node : node.querySelector('img');
        return (
          !!image &&
          image.complete &&
          image.naturalWidth > 0 &&
          image.naturalHeight > 0
        );
      }),
    )
    .toBe(true);
}

test('shows a partial gallery upload and retries only the unfinished photo', async ({
  browser,
}, testInfo) => {
  await withCurrentWorkDraft(browser, async ({ page, id, read }) => {
    const baseline = await read();
    const identities: ReturnType<typeof uploadIdentity>[] = [];
    let release!: () => void;
    let arrived!: () => void;
    const retryGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const retryArrived = new Promise<void>((resolve) => {
      arrived = resolve;
    });
    await page.route(`**/api/author/works/${id}/images`, async (route) => {
      if (!workUpload(route.request(), id)) return route.continue();
      identities.push(uploadIdentity(route.request()));
      if (identities.length === 2)
        return route.fulfill({
          status: 503,
          json: {
            statusCode: 503,
            message: 'Image processing is busy; retry later',
          },
        });
      if (identities.length === 3) {
        arrived();
        await retryGate;
      }
      return route.continue();
    });
    try {
      await page.goto(`/products/${id}?flow=creation&step=2`);
      const png = readFileSync('e2e/fixtures/profile-photo.png');
      await uploadDraftPhoto(page, id, {
        name: 'large.png',
        mimeType: 'image/png',
        buffer: Buffer.concat([png, Buffer.alloc(7 * 1024 * 1024)]),
      });
      await expectDecodedPhoto(page, 1);
      const first = await read();
      expect(first.images).toHaveLength(1);
      expect(first.contentVersion).toBe(baseline.contentVersion + 1);
      const firstId = first.images[0].id;
      expect(identities[0]).toMatchObject({
        expectedVersion: baseline.contentVersion,
        kind: 'WORK_PHOTO',
      });
      expect(identities[0].key).toBeTruthy();
      await selectDraftPhoto(page, 'e2e/fixtures/profile-photo.png');
      const failed = page.waitForResponse(
        (response) =>
          workUpload(response.request(), id) && response.status() === 503,
      );
      await page.getByRole('button', { name: 'Готово', exact: true }).click();
      await failed;
      const retry = page.getByRole('button', {
        name: 'Повторить загрузку фото',
        exact: true,
      });
      const cancel = page.getByRole('button', {
        name: 'Отменить загрузку и обновить',
        exact: true,
      });
      const add = page.getByRole('button', {
        name: 'Добавить изображения',
        exact: true,
      });
      const next = page.getByRole('button', {
        name: 'Продолжить',
        exact: true,
      });
      const storyStep = page.getByRole('button', {
        name: '3. История создания',
        exact: true,
      });
      const reviewStep = page.getByRole('button', {
        name: '4. Проверка',
        exact: true,
      });
      const back = page.getByRole('button', { name: 'Назад', exact: true });
      const edit = page.getByRole('button', {
        name: 'Редактировать фото 1',
        exact: true,
      });
      await expect(retry).toBeEnabled();
      await expect(cancel).toBeEnabled();
      for (const control of [storyStep, reviewStep, back, edit])
        await expect(control).toBeDisabled();
      await expect(add).toBeDisabled();
      await expect(next).toBeDisabled();
      await expectDecodedPhoto(page, 1);
      await expect(page.getByRole('img', { name: /^Фото \d+$/ })).toHaveCount(
        1,
      );
      const afterFailure = await read();
      expect(afterFailure.contentVersion).toBe(first.contentVersion);
      expect(afterFailure.images.map(({ id }) => id)).toEqual([firstId]);
      expect(identities[1]).toMatchObject({
        expectedVersion: first.contentVersion,
        kind: 'WORK_PHOTO',
      });
      expect(identities[1].key).toBeTruthy();
      expect(identities[1].key).not.toBe(identities[0].key);
      for (const width of [320, 390, 414, 440, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await expect
          .poll(() =>
            page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          )
          .toBe(true);
        for (const control of [retry, cancel]) {
          await control.scrollIntoViewIfNeeded();
          await expect(control).toBeInViewport();
          const box = (await control.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width);
        }
        await page.screenshot({
          path: testInfo.outputPath(`upload-partial-${width}.png`),
          fullPage: true,
        });
        await photoEvidence(page, `partial-error-${width}`);
      }
      await page.setViewportSize({ width: 390, height: 874 });
      const retried = page.waitForResponse(
        (response) => workUpload(response.request(), id) && response.ok(),
      );
      await retry.click();
      await retryArrived;
      await expect(retry).toBeDisabled();
      await expect(add).toBeDisabled();
      await expect(next).toBeDisabled();
      for (const control of [storyStep, reviewStep, back, edit])
        await expect(control).toBeDisabled();
      await photoEvidence(page, 'retry-reconciling-390');
      release();
      await retried;
      await expectDecodedPhoto(page, 2);
      await expect(page.getByRole('img', { name: /^Фото \d+$/ })).toHaveCount(
        2,
      );
      await expect(add).toBeEnabled();
      await expect(next).toBeEnabled();
      for (const control of [storyStep, back, edit])
        await expect(control).toBeEnabled();
      // A loaded draft now allows review via its own current wizard rules.
      await expect(reviewStep).toBeEnabled();
      await expect(retry).toHaveCount(0);
      await photoEvidence(page, 'retry-success-390');
      expect(identities).toHaveLength(3);
      expect(identities[2]).toEqual(identities[1]);
      const saved = await read();
      expect(saved.contentVersion).toBe(first.contentVersion + 1);
      expect(saved.images.map(({ position }) => position)).toEqual([0, 1]);
      expect(saved.images[0].id).toBe(firstId);
      expect(saved.images[1].id).not.toBe(firstId);
      // A real foreign session cannot read the private draft asset. The owner has just decoded it.
      const { buyer } = await createBuyerFixture();
      const foreign = await authenticatedPage(browser, buyer);
      try {
        const me = await foreign.context.request.get(
          `${e2eApiBaseURL}/api/auth/me`,
        );
        expect(me.ok()).toBe(true);
        const binding = me.headers()['x-bidplace-session'];
        expect(binding).toBeTruthy();
        const denied = await foreign.context.request.get(
          `${e2eApiBaseURL}/api/images/${saved.images[1].id}`,
          { headers: { 'x-bidplace-session': binding! } },
        );
        expect(denied.status()).toBe(404);
      } finally {
        await foreign.context.close();
      }
      await next.click();
      await expect(page).toHaveURL(/step=3/);
    } finally {
      release();
    }
  });
});

test('uploads JPEG PNG WebP in sequence and renders every saved photo', async ({
  browser,
}) => {
  await withCurrentWorkDraft(browser, async ({ page, id, read }) => {
    const initial = await read();
    const requests: ReturnType<typeof uploadIdentity>[] = [];
    // Chromium omits multipart body bytes from non-intercepted request events.
    // Observe the actual outgoing body at interception without changing it.
    await page.route(`**/api/author/works/${id}/images`, async (route) => {
      if (workUpload(route.request(), id))
        requests.push(uploadIdentity(route.request()));
      return route.continue();
    });
    await page.goto(`/products/${id}?flow=creation&step=2`);
    const files = ['work-photo.jpg', 'profile-photo.png', 'work-photo.webp'];
    for (const [index, file] of files.entries()) {
      await uploadDraftPhoto(page, id, 'e2e/fixtures/' + file);
      await expectDecodedPhoto(page, index + 1);
      const current = await read();
      expect(current.contentVersion).toBe(initial.contentVersion + index + 1);
      expect(current.images).toHaveLength(index + 1);
    }
    await expect(page.getByRole('img', { name: /^Фото \d+$/ })).toHaveCount(3);
    await expect(
      page.getByRole('button', { name: 'Назад', exact: true }),
    ).toBeEnabled();
    for (const index of [1, 2, 3]) await expectDecodedPhoto(page, index);
    const before = await read();
    expect(new Set(before.images.map(({ id }) => id)).size).toBe(3);
    expect(requests.map(({ expectedVersion }) => expectedVersion)).toEqual([
      initial.contentVersion,
      initial.contentVersion + 1,
      initial.contentVersion + 2,
    ]);
    expect(
      requests.every(({ key, kind }) => Boolean(key) && kind === 'WORK_PHOTO'),
    ).toBe(true);
    expect(new Set(requests.map(({ key }) => key)).size).toBe(3);
    await expect(
      page.getByRole('button', { name: 'Продолжить', exact: true }),
    ).toBeEnabled();
    const edit = page.getByRole('button', {
      name: 'Редактировать фото 1',
      exact: true,
    });
    await edit.click();
    await expect(
      page.getByText('Настроить фото', { exact: true }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: 'Повернуть 90°', exact: true })
      .click();
    await page.getByRole('button', { name: 'Отразить', exact: true }).click();
    await page.getByRole('button', { name: 'Сбросить', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(edit).toBeFocused();
    expect((await read()).contentVersion).toBe(before.contentVersion);
    // A keyboard opener and the explicit close control return to the same asset too.
    await edit.press('Enter');
    await expect(
      page.getByText('Настроить фото', { exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Назад', exact: true }).click();
    await expect(edit).toBeFocused();
    expect((await read()).contentVersion).toBe(before.contentVersion);
    expect(requests).toHaveLength(3);
    await edit.click();
    await page.getByRole('tab', { name: 'Кадрировать', exact: true }).click();
    const crop = page.getByRole('group', { name: /^Кадрирование:/ });
    await crop.focus();
    await page.keyboard.press('Alt+ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await captureWorkStep(page, 'photo-editor');
    const replaced = page.waitForResponse((response) =>
      workUpload(response.request(), id),
    );
    await page.getByRole('button', { name: 'Готово', exact: true }).click();
    expect((await replaced).ok()).toBe(true);
    await expect(
      page.getByRole('button', { name: 'Продолжить', exact: true }),
    ).toBeEnabled();
    expect(requests).toHaveLength(4);
    expect(new Set(requests.map(({ key }) => key)).size).toBe(4);
    expect(requests[3]).toMatchObject({
      expectedVersion: before.contentVersion,
      replaceAssetId: before.images[0].id,
      kind: 'WORK_PHOTO',
    });
    const after = await read();
    expect(after.contentVersion).toBe(before.contentVersion + 1);
    expect(after.images.map(({ position }) => position)).toEqual([0, 1, 2]);
    expect(after.images[0].id).not.toBe(before.images[0].id);
    expect(after.images.slice(1).map(({ id }) => id)).toEqual(
      before.images.slice(1).map(({ id }) => id),
    );
    await page.reload();
    for (const index of [1, 2, 3]) await expectDecodedPhoto(page, index);
    expect((await read()).images.map(({ id }) => id)).toEqual(
      after.images.map(({ id }) => id),
    );
  });
});

async function photoEvidence(page: Page, name: string) {
  const directory = resolve(e2eEvidenceDir, '2026-10-27-photo-review');
  await mkdir(directory, { recursive: true });
  if (!name.startsWith('last-row'))
    await page.getByTestId('form-page').evaluate((node) => {
      node.scrollTop = 0;
    });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(async () => {
    await Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) => animation.effect?.getTiming().iterations !== Infinity,
        )
        .map((animation) => animation.finished.catch(() => undefined)),
    );
  });
  await expect
    .poll(() =>
      page
        .locator('.advanced-cropper-fade--visible')
        .evaluateAll((nodes) =>
          nodes.every((node) => getComputedStyle(node).opacity === '1'),
        ),
    )
    .toBe(true);
  await page.screenshot({
    path: resolve(directory, `${test.info().project.name}-${name}.png`),
    // Exclude Expo development chrome only; product content is unchanged.
    style: '.__expo_fast_refresh { visibility: hidden; }',
  });
}

async function failNextPhotoRender(page: Page) {
  await page.evaluate(() => {
    const original = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function () {
      HTMLCanvasElement.prototype.toBlob = original;
      throw new Error('Synthetic photo processing failure');
    };
  });
}

test('photo editor retains settings on Work and avatar preparation failure and records all photo states', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  await withCurrentWorkDraft(browser, async ({ page, id, read }) => {
    let releaseUpload: () => void = () => undefined;
    try {
      await page.setViewportSize({ width: 390, height: 874 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(`/products/${id}?flow=creation&step=2`);
      await selectDraftPhoto(page, 'e2e/fixtures/portfolio-photo-1.png');
      await expect(
        page.getByText('Настроить фото', { exact: true }),
      ).toBeVisible();
      await photoEvidence(page, 'preparation-editor-390');
      const first = page.waitForResponse((response) =>
        workUpload(response.request(), id),
      );
      await page.getByRole('button', { name: 'Готово', exact: true }).click();
      expect((await first).ok()).toBe(true);
      await expectDecodedPhoto(page, 1);
      for (let index = 2; index <= 5; index++) {
        await uploadDraftPhoto(
          page,
          id,
          `e2e/fixtures/portfolio-photo-${index}.png`,
        );
        await expectDecodedPhoto(page, index);
      }
      const original = await read();
      expect(original.images).toHaveLength(5);
      await photoEvidence(page, 'preparation-390');
      for (const height of [874, 600]) {
        await page.setViewportSize({ width: 390, height });
        const last = page.getByRole('button', {
          name: 'Удалить фото 5',
          exact: true,
        });
        await page.getByTestId('form-page').evaluate((node) => {
          node.scrollTop = node.scrollHeight;
        });
        await expect(last).toBeInViewport();
        const bounds = await last.boundingBox();
        const cta = await page
          .getByRole('button', { name: 'Продолжить', exact: true })
          .boundingBox();
        expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(cta!.y);
        await photoEvidence(page, `last-row-long-${height}`);
      }
      await page.setViewportSize({ width: 390, height: 874 });

      await page
        .getByRole('button', { name: 'Редактировать фото 2', exact: true })
        .click();
      const hiddenCrop = page.getByRole('group', {
        name: /^Кадрирование:/,
        includeHidden: true,
      });
      await expect(hiddenCrop).toHaveCSS('opacity', '0');
      await expect(hiddenCrop).toHaveAttribute('inert', '');
      await photoEvidence(page, 'editor-original-390');
      for (const height of [420, 600]) {
        await page.setViewportSize({ width: 390, height });
        await expect(
          page.getByRole('button', { name: 'Готово', exact: true }),
        ).toBeInViewport();
        await page
          .getByRole('button', { name: 'Сбросить' })
          .scrollIntoViewIfNeeded();
        const tool = await page
          .getByRole('button', { name: 'Сбросить' })
          .boundingBox();
        const action = await page
          .getByRole('button', { name: 'Готово', exact: true })
          .boundingBox();
        expect(tool!.y + tool!.height).toBeLessThanOrEqual(action!.y);
      }
      await page.setViewportSize({ width: 390, height: 874 });
      await page.evaluate(() => {
        document.body.style.zoom = '2';
      });
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        )
        .toBe(true);
      await expect(
        page.getByRole('button', { name: 'Готово', exact: true }),
      ).toBeInViewport();
      await photoEvidence(page, 'editor-zoom-200');
      await page.evaluate(() => {
        document.body.style.zoom = '';
      });
      await page.getByRole('tab', { name: 'Кадрировать', exact: true }).click();
      await expect(
        page.getByRole('tab', { name: 'Кадрировать', exact: true }),
      ).toHaveAttribute('aria-selected', 'true');
      const frame = page.getByRole('group', { name: /^Кадрирование:/ });
      await page.getByRole('tab', { name: 'Кадрировать', exact: true }).focus();
      // Safari's Tab targets follow system preferences; enter keyboard modality first.
      await page.keyboard.press('Tab');
      await frame.focus();
      await page.keyboard.press('ArrowRight');
      await expect(frame).toBeFocused();
      await expect(frame).toHaveCSS('outline-style', 'solid');
      await photoEvidence(page, 'editor-keyboard-focus-390');
      await page.getByText('Настроить фото', { exact: true }).click();
      await photoEvidence(page, 'editor-390');
      for (const width of [1024, 1440]) {
        await page.setViewportSize({ width, height: 874 });
        await photoEvidence(page, `editor-${width}`);
      }
      await page.setViewportSize({ width: 390, height: 874 });
      await page.getByRole('button', { name: 'Повернуть 90°' }).click();
      await photoEvidence(page, 'editor-rotated-390');
      await page.getByRole('button', { name: 'Отразить' }).click();
      await photoEvidence(page, 'editor-flipped-390');
      await page.getByRole('button', { name: 'Сбросить' }).click();
      await photoEvidence(page, 'editor-reset-390');
      await page.getByRole('button', { name: 'Повернуть 90°' }).click();
      const writes: ReturnType<typeof uploadIdentity>[] = [];
      let rejectUpload = false;
      let arrived!: () => void;
      const uploadArrived = new Promise<void>((resolve) => {
        arrived = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        releaseUpload = resolve;
      });
      await page.route(`**/api/author/works/${id}/images`, async (route) => {
        if (!workUpload(route.request(), id)) return route.continue();
        writes.push(uploadIdentity(route.request()));
        if (rejectUpload) {
          arrived();
          await gate;
          return route.fulfill({
            status: 503,
            json: { statusCode: 503, message: 'Fixture failure' },
          });
        }
        return route.continue();
      });
      await failNextPhotoRender(page);
      await page.getByRole('button', { name: 'Готово', exact: true }).click();
      await expect(page.getByRole('alert')).toHaveText(
        'Не удалось сохранить работу',
      );
      await expect(
        page.getByText('Настроить фото', { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Готово', exact: true }),
      ).toBeEnabled();
      expect(writes).toHaveLength(0);
      expect((await read()).contentVersion).toBe(original.contentVersion);
      await photoEvidence(page, 'editor-processing-error-390');
      const replaced = page.waitForResponse((response) =>
        workUpload(response.request(), id),
      );
      await page.getByRole('button', { name: 'Готово', exact: true }).click();
      expect((await replaced).ok()).toBe(true);
      await expectDecodedPhoto(page, 2);
      await expect(
        page.getByRole('button', { name: 'Продолжить', exact: true }),
      ).toBeEnabled();
      const edited = await read();
      expect(edited.contentVersion).toBe(original.contentVersion + 1);
      expect(edited.images[1].id).not.toBe(original.images[1].id);
      // The failed render did not reset the 90° transform: retry saves swapped source dimensions.
      expect(edited.images[1]).toMatchObject({
        width: original.images[1].height,
        height: original.images[1].width,
      });
      expect(writes[0]).toMatchObject({
        expectedVersion: original.contentVersion,
        replaceAssetId: original.images[1].id,
        kind: 'WORK_PHOTO',
      });
      const deleted = page.waitForResponse(
        (response) =>
          response.request().method() === 'DELETE' &&
          new URL(response.url()).pathname ===
            `/api/author/works/${id}/images/${edited.images[4].id}`,
      );
      await page
        .getByRole('button', { name: 'Удалить фото 5', exact: true })
        .click();
      const deletion = await deleted;
      expect(deletion.ok()).toBe(true);
      expect(new URL(deletion.url()).searchParams.get('expectedVersion')).toBe(
        String(edited.contentVersion),
      );
      await expect(page.getByRole('img', { name: /^Фото \d+$/ })).toHaveCount(
        4,
      );
      const beforeFailure = await read();
      expect(beforeFailure.contentVersion).toBe(edited.contentVersion + 1);
      expect(beforeFailure.images.map(({ id }) => id)).toEqual(
        edited.images.slice(0, 4).map(({ id }) => id),
      );
      rejectUpload = true;
      await selectDraftPhoto(page, 'e2e/fixtures/portfolio-photo-5.png');
      const failed = page.waitForResponse(
        (response) =>
          workUpload(response.request(), id) && response.status() === 503,
      );
      await page.getByRole('button', { name: 'Готово', exact: true }).click();
      await uploadArrived;
      await expect(
        page.getByText('Сохранение фотографий', { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Продолжить', exact: true }),
      ).toBeDisabled();
      await expect(
        page.getByRole('button', { name: 'Закрыть', exact: true }),
      ).toBeDisabled();
      await photoEvidence(page, 'upload-held-390');
      releaseUpload();
      await failed;
      const retry = page.getByRole('button', {
        name: 'Повторить загрузку фото',
        exact: true,
      });
      await expect(retry).toBeEnabled();
      expect((await read()).contentVersion).toBe(beforeFailure.contentVersion);
      expect(writes[1]).toMatchObject({
        expectedVersion: beforeFailure.contentVersion,
        kind: 'WORK_PHOTO',
      });
      await photoEvidence(page, 'upload-error-390');
      await page.getByRole('button', { name: 'Закрыть', exact: true }).click();
      const discardDialog = page.getByRole('dialog', {
        name: 'Выйти без сохранения фото?',
      });
      await expect(discardDialog).toBeVisible();
      await photoEvidence(page, 'discard-confirmation-390');
      await discardDialog
        .getByRole('button', { name: 'Остаться', exact: true })
        .click();
      await expect(discardDialog).not.toBeVisible();
      await expect(retry).toBeVisible();
      for (const height of [874, 600]) {
        await page.setViewportSize({ width: 390, height });
        const last = page.getByRole('button', {
          name: 'Удалить фото 4',
          exact: true,
        });
        await last.scrollIntoViewIfNeeded();
        const bounds = await last.boundingBox();
        const cta = await page
          .getByRole('button', { name: 'Продолжить', exact: true })
          .boundingBox();
        expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(cta!.y);
        await expect
          .poll(() =>
            page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          )
          .toBe(true);
        await photoEvidence(page, `last-row-${height}`);
      }
      await page.setViewportSize({ width: 390, height: 874 });
      await photoEvidence(page, 'upload-error-idle-390');
      await page.goto('/profile');
      await page.goto(`/products/${id}?flow=creation&step=2`);
      await expect(page.getByRole('img', { name: /^Фото \d+$/ })).toHaveCount(
        4,
      );
      expect((await read()).images.map(({ id }) => id)).toEqual(
        beforeFailure.images.map(({ id }) => id),
      );
      await expect(
        page.getByRole('button', { name: /^Повторить загрузку фото/ }),
      ).toHaveCount(0);
      await photoEvidence(page, 'after-reload-server-gallery-390');
      await page.goto(`/products/${id}?flow=creation&step=2`);
      await page
        .getByRole('button', { name: 'Редактировать фото 1', exact: true })
        .click();
      await page.setViewportSize({ width: 390, height: 420 });
      await expect(
        page.getByRole('button', { name: 'Готово', exact: true }),
      ).toBeInViewport();
      await page
        .getByRole('button', { name: 'Сбросить' })
        .scrollIntoViewIfNeeded();
      await photoEvidence(page, 'existing-draft-editor-short-390');
      await page.keyboard.press('Escape');
      await expect(
        page.getByRole('button', { name: 'Редактировать фото 1', exact: true }),
      ).toBeFocused();
      await page.goto('/profile');
      await page.setViewportSize({ width: 390, height: 874 });
      // Approved author profiles are immutable until the owner explicitly withdraws.
      await expect(
        page.getByRole('button', { name: 'Изменить фото', exact: true }),
      ).toBeDisabled();
      await page
        .getByRole('button', {
          name: 'Снять с публикации или проверки и редактировать',
          exact: true,
        })
        .click();
      const withdraw = page.getByRole('dialog', {
        name: 'Снять профиль с публикации?',
      });
      await expect(withdraw).toBeVisible();
      const withdrawn = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === '/api/seller/profile/withdraw',
      );
      await withdraw
        .getByRole('button', { name: 'Снять и редактировать', exact: true })
        .click();
      expect((await withdrawn).ok()).toBe(true);
      await page.goto('/profile?step=photo');
      await expect(
        page.getByRole('button', { name: 'Изменить фото', exact: true }),
      ).toBeEnabled();
      const avatarPicker = page.waitForEvent('filechooser');
      await page
        .getByRole('button', { name: 'Изменить фото', exact: true })
        .click();
      await (await avatarPicker).setFiles('e2e/fixtures/author-portrait.png');
      await expect(
        page.getByText('Фотография автора', { exact: true }),
      ).toBeVisible();
      await expect
        .poll(() =>
          page
            .getByRole('img', { name: 'Превью фото автора' })
            .locator('img')
            .evaluate((img: HTMLImageElement) => ({
              loaded: img.complete && img.naturalWidth > 0,
              width: img.getBoundingClientRect().width,
              height: img.getBoundingClientRect().height,
            })),
        )
        .toMatchObject({ loaded: true });
      await photoEvidence(page, 'avatar-390');
      await page.setViewportSize({ width: 390, height: 420 });
      await expect(
        page.getByRole('button', { name: 'Установить фото' }),
      ).toBeInViewport();
      await page
        .getByText('Как будет выглядеть в профиле', { exact: true })
        .scrollIntoViewIfNeeded();
      const previewBox = await page
        .getByText('Как будет выглядеть в профиле', { exact: true })
        .boundingBox();
      const avatarActionBox = await page
        .getByRole('button', { name: 'Установить фото' })
        .boundingBox();
      expect(previewBox!.y + previewBox!.height).toBeLessThanOrEqual(
        avatarActionBox!.y,
      );
      await page.setViewportSize({ width: 390, height: 874 });
      await page.getByRole('button', { name: 'Повернуть 90°' }).click();
      await photoEvidence(page, 'avatar-rotated-390');
      await failNextPhotoRender(page);
      await page.getByRole('button', { name: 'Установить фото' }).click();
      await expect(page.getByRole('alert')).toBeVisible();
      await expect(
        page.getByText('Фотография автора', { exact: true }),
      ).toBeVisible();
      await photoEvidence(page, 'avatar-processing-error-390');
      await page.getByRole('button', { name: 'Установить фото' }).click();
      await expect(
        page.getByText('Фотография автора', { exact: true }),
      ).not.toBeVisible();
      await photoEvidence(page, 'avatar-saved-390');
    } finally {
      releaseUpload();
    }
  });
});

test('records photo selection, limits, upload and order confirmation states', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  await withCurrentWorkDraft(browser, async ({ page, id, read }) => {
    let releaseUpload: () => void = () => undefined;
    let releaseOrder: () => void = () => undefined;
    try {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(`/products/${id}?flow=creation&step=2`);
      const add = page.getByRole('button', {
        name: 'Добавить изображения',
        exact: true,
      });
      const next = page.getByRole('button', {
        name: 'Продолжить',
        exact: true,
      });
      const tiles = page.locator('[data-photo-id]');
      const ids = () =>
        tiles.evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute('data-photo-id')),
        );
      for (const width of [390, 1024, 1440]) {
        await page.setViewportSize({ width, height: 874 });
        await expect(add).toBeVisible();
        await photoEvidence(page, `empty-${width}`);
      }
      await page.setViewportSize({ width: 390, height: 874 });
      let chooser = page.waitForEvent('filechooser');
      await add.click();
      await expect(add).toBeVisible();
      await expect(add).toBeDisabled();
      await (await chooser).setFiles('e2e/fixtures/portfolio-photo-1.png');
      await expect(
        page.getByText('Настроить фото', { exact: true }),
      ).toBeVisible();
      await photoEvidence(page, 'one-local-editor-390');
      const firstUploaded = page.waitForResponse((response) =>
        workUpload(response.request(), id),
      );
      await page.getByRole('button', { name: 'Готово', exact: true }).click();
      expect((await firstUploaded).ok()).toBe(true);
      await expectDecodedPhoto(page, 1);
      const firstSaved = await read();
      const firstBeforePicker = await tiles.first().boundingBox();
      const addBeforePicker = await add.boundingBox();
      chooser = page.waitForEvent('filechooser');
      await add.click();
      const cancelled = await chooser;
      expect(await tiles.first().boundingBox()).toEqual(firstBeforePicker);
      expect(await add.boundingBox()).toEqual(addBeforePicker);
      await cancelled.element().dispatchEvent('cancel');
      await expect(add).toBeEnabled();
      expect(await tiles.first().boundingBox()).toEqual(firstBeforePicker);
      expect(await add.boundingBox()).toEqual(addBeforePicker);
      await selectDraftPhoto(page, {
        name: 'empty.png',
        mimeType: 'image/png',
        buffer: Buffer.alloc(0),
      });
      await expect(
        page.getByText('Выбранный файл пустой.', { exact: true }),
      ).toBeVisible();
      await expect(add).toBeEnabled();
      expect((await read()).contentVersion).toBe(firstSaved.contentVersion);
      expect(await ids()).toEqual(firstSaved.images.map(({ id }) => id));
      await photoEvidence(page, 'unreadable-source-390');
      // Each accepted file is persisted immediately, not a local batch.
      for (let index = 2; index < 10; index++) {
        await uploadDraftPhoto(page, id, {
          name: `unique-${index}.png`,
          mimeType: 'image/png',
          buffer: Buffer.concat([
            readFileSync(`e2e/fixtures/portfolio-photo-${(index % 5) + 1}.png`),
            Buffer.from([index]),
          ]),
        });
        await expectDecodedPhoto(page, index);
      }
      const nine = await read();
      expect(nine.images).toHaveLength(9);
      expect(nine.contentVersion).toBe(firstSaved.contentVersion + 8);
      let uploadArrived!: () => void;
      const uploading = new Promise<void>((resolve) => {
        uploadArrived = resolve;
      });
      const uploadGate = new Promise<void>((resolve) => {
        releaseUpload = resolve;
      });
      const uploadAttempts: ReturnType<typeof uploadIdentity>[] = [];
      await page.route(`**/api/author/works/${id}/images`, async (route) => {
        if (workUpload(route.request(), id)) {
          uploadAttempts.push(uploadIdentity(route.request()));
          uploadArrived();
          await uploadGate;
        }
        await route.continue();
      });
      await selectDraftPhoto(page, 'e2e/fixtures/portfolio-photo-5.png');
      const tenth = page.waitForResponse((response) =>
        workUpload(response.request(), id),
      );
      await page.getByRole('button', { name: 'Готово', exact: true }).click();
      await uploading;
      await expect(
        page.getByText('Сохранение фотографий', { exact: true }),
      ).toBeVisible();
      await expect(add).toBeDisabled();
      await expect(next).toBeDisabled();
      expect((await read()).contentVersion).toBe(nine.contentVersion);
      await photoEvidence(page, 'uploading-390');
      releaseUpload();
      expect((await tenth).ok()).toBe(true);
      await expectDecodedPhoto(page, 10);
      await expect(add).toHaveCount(0);
      await expect(next).toBeEnabled();
      await expect(
        page.getByText('Загружено 10 из 10', { exact: true }),
      ).toBeVisible();
      const ten = await read();
      expect(ten.images).toHaveLength(10);
      expect(ten.contentVersion).toBe(nine.contentVersion + 1);
      expect(new Set(ten.images.map(({ id }) => id)).size).toBe(10);
      expect(uploadAttempts).toHaveLength(1);
      expect(uploadAttempts[0]).toMatchObject({
        expectedVersion: nine.contentVersion,
        kind: 'WORK_PHOTO',
      });
      await photoEvidence(page, 'limit-ten-390');
      await page.getByTestId('form-page').evaluate((node) => {
        node.scrollTop = node.scrollHeight;
      });
      await photoEvidence(page, 'last-row-limit-ten-390');
      const oldOrder = ten.images.map(({ id }) => id);
      const reordered = [oldOrder[1], oldOrder[0], ...oldOrder.slice(2)];
      const orderWrites: unknown[] = [];
      let orderArrived!: () => void;
      const orderStarted = new Promise<void>((resolve) => {
        orderArrived = resolve;
      });
      const orderGate = new Promise<void>((resolve) => {
        releaseOrder = resolve;
      });
      await page.route(
        `**/api/author/works/${id}/images/order`,
        async (route) => {
          if (!workOrderRequest(route.request(), id)) return route.continue();
          orderWrites.push(route.request().postDataJSON());
          if (orderWrites.length === 1)
            return route.fulfill({
              status: 503,
              json: { statusCode: 503, message: 'Synthetic order save outage' },
            });
          orderArrived();
          await orderGate;
          return route.continue();
        },
      );
      const firstTile = page.locator(`[data-photo-id="${oldOrder[0]}"]`);
      await firstTile.focus();
      const failedOrder = page.waitForResponse((response) =>
        workOrderRequest(response.request(), id),
      );
      await page.keyboard.press('Alt+ArrowRight');
      expect((await failedOrder).status()).toBe(503);
      await expect(
        page.getByText('Проверьте соединение и попробуйте ещё раз.', {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole('button', {
          name: 'Повторить загрузку фото',
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(next).toBeEnabled();
      expect(await ids()).toEqual(oldOrder);
      expect((await read()).contentVersion).toBe(ten.contentVersion);
      await photoEvidence(page, 'order-save-error-390');
      await page.getByTestId('form-page').evaluate((node) => {
        node.scrollTop = node.scrollHeight;
      });
      await photoEvidence(page, 'last-row-order-save-error-390');
      await firstTile.focus();
      const retriedOrder = page.waitForResponse((response) =>
        workOrderRequest(response.request(), id),
      );
      await page.keyboard.press('Alt+ArrowRight');
      await orderStarted;
      await expect(next).toBeDisabled();
      await expect(
        page.getByText('Сохранение фотографий', { exact: true }),
      ).toBeVisible();
      expect(await ids()).toEqual(oldOrder);
      expect((await read()).contentVersion).toBe(ten.contentVersion);
      await photoEvidence(page, 'order-saving-390');
      releaseOrder();
      expect((await retriedOrder).ok()).toBe(true);
      await expect.poll(ids).toEqual(reordered);
      await expect(next).toBeEnabled();
      expect(orderWrites).toEqual([
        { assetIds: reordered, expectedVersion: ten.contentVersion },
        { assetIds: reordered, expectedVersion: ten.contentVersion },
      ]);
      const ordered = await read();
      expect(ordered.images.map(({ id }) => id)).toEqual(reordered);
      expect(ordered.contentVersion).toBe(ten.contentVersion + 1);
      await photoEvidence(page, 'all-saved-390');
      const removed = page.waitForResponse(
        (response) =>
          response.request().method() === 'DELETE' &&
          new URL(response.url()).pathname ===
            `/api/author/works/${id}/images/${reordered[0]}`,
      );
      await page
        .getByRole('button', { name: 'Удалить фото 1', exact: true })
        .click();
      const removal = await removed;
      expect(removal.ok()).toBe(true);
      expect(new URL(removal.url()).searchParams.get('expectedVersion')).toBe(
        String(ordered.contentVersion),
      );
      await expect(
        page.getByText('Загружено 9 из 10', { exact: true }),
      ).toBeVisible();
      await expect(add).toBeEnabled();
      const final = await read();
      expect(final.images.map(({ id }) => id)).toEqual(reordered.slice(1));
      expect(final.contentVersion).toBe(ordered.contentVersion + 1);
      await photoEvidence(page, 'primary-deleted-390');
    } finally {
      releaseUpload();
      releaseOrder();
    }
  });
});

async function uploadPortfolioPhotos(page: Page, id: string, count: number) {
  for (let index = 1; index <= count; index++) {
    await uploadDraftPhoto(
      page,
      id,
      `e2e/fixtures/portfolio-photo-${((index - 1) % 5) + 1}.png`,
    );
    await expectDecodedPhoto(page, index);
  }
}

function workOrderRequest(request: Request, id: string) {
  return (
    request.method() === 'PATCH' &&
    new URL(request.url()).pathname === `/api/author/works/${id}/images/order`
  );
}

test('previews photo insertion, cancels it and commits only on drop with keyboard alternatives', async ({
  browser,
}) => {
  await withCurrentWorkDraft(browser, async ({ page, context, id, read }) => {
    await page.setViewportSize({ width: 390, height: 874 });
    await page.goto(`/products/${id}?flow=creation&step=2`);
    await uploadPortfolioPhotos(page, id, 3);
    const saved = await read();
    const writes: unknown[] = [];
    await page.route(
      `**/api/author/works/${id}/images/order`,
      async (route) => {
        if (workOrderRequest(route.request(), id))
          writes.push(route.request().postDataJSON());
        await route.continue();
      },
    );
    const tiles = page.locator('[data-photo-id]');
    await expect(tiles).toHaveCount(3);
    const ids = await tiles.evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('data-photo-id')),
    );
    expect(ids).toEqual(saved.images.map(({ id }) => id));
    const source = page.locator(`[data-photo-id="${ids[0]}"]`);
    const target = page.locator(`[data-photo-id="${ids[2]}"]`);
    const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
    const bounds = await target.boundingBox();
    const hover = {
      dataTransfer,
      clientX: bounds!.x + bounds!.width / 2,
      clientY: bounds!.y + bounds!.height / 2,
    };
    await source.dispatchEvent('dragstart', { dataTransfer });
    await target.dispatchEvent('dragover', hover);
    for (const frame of [1, 2, 3]) {
      await page.screenshot({
        path: resolve(
          e2eEvidenceDir,
          `2026-10-27-photo-review/${test.info().project.name}-drag-frame-${frame}.png`,
        ),
      });
      await page.waitForTimeout(80);
    }
    await expect(source).toHaveCSS('opacity', '0.35');
    await expect
      .poll(() =>
        tiles.nth(1).evaluate((node) => getComputedStyle(node).transform),
      )
      .not.toBe('matrix(1, 0, 0, 1, 0, 0)');
    await photoEvidence(page, 'drag-insertion-390');
    expect(writes).toHaveLength(0);
    expect((await read()).contentVersion).toBe(saved.contentVersion);
    await source.dispatchEvent('dragend', { dataTransfer });
    await expect(source).toHaveCSS('opacity', '1');
    await expect
      .poll(() =>
        tiles.nth(1).evaluate((node) => getComputedStyle(node).transform),
      )
      .toBe('matrix(1, 0, 0, 1, 0, 0)');
    expect(
      await tiles.evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute('data-photo-id')),
      ),
    ).toEqual(ids);
    await source.dispatchEvent('dragstart', { dataTransfer });
    await target.dispatchEvent('dragover', hover);
    await target.dispatchEvent('drop', hover);
    await expect
      .poll(() =>
        tiles.evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute('data-photo-id')),
        ),
      )
      .toEqual([ids[1], ids[2], ids[0]]);
    expect(writes).toEqual([
      {
        assetIds: [ids[1], ids[2], ids[0]],
        expectedVersion: saved.contentVersion,
      },
    ]);
    expect((await read()).images.map(({ id }) => id)).toEqual([
      ids[1],
      ids[2],
      ids[0],
    ]);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await tiles.nth(0).focus();
    await page.keyboard.press('Alt+ArrowRight');
    await expect
      .poll(() =>
        tiles.evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute('data-photo-id')),
        ),
      )
      .toEqual([ids[2], ids[1], ids[0]]);
    await expect(page.locator(`[data-photo-id="${ids[1]}"]`)).toBeFocused();
    expect(
      await tiles
        .nth(0)
        .evaluate((node) => getComputedStyle(node).transitionDuration),
    ).toBe('0s');
    expect(writes).toEqual([
      {
        assetIds: [ids[1], ids[2], ids[0]],
        expectedVersion: saved.contentVersion,
      },
      {
        assetIds: [ids[2], ids[1], ids[0]],
        expectedVersion: saved.contentVersion + 1,
      },
    ]);
    expect((await read()).contentVersion).toBe(saved.contentVersion + 2);
    if (test.info().project.name === 'chromium') {
      const cdp = await context.newCDPSession(page);
      await page.setViewportSize({ width: 390, height: 420 });
      const first = await tiles.nth(0).boundingBox();
      const x = first!.x + first!.width / 2;
      const y = first!.y + 60;
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x, y }],
      });
      await page.waitForTimeout(300);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x, y: 330 }],
      });
      await expect
        .poll(() =>
          page.getByTestId('form-page').evaluate((node) => node.scrollTop),
        )
        .toBeGreaterThan(0);
      await photoEvidence(page, 'touch-drag-scroll-390');
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchCancel',
        touchPoints: [],
      });
      await expect
        .poll(() =>
          tiles.evaluateAll((nodes) =>
            nodes.map((node) => node.getAttribute('data-photo-id')),
          ),
        )
        .toEqual([ids[2], ids[1], ids[0]]);
      await page.setViewportSize({ width: 390, height: 874 });
      await page.getByTestId('form-page').evaluate((node) => {
        node.scrollTop = 0;
      });
      await cdp.detach();
    }
    const edit = page.getByRole('button', {
      name: 'Редактировать фото 1',
      exact: true,
    });
    expect(
      await edit.evaluate((node) =>
        node.dispatchEvent(
          new DragEvent('dragstart', {
            bubbles: true,
            cancelable: true,
            dataTransfer: new DataTransfer(),
          }),
        ),
      ),
    ).toBe(false);
    await expect(page.getByText('Настроить фото', { exact: true })).toHaveCount(
      0,
    );
    expect(writes).toHaveLength(2);
    const final = await read();
    expect(final.contentVersion).toBe(saved.contentVersion + 2);
    expect(final.images.map(({ id }) => id)).toEqual([ids[2], ids[1], ids[0]]);
  });
});

test('mouse drop commits over the vacant slot, grid gap and add slot, and cancels outside', async ({
  browser,
}) => {
  const recording: { video: ReturnType<Page['video']> } = { video: null };
  try {
    await withCurrentWorkDraft(
      browser,
      async ({ page, id, read }) => {
        recording.video = page.video();
        await page.setViewportSize({ width: 390, height: 874 });
        await page.goto(`/products/${id}?flow=creation&step=2`);
        await uploadPortfolioPhotos(page, id, 3);
        const saved = await read();
        const tiles = page.locator('[data-photo-id]');
        await expect(tiles).toHaveCount(3);
        const ids = () =>
          tiles.evaluateAll((nodes) =>
            nodes.map((n) => n.getAttribute('data-photo-id')),
          );
        const initial = await ids();
        const slots = await tiles.evaluateAll((nodes) =>
          nodes.map((n) => {
            const r = n.parentElement!.getBoundingClientRect();
            return { x: r.x, y: r.y, width: r.width, height: r.height };
          }),
        );
        const writes: unknown[] = [];
        await page.route(
          `**/api/author/works/${id}/images/order`,
          async (route) => {
            if (workOrderRequest(route.request(), id))
              writes.push(route.request().postDataJSON());
            await route.continue();
          },
        );
        expect(initial).toEqual(saved.images.map(({ id }) => id));
        const dragTo = async (x: number, y: number) => {
          const box = await tiles.nth(0).boundingBox();
          await page.mouse.move(box!.x + 60, box!.y + 60);
          await page.mouse.down();
          await page.mouse.move(box!.x + 75, box!.y + 65, { steps: 5 });
          await page.mouse.move(x, y, { steps: 20 });
          await page.mouse.move(x + 1, y + 1);
          await expect(tiles.nth(0)).toHaveCSS('opacity', '0.35');
          // Hold the real drag so the recording shows its insertion preview.
          await page.waitForTimeout(400);
        };
        const last = slots[2]!;
        await dragTo(last.x + last.width / 2, last.y + last.height / 2);
        expect(await ids()).toEqual(initial);
        expect(writes).toHaveLength(0);
        await expect
          .poll(() =>
            tiles.nth(1).evaluate((n) => getComputedStyle(n).transform),
          )
          .not.toBe('matrix(1, 0, 0, 1, 0, 0)');
        await page.mouse.up();
        await expect.poll(ids).toEqual([initial[1], initial[2], initial[0]]);
        const gapX = slots[0]!.x + slots[0]!.width + 6;
        await dragTo(gapX, slots[0]!.y + 100);
        await page.mouse.up();
        await expect.poll(ids).toEqual([initial[2], initial[1], initial[0]]);
        const add = await page
          .getByRole('button', { name: 'Добавить изображения' })
          .boundingBox();
        await dragTo(add!.x + add!.width / 2, add!.y + add!.height / 2);
        await page.mouse.up();
        await expect.poll(ids).toEqual([initial[1], initial[0], initial[2]]);
        await dragTo(last.x + last.width / 2, last.y + last.height / 2);
        await page.mouse.move(2, 20, { steps: 10 });
        await page.mouse.up();
        await expect.poll(ids).toEqual([initial[1], initial[0], initial[2]]);
        expect(writes).toEqual([
          {
            assetIds: [initial[1], initial[2], initial[0]],
            expectedVersion: saved.contentVersion,
          },
          {
            assetIds: [initial[2], initial[1], initial[0]],
            expectedVersion: saved.contentVersion + 1,
          },
          {
            assetIds: [initial[1], initial[0], initial[2]],
            expectedVersion: saved.contentVersion + 2,
          },
        ]);
        const final = await read();
        expect(final.contentVersion).toBe(saved.contentVersion + 3);
        expect(final.images.map(({ id }) => id)).toEqual([
          initial[1],
          initial[0],
          initial[2],
        ]);
      },
      {
        recordVideo: {
          dir: resolve(e2eEvidenceDir, '2026-10-27-photo-drag-final'),
          size: { width: 390, height: 874 },
        },
      },
    );
  } finally {
    await recording.video?.saveAs(
      resolve(
        e2eEvidenceDir,
        `2026-10-27-photo-drag-final/${test.info().project.name}-mouse-drop.webm`,
      ),
    );
  }
});

test('keeps photo status geometry stable and story controls attached to their block', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  await withCurrentWorkDraft(browser, async ({ page, id, read }) => {
    let releaseImages: () => void = () => undefined;
    const imageGate = new Promise<void>((resolveGate) => {
      releaseImages = resolveGate;
    });
    let releaseUpload: () => void = () => undefined;
    const uploadGate = new Promise<void>((resolveGate) => {
      releaseUpload = resolveGate;
    });
    let failImageReads = false;
    try {
      await page.setViewportSize({ width: 390, height: 874 });
      await page.goto(`/products/${id}?flow=creation&step=2`);
      await uploadPortfolioPhotos(page, id, 1);
      const one = await read();
      const grid = page.getByTestId('photo-grid');
      const gridBefore = await grid.boundingBox();
      const statusBefore = await page
        .getByText('Загружено 1 из 10', { exact: true })
        .boundingBox();
      let arrived!: () => void;
      const uploadArrived = new Promise<void>((resolve) => {
        arrived = resolve;
      });
      await page.route(`**/api/author/works/${id}/images`, async (route) => {
        if (workUpload(route.request(), id)) {
          arrived();
          await uploadGate;
        }
        await route.continue();
      });
      const followupDir = resolve(
        e2eEvidenceDir,
        '2026-10-27-photo-story-followup',
      );
      await mkdir(followupDir, { recursive: true });
      await selectDraftPhoto(page, 'e2e/fixtures/portfolio-photo-2.png');
      const uploaded = page.waitForResponse((response) =>
        workUpload(response.request(), id),
      );
      await page.getByRole('button', { name: 'Готово', exact: true }).click();
      await uploadArrived;
      const pendingStatus = page.getByText('Сохранение фотографий', {
        exact: true,
      });
      await expect(pendingStatus).toBeVisible();
      expect((await pendingStatus.boundingBox())!.height).toBeCloseTo(
        statusBefore!.height,
        1,
      );
      expect((await grid.boundingBox())!.y).toBeCloseTo(gridBefore!.y, 1);
      expect((await read()).contentVersion).toBe(one.contentVersion);
      await page.screenshot({
        path: resolve(
          followupDir,
          `${test.info().project.name}-sending-390.png`,
        ),
      });
      releaseUpload();
      expect((await uploaded).ok()).toBe(true);
      await expectDecodedPhoto(page, 2);
      const two = await read();
      expect(two.contentVersion).toBe(one.contentVersion + 1);
      expect(two.images).toHaveLength(2);
      expect(two.images[0].id).toBe(one.images[0].id);
      // Current private media owner has no public URL. Simulate both actual blob reads
      // being held then failing; the same reserved tile geometry must survive.
      const assetIds = new Set(two.images.map(({ id }) => id));
      const heldIds = new Set<string>();
      const readIds = new Set<string>();
      await page.route(/\/api\/images\/[^/?]+(?:\?.*)?$/, async (route) => {
        const imageId = new URL(route.request().url()).pathname
          .split('/')
          .at(-1)!;
        if (route.request().method() === 'GET' && assetIds.has(imageId)) {
          heldIds.add(imageId);
          await imageGate;
          if (failImageReads) return route.abort('failed');
          readIds.add(imageId);
        }
        await route.continue();
      });
      await page.reload();
      const cards = page.locator('[data-photo-id]');
      await expect(cards).toHaveCount(2);
      await expect
        .poll(() => [...heldIds].sort())
        .toEqual([...assetIds].sort());
      await expect(
        page.getByText('Загрузка фото', { exact: true }),
      ).toHaveCount(2);
      await page.screenshot({
        path: resolve(
          followupDir,
          `${test.info().project.name}-loading-390.png`,
        ),
      });
      const gridDuring = await grid.boundingBox();
      expect(gridDuring!.y).toBeCloseTo(gridBefore!.y, 1);
      const cardBounds = await cards.evaluateAll((nodes) =>
        nodes.map((node) => ({
          width: node.getBoundingClientRect().width,
          height: node.getBoundingClientRect().height,
        })),
      );
      failImageReads = true;
      releaseImages();
      for (const index of [0, 1]) {
        await expect(
          cards.nth(index).getByRole('button', {
            name: 'Повторить загрузку фото',
            exact: true,
          }),
        ).toBeVisible({ timeout: 20_000 });
      }
      await expect(
        page.getByText('Загрузка фото', { exact: true }),
      ).toHaveCount(0);
      const failedBounds = await cards.evaluateAll((nodes) =>
        nodes.map((node) => ({
          width: node.getBoundingClientRect().width,
          height: node.getBoundingClientRect().height,
        })),
      );
      expect(failedBounds).toEqual(cardBounds);
      failImageReads = false;
      for (const index of [0, 1]) {
        await cards
          .nth(index)
          .getByRole('button', { name: 'Повторить загрузку фото', exact: true })
          .click();
        await expectDecodedPhoto(page, index + 1);
      }
      await expect
        .poll(() => [...readIds].sort())
        .toEqual([...assetIds].sort());
      expect((await read()).contentVersion).toBe(two.contentVersion);
      expect((await read()).images.map(({ id }) => id)).toEqual(
        two.images.map(({ id }) => id),
      );
      await expect(
        page.getByRole('button', { name: 'Продолжить', exact: true }),
      ).toBeEnabled();
      expect((await grid.boundingBox())!.y).toBeCloseTo(gridBefore!.y, 1);
      await page
        .getByRole('button', { name: '3. История создания', exact: true })
        .click();
      await expect(
        page.getByRole('textbox', { name: 'Текст истории', exact: true }),
      ).toHaveCount(1);
      await expect(
        page.getByRole('button', { name: 'Пропустить', exact: true }),
      ).toBeVisible();
      await page.screenshot({
        path: resolve(
          followupDir,
          `${test.info().project.name}-empty-story-390.png`,
        ),
      });
      await expect(
        page.getByRole('button', { name: 'Назад к изображениям', exact: true }),
      ).toHaveCount(1); // Header arrow only.
      await expect(
        page.getByRole('button', { name: /Из галереи:|Загрузить новое фото/ }),
      ).toHaveCount(0);
      const paragraph = page.getByRole('textbox', {
        name: 'Текст истории',
        exact: true,
      });
      await expect(
        page.getByText('Начните создавать тут', { exact: true }),
      ).toHaveCount(0);
      const initialInput = await paragraph.elementHandle();
      await paragraph.click();
      await paragraph.pressSequentially('А');
      expect(
        await initialInput!.evaluate(
          (el) => el.isConnected && el === document.activeElement,
        ),
      ).toBe(true);
      await paragraph.pressSequentially('БВ');
      await paragraph.press('ArrowLeft');
      await paragraph.pressSequentially('!');
      await expect(paragraph).toHaveValue('АБ!В');
      expect(
        await initialInput!.evaluate((el) => ({
          connected: el.isConnected,
          caret: (el as HTMLTextAreaElement).selectionStart,
        })),
      ).toEqual({ connected: true, caret: 3 });
      await paragraph.fill('   ');
      await expect(
        page.getByRole('button', { name: 'Пропустить', exact: true }),
      ).toBeVisible();
      expect(
        await initialInput!.evaluate(
          (el) => el.isConnected && el === document.activeElement,
        ),
      ).toBe(true);

      await paragraph.fill(
        'Первая строка\nВторая строка\nТретья строка\nЧетвёртая строка\nПятая строка\nШестая строка',
      );
      await expect(paragraph).toBeFocused();
      const textSize = await paragraph.evaluate((el) => ({
        height: el.clientHeight,
        scroll: el.scrollHeight,
      }));
      expect(textSize.height).toBeGreaterThan(44);
      expect(textSize.scroll).toBeLessThanOrEqual(textSize.height + 1);
      await page
        .getByRole('button', { name: 'Добавить заголовок', exact: true })
        .click();
      const heading = page.getByRole('textbox', {
        name: 'Заголовок истории',
        exact: true,
      });
      await expect(heading).toBeFocused();
      await heading.fill('Заголовок');
      const block = page
        .locator('[data-editor-block="text"]')
        .filter({ has: heading });
      const trigger = block.getByRole('button', {
        name: 'Действия с блоком',
        exact: true,
      });
      const toolbar = page.getByRole('button', {
        name: 'Добавить текст',
        exact: true,
      });
      const beforeMenu = await toolbar.boundingBox();
      await trigger.click();
      await page.screenshot({
        path: resolve(
          followupDir,
          `${test.info().project.name}-story-menu-390.png`,
        ),
      });
      expect((await toolbar.boundingBox())!.y).toBeCloseTo(beforeMenu!.y, 1);
      await block.getByRole('button', { name: 'Выше', exact: true }).click();
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      await expect(
        block.getByRole('button', { name: 'Выше', exact: true }),
      ).toBeDisabled();
      await expect(
        block.getByRole('button', { name: 'Ниже', exact: true }),
      ).toBeFocused();
      await block.getByRole('button', { name: 'Ниже', exact: true }).click();
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      await expect(
        block.getByRole('button', { name: 'Выше', exact: true }),
      ).toBeFocused();
      await block
        .getByRole('button', { name: 'Выше', exact: true })
        .press('Escape');
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      await expect(trigger).toBeFocused();
      const directory = resolve(
        e2eEvidenceDir,
        '2026-10-27-photo-story-followup',
      );
      await mkdir(directory, { recursive: true });
      for (const width of [390, 1024, 1440]) {
        await page.setViewportSize({ width, height: 874 });
        await expect
          .poll(() =>
            page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          )
          .toBe(true);
        await page.screenshot({
          path: resolve(
            directory,
            `${test.info().project.name}-story-${width}.png`,
          ),
          fullPage: true,
        });
      }
    } finally {
      releaseImages();
      releaseUpload();
    }
  });
});

test('story editor polish: geometry, keyboard, and evidence screenshots', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  await withCurrentWorkDraft(
    browser,
    async ({ page, id, read }) => {
      let releaseStory: () => void = () => undefined;
      const evidenceDir = resolve(
        e2eEvidenceDir,
        '2026-10-28-story-editor-controls',
      );
      await mkdir(evidenceDir, { recursive: true });
      const referenceParagraph =
        'Когда мы написали какой то текст и поле у нас активно то есть, мы находится внутри активного инпута';
      const referenceHeading = 'Заголовок';
      try {
        await page.setViewportSize({ width: 390, height: 874 });
        await page.goto(`/products/${id}?flow=creation&step=2`);
        await page.evaluate(() => document.fonts.ready);
        await uploadPortfolioPhotos(page, id, 5);
        await expect(page.locator('[data-photo-id]')).toHaveCount(5);
        await expect(
          page.getByRole('button', { name: 'Продолжить', exact: true }),
        ).toBeEnabled();
        const capture = async (name: string) => {
          await page.evaluate(() => document.fonts.ready);
          await page.screenshot({
            path: resolve(
              evidenceDir,
              `${test.info().project.name}-${name}-390.png`,
            ),
            fullPage: true,
          });
        };
        await capture('photos-five-plus-add');

        await page
          .getByRole('button', { name: '3. История создания', exact: true })
          .click();
        await expect(page).toHaveURL(/[?&]step=3(?:&|$)/);
        // Step dots expose the current step as "Шаг N из 4". RN Web does not map
        // accessibilityState.selected on role=button to aria-selected.
        await expect(page.getByLabel('Шаг 3 из 4')).toBeVisible();
        await expect(
          page.getByText('История создания', { exact: true }),
        ).toBeVisible();
        await capture('story-empty');
        await expect(
          page.getByRole('button', { name: 'Действия с блоком', exact: true }),
        ).toHaveCount(0);
        const paragraph = page.getByRole('textbox', {
          name: 'Текст истории',
          exact: true,
        });
        await expect(paragraph).toHaveCount(1);
        await expect(
          page.getByRole('button', { name: 'Пропустить', exact: true }),
        ).toBeVisible();
        const initialInput = await paragraph.elementHandle();
        await paragraph.pressSequentially('А');
        await expect(
          page.getByRole('button', { name: 'Действия с блоком', exact: true }),
        ).toBeVisible();
        await paragraph.press('Tab');
        await expect(
          page.getByRole('button', { name: 'Действия с блоком', exact: true }),
        ).toBeFocused();
        await paragraph.focus();
        await paragraph.press('Enter');
        await paragraph.pressSequentially('Б');
        expect(
          await initialInput!.evaluate(
            (el) => el.isConnected && el === document.activeElement,
          ),
        ).toBe(true);
        await paragraph.fill('   ');
        await expect(
          page.getByRole('button', { name: 'Пропустить', exact: true }),
        ).toBeVisible();
        expect(
          await initialInput!.evaluate(
            (el) => el.isConnected && el === document.activeElement,
          ),
        ).toBe(true);
        await paragraph.fill('Первый');
        await expect(
          page.getByRole('button', { name: 'Закончить', exact: true }),
        ).toBeVisible();

        await page
          .getByRole('button', { name: 'Добавить текст', exact: true })
          .click();
        const paragraphs = page.getByRole('textbox', {
          name: 'Текст истории',
          exact: true,
        });
        await expect(paragraphs).toHaveCount(2);
        await paragraphs.nth(1).fill('Второй');
        // Identity is the field value, so reordering does not retarget the locator.
        const blockWithValue = async (label: string, value: string) => {
          const blocks = page.locator('[data-block-key]').filter({
            has: page.getByRole('textbox', { name: label, exact: true }),
          });
          const count = await blocks.count();
          for (let index = 0; index < count; index += 1) {
            const block = blocks.nth(index);
            const current = await block
              .getByRole('textbox', { name: label, exact: true })
              .inputValue();
            if (current !== value) continue;
            const key = await block.getAttribute('data-block-key');
            if (!key) throw new Error(`No key for ${label}`);
            return page.locator(`[data-block-key="${key}"]`);
          }
          throw new Error(`No ${label} block with value ${value}`);
        };
        const first = await blockWithValue('Текст истории', 'Первый');
        const second = await blockWithValue('Текст истории', 'Второй');
        const menuOf = (block: Locator) =>
          block.getByRole('button', { name: 'Действия с блоком', exact: true });
        // Filling the second field selects that block. Inactive blocks hide ⋮.
        await expect(menuOf(first)).toHaveCount(0);
        const secondMenu = menuOf(second);
        await expect(secondMenu).toBeEnabled({ timeout: 15_000 });
        const secondBox = (await secondMenu.boundingBox())!;
        expect(secondBox.width).toBeCloseTo(44, 0);
        expect(secondBox.height).toBeCloseTo(44, 0);
        const hitOwner = (x: number, y: number) =>
          page.evaluate(
            ({ x, y }) => {
              const target = document.elementFromPoint(x, y);
              const block = target?.closest('[data-block-key]');
              const field = block?.querySelector('textarea, input');
              const control = target?.closest('[role="button"], button');
              return {
                label: control?.getAttribute('aria-label') ?? '',
                value:
                  field instanceof HTMLTextAreaElement ||
                  field instanceof HTMLInputElement
                    ? field.value
                    : '',
              };
            },
            { x, y },
          );
        const samples = (box: {
          x: number;
          y: number;
          width: number;
          height: number;
        }) =>
          [
            ['center', box.x + box.width / 2, box.y + box.height / 2],
            ['top', box.x + box.width / 2, box.y + 1],
            ['bottom', box.x + box.width / 2, box.y + box.height - 1],
            ['left', box.x + 1, box.y + box.height / 2],
            ['right', box.x + box.width - 1, box.y + box.height / 2],
            ['top-left', box.x + 1, box.y + 1],
            ['top-right', box.x + box.width - 1, box.y + 1],
            ['bottom-left', box.x + 1, box.y + box.height - 1],
            ['bottom-right', box.x + box.width - 1, box.y + box.height - 1],
          ] as const;
        const assertMenuHits = async (
          box: { x: number; y: number; width: number; height: number },
          value: string,
        ) => {
          for (const [name, x, y] of samples(box)) {
            const hit = await hitOwner(x, y);
            expect(hit, name).toEqual({ label: 'Действия с блоком', value });
          }
        };
        const focusByLeftEdge = async (field: Locator) => {
          const box = (await field.boundingBox())!;
          await page.mouse.click(box.x + 12, box.y + box.height / 2);
          await expect(field).toBeFocused();
        };
        const assertNeighborRightEdge = async (
          neighbor: Locator,
          label: string,
          value: string,
          activeField: Locator,
        ) => {
          const field = neighbor.getByRole('textbox', {
            name: label,
            exact: true,
          });
          for (const place of ['right-12', 'right-4'] as const) {
            await focusByLeftEdge(activeField);
            await expect(
              page.locator(
                '[aria-label="Действия с блоком"][aria-expanded="true"]',
              ),
            ).toHaveCount(0);
            const fieldBox = (await field.boundingBox())!;
            const y = fieldBox.y + Math.min(fieldBox.height, 20) / 2;
            const x =
              place === 'right-12'
                ? fieldBox.x + fieldBox.width - 12
                : fieldBox.x + fieldBox.width - 4;
            const hit = await hitOwner(x, y);
            expect(hit.label, place).not.toBe('Действия с блоком');
            expect(hit.value, place).toBe(value);
            await page.mouse.click(x, y);
            await expect(field).toBeFocused();
            await expect(
              page.locator(
                '[aria-label="Действия с блоком"][aria-expanded="true"]',
              ),
            ).toHaveCount(0);
          }
        };
        await assertMenuHits(secondBox, 'Второй');
        const secondField = second.getByRole('textbox', {
          name: 'Текст истории',
          exact: true,
        });
        const secondFieldBox = (await secondField.boundingBox())!;
        const neighborText = await hitOwner(
          secondFieldBox.x + 12,
          secondFieldBox.y + secondFieldBox.height / 2,
        );
        expect(neighborText.value).toBe('Второй');
        expect(neighborText.label).not.toBe('Действия с блоком');
        const secondCenter = {
          x: secondBox.x + secondBox.width / 2,
          y: secondBox.y + secondBox.height / 2,
        };
        await page.touchscreen.tap(secondCenter.x, secondCenter.y);
        await expect(secondMenu).toHaveAttribute('aria-expanded', 'true');
        await page.keyboard.press('Escape');
        await expect(secondMenu).toBeFocused();
        await page.mouse.click(secondCenter.x, secondCenter.y);
        await expect(secondMenu).toHaveAttribute('aria-expanded', 'true');
        await page.keyboard.press('Escape');
        await expect(secondMenu).toBeFocused();
        await secondMenu.press('Enter');
        await expect(secondMenu).toHaveAttribute('aria-expanded', 'true');
        await page.keyboard.press('Escape');
        await expect(secondMenu).toBeFocused();
        const firstField = first.getByRole('textbox', {
          name: 'Текст истории',
          exact: true,
        });
        const firstFieldBox = (await firstField.boundingBox())!;
        await page.mouse.click(
          firstFieldBox.x + 12,
          firstFieldBox.y + firstFieldBox.height / 2,
        );
        await expect(firstField).toBeFocused();
        await expect(menuOf(second)).toHaveCount(0);
        const firstMenu = menuOf(first);
        await expect(firstMenu).toBeVisible();
        const firstBox = (await firstMenu.boundingBox())!;
        expect(firstBox.width).toBeCloseTo(44, 0);
        expect(firstBox.height).toBeCloseTo(44, 0);
        await assertMenuHits(firstBox, 'Первый');
        const firstText = await hitOwner(
          firstFieldBox.x + 12,
          firstFieldBox.y + firstFieldBox.height / 2,
        );
        expect(firstText.value).toBe('Первый');
        expect(firstText.label).not.toBe('Действия с блоком');
        await assertNeighborRightEdge(
          second,
          'Текст истории',
          'Второй',
          firstField,
        );
        await assertNeighborRightEdge(
          first,
          'Текст истории',
          'Первый',
          secondField,
        );
        await secondField.fill(
          `${'Строка истории для прокрутки. '.repeat(40)}`,
        );
        const narrowHeight = (await secondField.boundingBox())!.height;
        for (const width of [1024, 1440]) {
          await page.setViewportSize({ width, height: 874 });
          await expect
            .poll(async () => (await secondField.boundingBox())!.height)
            .toBeLessThan(narrowHeight);
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          ).toBe(true);
          await page.screenshot({
            path: resolve(
              evidenceDir,
              `${test.info().project.name}-story-long-${width}.png`,
            ),
          });
        }
        await page.setViewportSize({ width: 390, height: 874 });
        await expect
          .poll(async () => (await secondField.boundingBox())!.height)
          .toBe(narrowHeight);
        await focusByLeftEdge(firstField);
        const inactiveGutter = second.getByTestId('story-control-gutter');
        await expect(
          inactiveGutter.locator('button, [role="button"]'),
        ).toHaveCount(0);
        expect(
          await inactiveGutter.evaluate(
            (node) => getComputedStyle(node).pointerEvents,
          ),
        ).toBe('none');
        await page.setViewportSize({ width: 390, height: 420 });
        const gutterBox = (await inactiveGutter.boundingBox())!;
        const gutterPoint = {
          x: gutterBox.x + gutterBox.width / 2,
          y: gutterBox.y + 80,
        };
        const gutterHit = await hitOwner(gutterPoint.x, gutterPoint.y);
        expect(gutterHit.label).not.toBe('Действия с блоком');
        const scroller = page.getByTestId('form-page');
        const scrollTop = () => scroller.evaluate((node) => node.scrollTop);
        await expect
          .poll(() =>
            scroller.evaluate((node) => node.scrollHeight - node.clientHeight),
          )
          .toBeGreaterThan(0);
        const scrollBefore = await scrollTop();
        await page.mouse.move(gutterPoint.x, gutterPoint.y);
        await page.mouse.wheel(0, 400);
        await expect.poll(scrollTop).toBeGreaterThan(scrollBefore);
        await expect(
          page.locator(
            '[aria-label="Действия с блоком"][aria-expanded="true"]',
          ),
        ).toHaveCount(0);
        await scroller.evaluate((node) => node.scrollTo(0, 0));
        await secondField.click({ position: { x: 12, y: 4 } });
        await expect(secondField).toBeFocused();
        await secondField.press('ControlOrMeta+A');
        await secondField.pressSequentially('Второй');
        await scroller.evaluate((node) => node.scrollTo(0, 0));
        await expect(secondField).toHaveValue('Второй');
        await expect
          .poll(async () => (await secondField.boundingBox())?.height ?? 999)
          .toBeLessThan(48);
        await page.setViewportSize({ width: 390, height: 874 });
        await capture('story-two-paragraphs');
        await secondField.click();
        await expect(menuOf(second)).toBeVisible();
        await menuOf(second).click();
        const deleteBox = (await second
          .getByRole('button', { name: 'Удалить', exact: true })
          .boundingBox())!;
        expect(deleteBox.width).toBeCloseTo(44, 0);
        expect(deleteBox.height).toBeCloseTo(44, 0);
        await second
          .getByRole('button', { name: 'Удалить', exact: true })
          .click();
        await expect(paragraphs).toHaveCount(1);

        await page
          .getByRole('button', { name: 'Добавить заголовок', exact: true })
          .click();
        const heading = page.getByRole('textbox', {
          name: 'Заголовок истории',
          exact: true,
        });
        await expect(heading).toBeFocused();
        await heading.fill(referenceHeading);
        const headingBlock = await blockWithValue(
          'Заголовок истории',
          referenceHeading,
        );
        const headingMenu = headingBlock.getByRole('button', {
          name: 'Действия с блоком',
          exact: true,
        });
        const shortParagraph = await blockWithValue('Текст истории', 'Первый');
        await expect(headingMenu).toBeVisible();
        await expect(
          shortParagraph.getByRole('button', {
            name: 'Действия с блоком',
            exact: true,
          }),
        ).toHaveCount(0);
        const headingBox = (await headingMenu.boundingBox())!;
        expect(headingBox.width).toBeCloseTo(44, 0);
        expect(headingBox.height).toBeCloseTo(44, 0);
        const shortField = shortParagraph.getByRole('textbox', {
          name: 'Текст истории',
          exact: true,
        });
        await assertNeighborRightEdge(
          shortParagraph,
          'Текст истории',
          'Первый',
          heading,
        );
        await assertNeighborRightEdge(
          headingBlock,
          'Заголовок истории',
          referenceHeading,
          shortField,
        );
        await headingMenu.click();
        await headingBlock
          .getByRole('button', { name: 'Выше', exact: true })
          .click();
        await expect(headingMenu).toHaveAttribute('aria-expanded', 'true');
        const headingFirst = await blockWithValue(
          'Заголовок истории',
          referenceHeading,
        );
        expect((await headingFirst.boundingBox())!.y).toBeLessThan(
          (await shortParagraph.boundingBox())!.y,
        );
        await headingFirst
          .getByRole('button', { name: 'Выше', exact: true })
          .press('Escape');
        await expect(headingMenu).toBeFocused();
        await shortParagraph
          .getByRole('textbox', { name: 'Текст истории', exact: true })
          .fill(referenceParagraph);

        const toolbar = page.getByTestId('story-toolbar');
        const beforeMenu = (await toolbar.boundingBox())!;
        await heading.focus();
        await expect(headingMenu).toBeVisible();
        await headingMenu.click();
        await expect(page.getByTestId('story-menu-stroke')).toBeVisible();
        await expect(page.getByTestId('story-menu-divider')).toBeVisible();
        const headingDeleteBox = (await headingBlock
          .getByRole('button', { name: 'Удалить', exact: true })
          .boundingBox())!;
        expect(headingDeleteBox.width).toBeCloseTo(44, 0);
        expect(headingDeleteBox.height).toBeCloseTo(44, 0);
        expect((await toolbar.boundingBox())!.y).toBeCloseTo(beforeMenu.y, 1);
        await capture('story-menu-open');
        await headingBlock
          .getByRole('button', { name: 'Ниже', exact: true })
          .click();
        await expect(headingMenu).toHaveAttribute('aria-expanded', 'true');
        const headingLower = await blockWithValue(
          'Заголовок истории',
          referenceHeading,
        );
        const paragraphLower = await blockWithValue(
          'Текст истории',
          referenceParagraph,
        );
        expect((await headingLower.boundingBox())!.y).toBeGreaterThan(
          (await paragraphLower.boundingBox())!.y,
        );
        await headingLower
          .getByRole('button', { name: 'Выше', exact: true })
          .click();
        const headingAfterMove = await blockWithValue(
          'Заголовок истории',
          referenceHeading,
        );
        const paragraphAfterMove = await blockWithValue(
          'Текст истории',
          referenceParagraph,
        );
        expect((await headingAfterMove.boundingBox())!.y).toBeLessThan(
          (await paragraphAfterMove.boundingBox())!.y,
        );
        await headingAfterMove
          .getByRole('button', { name: 'Выше', exact: true })
          .press('Escape');
        await expect(headingMenu).toBeFocused();

        await heading.focus();
        await expect(headingMenu).toBeVisible();
        const tabStops = [
          { label: 'Действия с блоком', value: referenceHeading },
          { label: 'Текст истории', value: referenceParagraph },
          { label: 'Действия с блоком', value: referenceParagraph },
          { label: 'Добавить заголовок', value: '' },
          { label: 'Добавить текст', value: '' },
          { label: 'Добавить изображение', value: '' },
          { label: 'Закончить', value: '' },
        ];
        for (const stop of tabStops) {
          await page.keyboard.press('Tab');
          await expect
            .poll(() =>
              page.evaluate(() => {
                const active = document.activeElement;
                const block = active?.closest('[data-editor-block]');
                const field = block?.querySelector('textarea, input');
                return {
                  label: active?.getAttribute('aria-label') ?? '',
                  value:
                    field instanceof HTMLTextAreaElement ||
                    field instanceof HTMLInputElement
                      ? field.value
                      : '',
                };
              }),
            )
            .toEqual(stop);
        }

        const paragraphField = paragraphAfterMove.getByRole('textbox', {
          name: 'Текст истории',
          exact: true,
        });
        const fieldMetrics = () =>
          paragraphField.evaluate((node) => {
            const style = getComputedStyle(node);
            const box = node.getBoundingClientRect();
            return {
              fontSize: style.fontSize,
              fontWeight: style.fontWeight,
              lineHeight: style.lineHeight,
              letterSpacing: style.letterSpacing,
              height: box.height,
              scrollHeight: node.scrollHeight,
              value: node instanceof HTMLTextAreaElement ? node.value : '',
            };
          });
        const beforeBlur = await fieldMetrics();
        await paragraphField.focus();
        await paragraphField.blur();
        await expect(paragraphField).not.toBeFocused();
        expect(await fieldMetrics()).toEqual(beforeBlur);

        await capture('story-heading-paragraph');

        await page.setViewportSize({ width: 390, height: 520 });
        await toolbar.scrollIntoViewIfNeeded();
        await expect(
          page.getByRole('button', { name: 'Закончить', exact: true }),
        ).toBeVisible();
        await page.setViewportSize({ width: 390, height: 874 });

        let arrived!: () => void;
        const storyGate = new Promise<void>((resolve) => {
          releaseStory = resolve;
        });
        const storyArrived = new Promise<void>((resolve) => {
          arrived = resolve;
        });
        const uploads: ReturnType<typeof uploadIdentity>[] = [];
        const saves: Array<{
          expectedVersion: number;
          blocks: { type: string; text?: string; mediaAssetId?: string }[];
        }> = [];
        await page.route(`**/api/author/works/${id}/images`, async (route) => {
          if (workUpload(route.request(), id)) {
            uploads.push(uploadIdentity(route.request()));
            arrived();
            await storyGate;
          }
          await route.continue();
        });
        await page.route(`**/api/products/${id}/creation`, async (route) => {
          if (route.request().method() === 'PUT')
            saves.push(route.request().postDataJSON());
          await route.continue();
        });
        await page
          .getByRole('button', { name: 'Добавить изображение', exact: true })
          .click();
        const chooserDialog = page.getByRole('dialog', {
          name: 'Добавить фото в историю',
        });
        await expect(chooserDialog).toBeVisible();
        const storyPicker = page.waitForEvent('filechooser');
        await chooserDialog
          .getByRole('button', { name: 'Загрузить новое фото', exact: true })
          .click();
        await (
          await storyPicker
        ).setFiles('e2e/fixtures/portfolio-photo-1.png');
        await expect(
          page.getByText('Настроить фото', { exact: true }),
        ).toBeVisible();
        const uploadResult = page.waitForResponse((response) =>
          workUpload(response.request(), id),
        );
        await page.getByRole('button', { name: 'Готово', exact: true }).click();
        await storyArrived;
        const beforeUpload = await read();
        const writesBefore = saves.length;
        expect(uploads).toHaveLength(1);
        expect(uploads[0].key).toBeTruthy();
        expect(uploads[0]).toMatchObject({
          kind: 'STORY_PHOTO',
          expectedVersion: beforeUpload.contentVersion,
        });
        const typing = page
          .getByRole('textbox', { name: 'Текст истории', exact: true })
          .first();
        await expect(typing).toBeEditable();
        await typing.fill('Текст во время загрузки');
        await expect(typing).toBeFocused();
        await expect(
          page.getByRole('button', { name: 'Добавить текст', exact: true }),
        ).toBeDisabled();
        expect(saves).toHaveLength(writesBefore);
        expect((await read()).contentVersion).toBe(beforeUpload.contentVersion);
        releaseStory();
        expect((await uploadResult).ok()).toBe(true);
        await expect(typing).toHaveValue('Текст во время загрузки');
        await expect(typing).toBeFocused();
        const imageBlock = page.locator('[data-editor-block="image"]');
        await expect(imageBlock).toBeVisible({ timeout: 20_000 });
        // DEC-151: text typed during held upload must survive the real next CAS,
        // while no overlapping PUT may use the older content version.
        await expect
          .poll(async () =>
            (await read()).storyBlocks.some(
              (block) =>
                block.type === 'PARAGRAPH' &&
                block.text === 'Текст во время загрузки',
            ),
          )
          .toBe(true);
        const afterUpload = await read();
        expect(afterUpload.storyImages).toHaveLength(
          beforeUpload.storyImages.length + 1,
        );
        expect(saves).toHaveLength(writesBefore + 1);
        expect(saves[writesBefore]).toMatchObject({
          expectedVersion: beforeUpload.contentVersion + 1,
        });
        expect(afterUpload.contentVersion).toBe(
          beforeUpload.contentVersion + 2,
        );
        const uploadedAsset = afterUpload.storyImages.at(-1)!;
        expect(
          afterUpload.storyBlocks.some(
            (block) =>
              block.type === 'IMAGE' && block.mediaAssetId === uploadedAsset.id,
          ),
        ).toBe(true);
        expect(
          saves[writesBefore].blocks.some(
            (block) =>
              block.type === 'PARAGRAPH' &&
              block.text === 'Текст во время загрузки',
          ),
        ).toBe(true);
        await imageBlock
          .getByRole('button', {
            name: 'Выбрать изображение истории',
            exact: true,
          })
          .click();
        const imageMenu = imageBlock.getByRole('button', {
          name: 'Действия с изображением',
          exact: true,
        });
        await expect(imageMenu).toBeVisible();
        const imageMenuBox = (await imageMenu.boundingBox())!;
        expect(imageMenuBox.width).toBeCloseTo(44, 0);
        expect(imageMenuBox.height).toBeCloseTo(44, 0);
        await imageMenu.click();
        const description = page.getByRole('textbox', {
          name: 'Описание фото',
          exact: true,
        });
        await expect(description).toBeVisible();
        const descriptionBox = (await description.boundingBox())!;
        await page.mouse.click(
          descriptionBox.x + descriptionBox.width / 2,
          descriptionBox.y + Math.min(12, descriptionBox.height / 2),
        );
        await expect(description).toBeFocused();
        await description.pressSequentially('Описание кадра');
        await expect(description).toHaveValue('Описание кадра');
        await expect(headingMenu).toHaveCount(0);
        await expect(imageMenu).toHaveAttribute('aria-expanded', 'true');
        await expect
          .poll(async () =>
            (await read()).storyBlocks.some(
              (block) =>
                block.type === 'IMAGE' &&
                block.mediaAssetId === uploadedAsset.id &&
                block.altText === 'Описание кадра',
            ),
          )
          .toBe(true);
      } finally {
        releaseStory();
      }
    },
    { hasTouch: true },
  );
});

test('DEC-151 retains live story typing under a failed photo upload and its same-key retry', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  await withCurrentWorkDraft(browser, async ({ page, id, userId, read }) => {
    await page.goto('/cabinet');
    await page.locator(`a[href="/products/${id}"]`).click();
    await page
      .getByRole('button', { name: '2. Изображения', exact: true })
      .click();
    await uploadPortfolioPhotos(page, id, 1);
    await page.getByRole('button', { name: 'Продолжить', exact: true }).click();
    const paragraph = page.getByRole('textbox', {
      name: 'Текст истории',
      exact: true,
    });
    await paragraph.fill('Текст до загрузки');
    await expect
      .poll(async () =>
        (await read()).storyBlocks.map((block) =>
          block.type === 'PARAGRAPH' ? block.text : null,
        ),
      )
      .toEqual(['Текст до загрузки']);
    const baseline = await read();
    const uploads: ReturnType<typeof uploadIdentity>[] = [];
    const writes: Array<{
      expectedVersion: number;
      blocks: { type: string; text?: string; mediaAssetId?: string }[];
    }> = [];
    let firstArrived!: () => void;
    let retryArrived!: () => void;
    let releaseFirst!: () => void;
    let releaseRetry!: () => void;
    const firstStarted = new Promise<void>((resolve) => {
      firstArrived = resolve;
    });
    const retryStarted = new Promise<void>((resolve) => {
      retryArrived = resolve;
    });
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const retryGate = new Promise<void>((resolve) => {
      releaseRetry = resolve;
    });
    await page.route(`**/api/author/works/${id}/images`, async (route) => {
      if (!workUpload(route.request(), id)) return route.continue();
      uploads.push(uploadIdentity(route.request()));
      if (uploads.length === 1) {
        firstArrived();
        await firstGate;
        return route.fulfill({
          status: 503,
          json: { statusCode: 503, message: 'Fixture interrupted upload' },
        });
      }
      retryArrived();
      await retryGate;
      return route.continue();
    });
    await page.route(`**/api/products/${id}/creation`, async (route) => {
      if (route.request().method() === 'PUT')
        writes.push(route.request().postDataJSON());
      await route.continue();
    });
    try {
      await page
        .getByRole('button', { name: 'Добавить изображение', exact: true })
        .click();
      const picker = page.waitForEvent('filechooser');
      await page
        .getByRole('dialog', { name: 'Добавить фото в историю' })
        .getByRole('button', { name: 'Загрузить новое фото', exact: true })
        .click();
      await (await picker).setFiles('e2e/fixtures/portfolio-photo-2.png');
      await expect(
        page.getByText('Настроить фото', { exact: true }),
      ).toBeVisible();
      const failed = page.waitForResponse(
        (response) =>
          workUpload(response.request(), id) && response.status() === 503,
      );
      await page.getByRole('button', { name: 'Готово', exact: true }).click();
      await firstStarted;
      expect(uploads[0]).toMatchObject({
        kind: 'STORY_PHOTO',
        expectedVersion: baseline.contentVersion,
      });
      expect(uploads[0].key).toBeTruthy();
      const beforeLocal = 'Текст во время первой загрузки';
      // DEC-151's intentionally unchanged promise; the old busy lock makes this red.
      await expect(paragraph).toBeEditable();
      await paragraph.fill(beforeLocal);
      await expect(paragraph).toBeFocused();
      await expect(
        page.getByRole('button', { name: 'Добавить текст', exact: true }),
      ).toBeDisabled();
      await expect(
        page.getByRole('button', { name: 'Добавить изображение', exact: true }),
      ).toBeDisabled();
      await expect(
        page.getByRole('button', { name: 'Назад к изображениям', exact: true }),
      ).toBeDisabled();
      const snapshot = () =>
        page.evaluate(
          ({ account, work }) => {
            const key = Object.keys(localStorage).find((key) =>
              key.endsWith(`${account}:product-story:${work}`),
            );
            return key ? JSON.parse(localStorage.getItem(key)!) : null;
          },
          { account: userId, work: id },
        );
      await expect
        .poll(snapshot)
        .toMatchObject({
          base: `${id}:${baseline.contentVersion}`,
          values: { blocks: [{ type: 'PARAGRAPH', text: beforeLocal }] },
        });
      const currentUrl = page.url();
      expect(
        await page.evaluate(() =>
          window.dispatchEvent(new Event('beforeunload', { cancelable: true })),
        ),
      ).toBe(false);
      await page.evaluate(() => history.back());
      await expect(page).toHaveURL(currentUrl);
      await expect(paragraph).toHaveValue(beforeLocal);
      expect(writes).toHaveLength(0);
      expect((await read()).contentVersion).toBe(baseline.contentVersion);
      releaseFirst();
      await failed;
      const retry = page.getByRole('button', {
        name: 'Повторить загрузку фото',
        exact: true,
      });
      await expect(retry).toBeEnabled();
      await expect(paragraph).toHaveValue(beforeLocal);
      expect(writes).toHaveLength(0);
      expect((await read()).contentVersion).toBe(baseline.contentVersion);
      const succeeded = page.waitForResponse(
        (response) => workUpload(response.request(), id) && response.ok(),
      );
      await retry.click();
      await retryStarted;
      expect(uploads).toEqual([uploads[0], uploads[0]]);
      const afterLocal = 'Текст во время повторной загрузки';
      await expect(paragraph).toBeEditable();
      await paragraph.fill(afterLocal);
      await expect(paragraph).toBeFocused();
      await expect
        .poll(snapshot)
        .toMatchObject({
          base: `${id}:${baseline.contentVersion}`,
          values: { blocks: [{ type: 'PARAGRAPH', text: afterLocal }] },
        });
      expect(writes).toHaveLength(0);
      releaseRetry();
      expect((await succeeded).ok()).toBe(true);
      await expect(paragraph).toHaveValue(afterLocal);
      await expect(paragraph).toBeFocused();
      await expect
        .poll(async () =>
          (await read()).storyBlocks.some(
            (block) => block.type === 'PARAGRAPH' && block.text === afterLocal,
          ),
        )
        .toBe(true);
      const final = await read();
      expect(final.contentVersion).toBe(baseline.contentVersion + 2);
      expect(final.images.map(({ id }) => id)).toEqual(
        baseline.images.map(({ id }) => id),
      );
      expect(final.storyImages).toHaveLength(1);
      expect(
        final.storyBlocks.map((block) =>
          block.type === 'IMAGE' ? block.mediaAssetId : block.text,
        ),
      ).toEqual([afterLocal, final.storyImages[0].id]);
      expect(writes).toHaveLength(1);
      expect(writes[0]).toMatchObject({
        expectedVersion: baseline.contentVersion + 1,
        blocks: [
          { type: 'PARAGRAPH', text: afterLocal },
          { type: 'IMAGE', mediaAssetId: final.storyImages[0].id },
        ],
      });
      await expect.poll(snapshot).toBeNull();
      await expect(
        page.getByRole('img', { name: 'Фото истории работы', exact: true }),
      ).toBeVisible();
      const { buyer } = await createBuyerFixture();
      const foreign = await authenticatedPage(browser, buyer);
      try {
        const me = await foreign.context.request.get(
          `${e2eApiBaseURL}/api/auth/me`,
        );
        expect(me.ok()).toBe(true);
        const binding = me.headers()['x-bidplace-session'];
        expect(binding).toBeTruthy();
        const denied = await foreign.context.request.get(
          `${e2eApiBaseURL}/api/images/${final.storyImages[0].id}`,
          { headers: { 'x-bidplace-session': binding! } },
        );
        expect(denied.status()).toBe(404);
      } finally {
        await foreign.context.close();
      }
    } finally {
      releaseFirst();
      releaseRetry();
    }
  });
});
