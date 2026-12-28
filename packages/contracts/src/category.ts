import { z } from 'zod';
import { slugSchema, uuidSchema } from './primitives';

export const categorySchema = z
  .object({
    id: uuidSchema,
    slug: slugSchema,
    name: z.string().trim().min(1),
    active: z.boolean(),
  })
  .strict();
export type Category = z.infer<typeof categorySchema>;
