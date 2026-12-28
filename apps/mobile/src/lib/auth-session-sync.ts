const SESSION_CHANGE = 'bidplace:session-change';

// A storage notification carries no identity, credential or session marker.
export function announceSessionChange(): void {
  if (typeof document === 'undefined') return;
  try {
    window.localStorage.setItem(SESSION_CHANGE, `${Date.now()}:${Math.random()}`);
  } catch {
    // Storage can be unavailable in private mode; focus revalidates the cookie too.
  }
}

export function observeSessionChanges(notify: (changed: boolean) => void): () => void {
  if (typeof document === 'undefined') return () => undefined;
  const storage = (event: StorageEvent) => {
    if (event.key === SESSION_CHANGE) notify(true);
  };
  const focus = () => notify(false);
  const visible = () => { if (document.visibilityState === 'visible') focus(); };
  window.addEventListener('storage', storage);
  window.addEventListener('focus', focus);
  document.addEventListener('visibilitychange', visible);
  return () => {
    window.removeEventListener('storage', storage);
    window.removeEventListener('focus', focus);
    document.removeEventListener('visibilitychange', visible);
  };
}
