import { describe, expect, it } from 'vitest';
import {
  emptyProductDraftFormValues,
  productDraftFormSchema,
  productDraftToWriteRequest,
  productDraftRequiredErrors,
} from '../../../../src/features/sellers/product-draft-form';
describe('current work draft', () => {
  it('accepts incomplete drafts but validates year', () => {
    expect(
      productDraftFormSchema.safeParse(emptyProductDraftFormValues).success,
    ).toBe(true);
    expect(
      productDraftFormSchema.safeParse({
        ...emptyProductDraftFormValues,
        year: '10000',
      }).success,
    ).toBe(false);
    expect(productDraftRequiredErrors(emptyProductDraftFormValues)).toEqual({
      categoryId: 'Выберите категорию',
      title: 'Введите название',
    });
  });
  it('serializes free text and actual category only, no taxonomy proposals', () => {
    expect(
      productDraftToWriteRequest({
        ...emptyProductDraftFormValues,
        title: ' Sample ',
        categoryId: '81111111-1111-4111-8111-111111111111',
        materials: ' Холст ',
        technique: 'Масло',
        year: '2024',
      }),
    ).toEqual({
      title: 'Sample',
      categoryId: '81111111-1111-4111-8111-111111111111',
      materials: 'Холст',
      technique: 'Масло',
      year: 2024,
      story: null,
      dimensions: null,
      uniqueness: null,
      condition: null,
      provenance: null,
      deliveryInfo: null,
    });
  });
});
