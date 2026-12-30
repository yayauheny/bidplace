type Restore = {
  // A repeated traversal blocked by a pending save must not retire that save's replay.
  preservePendingResume?: boolean;
  onRestoring?: () => void;
  onRestored?: (resume: () => void) => void;
};
type BrowserHistoryGuard = {
  id: string;
  intercept: (path: string, delta: number) => Restore | null;
};

const guards: Record<'auth' | 'work', BrowserHistoryGuard | null> = {
  auth: null,
  work: null,
};

export function publishBrowserHistoryGuard(
  owner: keyof typeof guards,
  guard: BrowserHistoryGuard,
) {
  guards[owner] = guard;
}

export function clearBrowserHistoryGuard(
  owner: keyof typeof guards,
  id: string,
) {
  if (guards[owner]?.id === id) guards[owner] = null;
}

// A focused auth overlay owns traversal, even when it elects to allow it.
const currentGuard = () => guards.auth ?? guards.work;

let listening = false;
let currentId: string | null = null;
let currentIndex: number | null = null;
let activeRestore: { id: string; restored: () => void } | null = null;
let traversalTurn = 0;
let nativePush: History['pushState'] | null = null;
let nativeReplace: History['replaceState'] | null = null;

function readId(data: unknown): string | null {
  if (!data || typeof data !== 'object' || !('id' in data)) return null;
  const id = (data as { id?: unknown }).id;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

function historyId(): string | null {
  return readId(window.history.state);
}

function positionFrom(data: unknown): number | null {
  if (!data || typeof data !== 'object' || !('index' in data)) return null;
  const index = (data as { index?: unknown }).index;
  return typeof index === 'number' && Number.isSafeInteger(index) && index >= 0
    ? index
    : null;
}

function withoutHistoryList(data: unknown): Record<string, unknown> {
  if (!data || typeof data !== 'object') return {};
  const next = { ...(data as Record<string, unknown>) };
  delete next.entries;
  return next;
}

function remember(id: string | null, index: number | null) {
  currentId = id;
  currentIndex = index;
}

function locationHref() {
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

const locationListeners = new Set<() => void>();

// pushState and replaceState change the URL without firing popstate.
export function subscribeBrowserLocation(listener: () => void) {
  if (!hasBrowserHistory()) return () => {};
  locationListeners.add(listener);
  window.addEventListener('popstate', listener);
  return () => {
    locationListeners.delete(listener);
    window.removeEventListener('popstate', listener);
  };
}

export function getBrowserLocation() {
  return hasBrowserHistory() ? window.location.href : null;
}

function notifyLocation() {
  for (const listener of locationListeners) listener();
}

function stampCurrent(index: number) {
  if (!nativeReplace) return;
  const current = window.history.state;
  const id = readId(current);
  nativeReplace(
    { ...withoutHistoryList(current), ...(id ? { id } : {}), index },
    '',
    locationHref(),
  );
  remember(id, index);
}

function onPopState(event: PopStateEvent) {
  const landedId = historyId();
  const landedIndex = positionFrom(window.history.state);
  if (activeRestore) {
    const expected = activeRestore;
    activeRestore = null;
    if (landedId === expected.id) {
      remember(landedId, landedIndex ?? currentIndex);
      event.stopImmediatePropagation();
      expected.restored();
      return;
    }
  }
  const from = currentIndex;
  const restoreId = currentId;
  const delta =
    from !== null && landedIndex !== null && restoreId ? from - landedIndex : 0;
  const guard = currentGuard();
  const result =
    delta !== 0 && restoreId && guard
      ? guard.intercept(locationHref(), delta)
      : null;
  const turn = result?.preservePendingResume ? traversalTurn : ++traversalTurn;
  if (!result || !restoreId || !guard) {
    remember(landedId ?? currentId, landedIndex);
    return;
  }
  event.stopImmediatePropagation();
  activeRestore = {
    id: restoreId,
    restored: () => {
      if (currentGuard()?.id !== guard.id || traversalTurn !== turn) return;
      let resumed = false;
      const resume = () => {
        if (
          resumed ||
          traversalTurn !== turn ||
          currentGuard()?.id !== guard.id
        )
          return;
        if (activeRestore?.id === restoreId) {
          // The save may finish while another blocked Back is still returning
          // to this entry. Wait for that restoration before replaying once.
          const restoring = activeRestore;
          const restored = restoring.restored;
          restoring.restored = () => {
            restored();
            resume();
          };
          return;
        }
        if (
          historyId() === restoreId &&
          positionFrom(window.history.state) === from
        ) {
          resumed = true;
          window.history.go(-delta);
        }
      };
      result.onRestored?.(resume);
    },
  };
  window.history.go(delta);
  result.onRestoring?.();
}

export function hasBrowserHistory() {
  return (
    typeof window !== 'undefined' &&
    typeof window.history?.pushState === 'function' &&
    typeof window.history?.replaceState === 'function' &&
    typeof window.history?.go === 'function' &&
    Boolean(window.location) &&
    typeof window.addEventListener === 'function' &&
    typeof window.removeEventListener === 'function'
  );
}

export function ensureBrowserHistoryGuard() {
  if (listening || !hasBrowserHistory()) return;
  listening = true;
  remember(historyId(), positionFrom(window.history.state));
  nativePush = window.history.pushState.bind(window.history);
  nativeReplace = window.history.replaceState.bind(window.history);
  window.history.pushState = (data, unused, url) => {
    let index = positionFrom(window.history.state) ?? currentIndex;
    if (index === null) {
      stampCurrent(0);
      index = 0;
    }
    const next = index + 1;
    const id = readId(data);
    nativePush?.(
      { ...withoutHistoryList(data), ...(id ? { id } : {}), index: next },
      unused,
      url,
    );
    remember(historyId(), next);
    notifyLocation();
  };
  window.history.replaceState = (data, unused, url) => {
    const current = window.history.state;
    const index = positionFrom(current) ?? currentIndex ?? 0;
    const id = readId(data) ?? readId(current);
    nativeReplace?.(
      {
        ...withoutHistoryList(current),
        ...withoutHistoryList(data),
        ...(id ? { id } : {}),
        index,
      },
      unused,
      url,
    );
    remember(id, index);
    notifyLocation();
  };
  window.addEventListener('popstate', onPopState, true);
}

ensureBrowserHistoryGuard();
