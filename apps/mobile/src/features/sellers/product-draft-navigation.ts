import { useEffect, useRef, useState } from 'react';
import { useNavigation } from 'expo-router';
import { usePreventRemove } from 'expo-router/build/react-navigation/core';

/** Retain the existing Expo navigation guard: failed saves stay on the editor. */
export function useProductDraftNavigationGuard({
  dirty,
  busy,
  saveBeforeLeave,
}: {
  dirty: boolean;
  busy: boolean;
  saveBeforeLeave: () => Promise<boolean>;
}) {
  const navigation = useNavigation();
  const pending = useRef<(() => void) | null>(null);
  const [leaving, setLeaving] = useState(false);
  const leave = (action: () => void) => {
    pending.current = action;
    setLeaving(true);
  };
  usePreventRemove(!leaving && (dirty || busy), ({ data }) => {
    if (busy) return;
    void saveBeforeLeave().then((saved) => {
      if (saved) leave(() => navigation.dispatch(data.action));
    });
  });
  useEffect(() => {
    if (!leaving || !pending.current) return;
    const action = pending.current;
    pending.current = null;
    action();
    setLeaving(false);
  }, [leaving]);
  useEffect(() => {
    if (typeof window === 'undefined' || (!dirty && !busy)) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirty, busy]);
  return { leave };
}
