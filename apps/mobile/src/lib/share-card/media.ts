import { mediaUrlSchema } from '@bidplace/contracts';
import { getApiUrl } from '../environment';

const imagePath =
  /^\/api\/images\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadCover(
  path: string,
  access: 'public' | ((id: string) => Promise<Blob>),
): Promise<Blob> {
  if (typeof access === 'function') {
    const id = retainedCoverId(path);
    if (!id) throw new Error('Обложка недоступна для экспорта.');
    const blob = await access(id);
    if (
      !blob.size ||
      !['image/jpeg', 'image/webp', 'image/png'].includes(blob.type)
    )
      throw new Error('Некорректная обложка.');
    return blob;
  }
  if (!mediaUrlSchema.safeParse(path).success)
    throw new Error('Обложка недоступна для экспорта.');
  const response = await fetch(new URL(path, getApiUrl()).toString(), {
    credentials: 'omit',
    mode: 'cors',
    redirect: 'error',
  });
  if (!response.ok) throw new Error('Не удалось загрузить обложку.');
  const type = response.headers
    .get('Content-Type')
    ?.split(';')[0]
    ?.trim()
    .toLowerCase();
  if (!type || !['image/jpeg', 'image/png', 'image/webp'].includes(type)) {
    throw new Error('Неподдерживаемый формат обложки.');
  }
  const blob = await response.blob();
  if (!blob.size) throw new Error('Обложка пуста.');
  return blob;
}

export function retainedCoverId(path: string | null) {
  return path && imagePath.test(path)
    ? path.slice('/api/images/'.length)
    : null;
}
