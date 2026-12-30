import { useEffect, useId, useRef, useState } from 'react';
import { useIsFocused, useNavigation } from 'expo-router';
import {
  StackActions,
  type NavigationAction,
  usePreventRemove,
} from 'expo-router/build/react-navigation/core';
import {
  clearBrowserHistoryGuard,
  hasBrowserHistory,
  publishBrowserHistoryGuard,
} from '../../lib/browser-history-guard';

type Leave =
  | { type: 'navigation'; action: NavigationAction }
  | { type: 'browser'; resume: () => void };

/** A failed save stays on the editor, including Expo web's direct history reset. */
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
  const focused = useIsFocused();
  const historyId = useId();
  const pending = useRef<Leave | null>(null);
  const [leaving, setLeaving] = useState(false);
  const leave = (action: NavigationAction) => {
    pending.current = { type: 'navigation', action };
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
  const live = useRef({ dirty, busy, focused, leaving, saveBeforeLeave });
  live.current = { dirty, busy, focused, leaving, saveBeforeLeave };
  useEffect(() => {
    if (!hasBrowserHistory() || !focused) return;
    let active = true;
    let browserSaveInProgress = false;
    publishBrowserHistoryGuard('work', {
      id: historyId,
      intercept() {
        const current = live.current;
        if (!current.focused) return null;
        if (browserSaveInProgress || pending.current?.type === 'browser')
          return { preservePendingResume: true };
        if (current.leaving || (!current.dirty && !current.busy)) return null;
        if (current.busy) return {};
        return {
          onRestored(resume) {
            if (
              !active ||
              !live.current.focused ||
              live.current.busy ||
              live.current.leaving
            )
              return;
            browserSaveInProgress = true;
            void live.current.saveBeforeLeave().then(
              (saved) => {
                browserSaveInProgress = false;
                if (!saved || !active || !live.current.focused) return;
                pending.current = { type: 'browser', resume };
                setLeaving(true);
              },
              () => {
                browserSaveInProgress = false;
              },
            );
          },
        };
      },
    });
    return () => {
      active = false;
      clearBrowserHistoryGuard('work', historyId);
    };
  }, [focused, historyId]);
  useEffect(() => {
    // Wait for the write lock; then dispatch the exact stack action while
    // the guard is disarmed. Do not enqueue an imperative router call that
    // could run later, after the dirty guard has been restored.
    if (!leaving || busy || !pending.current) return;
    const action = pending.current;
    pending.current = null;
    if (action.type === 'browser') {
      if (!dirty) action.resume();
    } else {
      navigation.dispatch(action.action);
    }
    setLeaving(false);
  }, [leaving, busy, dirty, navigation]);
  useEffect(() => {
    if (!hasBrowserHistory() || (!dirty && !busy)) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirty, busy]);
  return { replace };
}
