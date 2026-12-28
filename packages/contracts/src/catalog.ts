import { z } from 'zod';
export const countryOptionSchema = z
  .object({
    code: z.string().regex(/^[A-Z]{2}$/),
    name: z.string().trim().min(1),
  })
  .strict();
export const countryListResponseSchema = z
  .object({ countries: z.array(countryOptionSchema) })
  .strict();
