import { randomUUID } from 'expo-crypto';
import { z } from 'zod';
import { formDraftKey } from '../../lib/local-form-draft';

// A create operation belongs to this tab, not a global account-wide key.
// This also retains its request identity after an uncertain HTTP response/reload.
export function readOrCreateWorkIntent(
  accountId: string | null,
  generate = () => randomUUID(),
): string {
  if (!accountId || typeof window === 'undefined') return generate();
  const key = formDraftKey(accountId, 'product-create-id');
  try {
    const parsed = z
      .string()
      .uuid()
      .safeParse(window.sessionStorage.getItem(key));
    if (parsed.success) return parsed.data;
    const id = generate();
    window.sessionStorage.setItem(key, id);
    return id;
  } catch {
    return generate();
  }
}
export function clearWorkIntent(
  accountId: string | null,
  confirmedId?: string,
) {
  if (!accountId || typeof window === 'undefined') return;
  try {
    const key = formDraftKey(accountId, 'product-create-id');
    if (!confirmedId || window.sessionStorage.getItem(key) === confirmedId)
      window.sessionStorage.removeItem(key);
  } catch {
    /* Storage is best-effort; the server still rejects modified replay. */
  }
}
