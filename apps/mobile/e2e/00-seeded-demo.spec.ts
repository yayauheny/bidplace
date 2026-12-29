import { expect, test } from '@playwright/test';
import { portfolioWorksResponseSchema } from '@bidplace/contracts';
import { createAuctionFixture } from './support/e2e-fixtures';
import { e2eApiBaseURL } from './support/e2e-env';

test('approved synthetic author and work expose their published media to a guest; no demo seed is required', async ({
  page,
  request,
}) => {
  const { sellerProfile, product } = await createAuctionFixture();
  const api = e2eApiBaseURL + '/api';
  const author = await request.get(api + '/authors/' + sellerProfile.slug);
  expect(author.ok()).toBe(true);
  const response = (await author.json()) as {
    author: { slug: string; profilePhotoUrl: string };
  };
  expect(response.author.slug).toBe(sellerProfile.slug);
  const avatar = await request.get(
    new URL(response.author.profilePhotoUrl, e2eApiBaseURL).toString(),
  );
  expect(avatar.status()).toBe(200);
  expect(avatar.headers()['content-type']).toMatch(/^image\//);
  const result = await request.get(
    api + '/works?q=' + encodeURIComponent(product.title),
  );
  expect(result.ok()).toBe(true);
  const card = portfolioWorksResponseSchema
    .parse(await result.json())
    .works.find((item) => item.work.publicId === product.publicId);
  expect(card?.work.title).toBe(product.title);
  const image = await request.get(
    new URL(card!.work.images[0].previewUrl, e2eApiBaseURL).toString(),
  );
  expect(image.status()).toBe(200);
  expect(image.headers()['content-type']).toMatch(/^image\//);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/product/' + product.publicId);
  await expect(page.getByText(product.title).first()).toBeVisible();
  await page.goto('/seller/' + sellerProfile.slug);
  await expect(page.getByRole('tab', { name: /Работы/ })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Об авторе/ })).toBeVisible();
});
