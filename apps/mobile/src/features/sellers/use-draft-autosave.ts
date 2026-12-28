import { useEffect, useRef, useState } from 'react';

const AUTOSAVE_IDLE_MS = 1000;

/** Schedule one existing CAS save after edits settle. Never loop on a refusal;
 * the owner retains dirty input, provides retry, and owns its session/write lock. */
export function useDraftAutosave({
  dirty,
  enabled,
  snapshot,
  save,
}: {
  dirty: boolean;
  enabled: boolean;
  snapshot: string | null;
  save: () => Promise<boolean>;
}) {
  const current = useRef({ enabled, snapshot, save });
  current.current = { enabled, snapshot, save };
  const lastAttempt = useRef<string | null>(null);
  const mounted = useRef(false);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!dirty) lastAttempt.current = null;
    if (
      !dirty ||
      !enabled ||
      snapshot === null ||
      lastAttempt.current === snapshot
    )
      return;
    const timer = setTimeout(() => {
      if (
        !mounted.current ||
        !current.current.enabled ||
        current.current.snapshot !== snapshot
      )
        return;
      lastAttempt.current = snapshot;
      setStatus('saving');
      void current.current.save().then(
        (saved) => {
          if (mounted.current) setStatus(saved ? 'saved' : 'idle');
        },
        () => {
          if (mounted.current) setStatus('idle');
        },
      );
    }, AUTOSAVE_IDLE_MS);
    return () => clearTimeout(timer);
  }, [dirty, enabled, snapshot]);
  return status === 'saving'
    ? 'Сохраняем черновик…'
    : !dirty && status === 'saved'
      ? 'Черновик сохранён'
      : null;
}
