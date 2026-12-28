import { z } from 'zod';
import {
  productWriteRequestSchema,
  type Product,
  type ProductWriteRequest,
} from '@bidplace/contracts';

export const productDraftFieldsSchema = z
  .object({
    categoryId: z.string(),
    title: z.string(),
    story: z.string(),
    technique: z.string(),
    materials: z.string(),
    dimensions: z.string(),
    year: z.string(),
    uniqueness: z.string(),
    condition: z.string(),
    provenance: z.string(),
    deliveryInfo: z.string(),
  })
  .strict();
export const productDraftFormSchema = productDraftFieldsSchema.extend({
  year: z
    .string()
    .refine(
      (value) =>
        !value.trim() ||
        (Number.isInteger(Number(value)) &&
          Number(value) >= 0 &&
          Number(value) <= 9999),
      'Введите год числом от 0 до 9999',
    ),
});
export type ProductDraftFormValues = z.infer<typeof productDraftFormSchema>;
export const emptyProductDraftFormValues: ProductDraftFormValues = {
  categoryId: '',
  title: '',
  story: '',
  technique: '',
  materials: '',
  dimensions: '',
  year: '',
  uniqueness: '',
  condition: '',
  provenance: '',
  deliveryInfo: '',
};
export const productDraftFieldOrder = Object.keys(
  emptyProductDraftFormValues,
) as Array<keyof ProductDraftFormValues>;

export function productToDraftFormValues(
  product: Product,
): ProductDraftFormValues {
  return {
    categoryId: product.categoryId ?? '',
    title: product.title ?? '',
    story: product.story ?? '',
    technique: product.technique ?? '',
    materials: product.materials ?? '',
    dimensions: product.dimensions ?? '',
    year: product.year?.toString() ?? '',
    uniqueness: product.uniqueness ?? '',
    condition: product.condition ?? '',
    provenance: product.provenance ?? '',
    deliveryInfo: product.deliveryInfo ?? '',
  };
}
export function productDraftToWriteRequest(
  values: ProductDraftFormValues,
): ProductWriteRequest {
  const parsed = productDraftFormSchema.parse(values);
  return productWriteRequestSchema.parse({
    ...Object.fromEntries(
      Object.entries(parsed).map(([field, value]) => [
        field,
        value.trim() || null,
      ]),
    ),
    year: parsed.year.trim() ? Number(parsed.year) : null,
  });
}
export function productDraftRequiredErrors(values: ProductDraftFormValues) {
  return {
    categoryId: values.categoryId.trim() ? undefined : 'Выберите категорию',
    title: values.title.trim() ? undefined : 'Введите название',
  };
}
