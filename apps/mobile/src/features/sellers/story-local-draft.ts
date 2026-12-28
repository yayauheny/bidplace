import { z } from 'zod';
import type { StoryBlock, StoryWriteRequest } from '@bidplace/contracts';

export type EditableStoryBlock = StoryWriteRequest['blocks'][number] & {
  key: string;
};
const localBlock = z.discriminatedUnion('type', [
  z.object({
    key: z.string(),
    id: z.string().optional(),
    type: z.enum(['HEADING', 'PARAGRAPH']),
    text: z.string(),
  }),
  z.object({
    key: z.string(),
    id: z.string().optional(),
    type: z.literal('IMAGE'),
    mediaAssetId: z.string(),
    altText: z.string().nullable().optional(),
  }),
]);
// No blobs, source URLs, or secrets in browser storage.
export const storyDraftFieldsSchema = z
  .object({ blocks: z.array(localBlock) })
  .strict();
export function editableStoryBlocks(
  blocks: readonly StoryBlock[],
): EditableStoryBlock[] {
  return blocks.map((block) =>
    block.type === 'IMAGE'
      ? {
          key: block.id,
          id: block.id,
          type: block.type,
          mediaAssetId: block.mediaAssetId,
          altText: block.altText,
        }
      : { key: block.id, id: block.id, type: block.type, text: block.text },
  );
}
export function writeBlocks(
  blocks: readonly EditableStoryBlock[],
): StoryWriteRequest['blocks'] {
  return blocks.flatMap<StoryWriteRequest['blocks'][number]>((block) => {
    const identity = block.id ? { id: block.id } : {};
    if (block.type === 'IMAGE')
      return [
        {
          ...identity,
          type: block.type,
          mediaAssetId: block.mediaAssetId,
          altText: block.altText?.trim() || null,
        },
      ];
    const text = block.text.trim();
    return text ? [{ ...identity, type: block.type, text }] : [];
  });
}
