import { useEffect, useRef, useState } from 'react';
import { useNavigation } from 'expo-router';
import {
  StackActions,
  type NavigationAction,
  usePreventRemove,
} from 'expo-router/build/react-navigation/core';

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
  const pending = useRef<NavigationAction | null>(null);
  const [leaving, setLeaving] = useState(false);
  const leave = (action: NavigationAction) => {
    pending.current = action;
    setLeaving(true);
  };
  const replace = (screen: 'cabinet' | 'products/[id]', params?: object) =>
    leave(StackActions.replace(screen, params));
  usePreventRemove(busy || (!leaving && dirty), ({ data }) => {
    if (busy) return;
    void saveBeforeLeave().then((saved) => {
      if (saved) leave(data.action);
    });
  });
  useEffect(() => {
    // Wait for the write lock; then dispatch the exact stack action while
    // the guard is disarmed. Do not enqueue an imperative router call that
    // could run later, after the dirty guard has been restored.
    if (!leaving || busy || !pending.current) return;
    const action = pending.current;
    pending.current = null;
    navigation.dispatch(action);
    setLeaving(false);
  }, [leaving, busy, navigation]);
  useEffect(() => {
    if (typeof window === 'undefined' || (!dirty && !busy)) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirty, busy]);
  return { replace };
}
