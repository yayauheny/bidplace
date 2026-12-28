import { useEffect, useRef, useState } from 'react';
import { useApiClient } from '../../providers/api-provider';
import { localPhotoBlob } from './photo-edit';

// Private assets are loaded through the authenticated transport. Their local
// URLs/files live only as long as this exact session and asset are displayed.
export function usePrivateImage(
  assetId: string | null | undefined,
  authEpoch: number,
  source = false,
) {
  const api = useApiClient();
  const apiRef = useRef(api);
  apiRef.current = api;
  const [attempt, setAttempt] = useState(0);
  const key = `${authEpoch}:${assetId ?? ''}:${source}:${attempt}`;
  const [view, setView] = useState<{
    key: string;
    uri: string | null;
    failed: boolean;
  }>({ key: '', uri: null, failed: false });
  useEffect(() => {
    if (!assetId) return;
    const controller = new AbortController();
    let dispose: (() => void) | undefined;
    void apiRef.current.images
      .getImage(assetId, { signal: controller.signal, source })
      .then(localPhotoBlob)
      .then(
        (image) => {
          if (controller.signal.aborted) {
            image.dispose();
            return;
          }
          dispose = image.dispose;
          setView({ key, uri: image.uri, failed: false });
        },
        () => {
          if (!controller.signal.aborted)
            setView({ key, uri: null, failed: true });
        },
      );
    return () => {
      controller.abort();
      dispose?.();
    };
  }, [assetId, key, source]);
  return {
    uri: view.key === key ? view.uri : null,
    failed: view.key === key && view.failed,
    retry: () => setAttempt((value) => value + 1),
    fail: () =>
      setView((current) =>
        current.key === key ? { ...current, failed: true } : current,
      ),
  };
}
