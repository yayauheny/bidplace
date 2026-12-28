import { describe, expect, it } from 'vitest';

import {
  canOpenProductWizardStep,
  clampProductWizardStep,
  createProductWizardDraft,
  createProductWizardHref,
  highestOpenableProductWizardStep,
  parseProductWizardStepParam,
  productWizardStep,
  productWizardStepOneIncompleteMessage,
  resolveProductWizardStep,
} from './product-draft-wizard';

const noProduct = createProductWizardDraft(null);
const productWithoutImages = createProductWizardDraft({ images: [] });
const productWithImages = createProductWizardDraft({
  images: [{ id: 'image-1' }],
});

describe('product draft wizard accessibility', () => {
  it('opens only step 1 before a draft product exists', () => {
    expect(canOpenProductWizardStep(productWizardStep.about, noProduct)).toBe(
      true,
    );
    expect(canOpenProductWizardStep(productWizardStep.images, noProduct)).toBe(
      false,
    );
    expect(canOpenProductWizardStep(productWizardStep.story, noProduct)).toBe(
      false,
    );
    expect(canOpenProductWizardStep(productWizardStep.review, noProduct)).toBe(
      false,
    );
    expect(highestOpenableProductWizardStep(noProduct)).toBe(
      productWizardStep.about,
    );
    expect(resolveProductWizardStep(productWizardStep.review, noProduct)).toBe(
      productWizardStep.about,
    );
  });

  it('opens steps 1 and 2 when a draft exists without images', () => {
    expect(
      canOpenProductWizardStep(productWizardStep.images, productWithoutImages),
    ).toBe(true);
    expect(
      canOpenProductWizardStep(productWizardStep.story, productWithoutImages),
    ).toBe(false);
    expect(
      canOpenProductWizardStep(productWizardStep.review, productWithoutImages),
    ).toBe(false);
    expect(highestOpenableProductWizardStep(productWithoutImages)).toBe(
      productWizardStep.images,
    );
    expect(
      resolveProductWizardStep(productWizardStep.review, productWithoutImages),
    ).toBe(productWizardStep.images);
    expect(
      resolveProductWizardStep(productWizardStep.story, productWithoutImages),
    ).toBe(productWizardStep.images);
  });

  it('opens every step after a saved image, while an unfinished upload blocks later steps', () => {
    expect(
      resolveProductWizardStep(productWizardStep.about, productWithImages),
    ).toBe(productWizardStep.about);
    expect(highestOpenableProductWizardStep(productWithImages)).toBe(
      productWizardStep.review,
    );
    expect(
      resolveProductWizardStep(productWizardStep.review, productWithImages),
    ).toBe(productWizardStep.review);
    for (const step of [
      productWizardStep.images,
      productWizardStep.story,
      productWizardStep.review,
    ]) {
      expect(canOpenProductWizardStep(step, productWithImages)).toBe(true);
    }
    expect(
      canOpenProductWizardStep(
        productWizardStep.story,
        productWithImages,
        true,
      ),
    ).toBe(false);
    expect(
      canOpenProductWizardStep(
        productWizardStep.review,
        productWithImages,
        true,
      ),
    ).toBe(false);
  });

  it('parses URL step params without treating them as already resolved', () => {
    expect(parseProductWizardStepParam(undefined)).toBe(
      productWizardStep.about,
    );
    expect(parseProductWizardStepParam('3')).toBe(productWizardStep.story);
    expect(parseProductWizardStepParam('0')).toBe(0);
    expect(parseProductWizardStepParam('99')).toBe(99);
    expect(parseProductWizardStepParam(['4'])).toBe(productWizardStep.review);
    expect(parseProductWizardStepParam('not-a-number')).toBe(
      productWizardStep.about,
    );
    expect(parseProductWizardStepParam(2.5)).toBe(productWizardStep.about);
  });

  it('clamps non-integer and out-of-range steps before opening them', () => {
    expect(clampProductWizardStep(2.5)).toBe(productWizardStep.about);
    expect(clampProductWizardStep(99)).toBe(productWizardStep.review);
    expect(clampProductWizardStep(0)).toBe(productWizardStep.about);
    expect(resolveProductWizardStep(99, productWithImages)).toBe(
      productWizardStep.review,
    );
    expect(resolveProductWizardStep(99, productWithoutImages)).toBe(
      productWizardStep.images,
    );
  });

  it('builds the creation-flow product href without inventing extra params', () => {
    expect(
      createProductWizardHref('abc123xyz', productWizardStep.review),
    ).toEqual({
      pathname: '/(seller)/products/[id]',
      params: {
        id: 'abc123xyz',
        flow: 'creation',
        step: '4',
      },
    });
  });

  it('keeps the form-level incomplete message distinct from field errors', () => {
    expect(productWizardStepOneIncompleteMessage).toBe(
      'Проверьте обязательные поля',
    );
    expect(productWizardStepOneIncompleteMessage).not.toBe('Введите название');
  });
});
