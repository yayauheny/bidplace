/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import {
  clearBrowserHistoryGuard,
  hasBrowserHistory,
  ensureBrowserHistoryGuard,
  publishBrowserHistoryGuard,
} from '../../../src/lib/browser-history-guard';

const path = () => window.location.pathname;
const begin = () => {
  window.history.replaceState({ id: 'cabinet' }, '', '/cabinet');
  window.history.pushState({ id: 'draft' }, '', '/products/draft');
  return window.history.length;
};

afterEach(() => {
  clearBrowserHistoryGuard('auth', 'overlay');
  clearBrowserHistoryGuard('work', 'work');
});

it('restores before resolving a draft save, then resumes the original traversal with no extra entries', async () => {
  const length = begin();
  let resumed: (() => void) | undefined;
  let allow = false;
  const restored = vi.fn((resume: () => void) => {
    expect(path()).toBe('/products/draft');
    resumed = resume;
  });
  const reset = vi.fn();
  window.addEventListener('popstate', reset);
  try {
    publishBrowserHistoryGuard('work', {
      id: 'work',
      intercept: () => (allow ? null : { onRestored: restored }),
    });
    window.history.back();
    await vi.waitFor(() => expect(restored).toHaveBeenCalledOnce());
    expect(reset).not.toHaveBeenCalled();
    expect(window.history.length).toBe(length);

    // Refusal leaves the original browser entry and no attempted replay.
    window.history.back();
    await vi.waitFor(() => expect(restored).toHaveBeenCalledTimes(2));
    expect(reset).not.toHaveBeenCalled();

    allow = true;
    resumed?.();
    await vi.waitFor(() => expect(path()).toBe('/cabinet'));
    expect(reset).toHaveBeenCalledOnce();
    window.history.forward();
    await vi.waitFor(() => expect(path()).toBe('/products/draft'));
    expect(window.history.length).toBe(length);
  } finally {
    window.removeEventListener('popstate', reset);
  }
});

it.each(['after', 'during'] as const)(
  'resumes the original saved Back when another busy Back is restored (%s restoration)',
  async (finish) => {
    const length = begin();
    let pendingResume: (() => void) | undefined;
    let busy = false;
    let allow = false;
    const firstRestored = vi.fn((resume: () => void) => {
      pendingResume = resume;
      busy = true;
    });
    const blockedRestored = vi.fn();
    const reset = vi.fn();
    const saved = () => {
      allow = true;
      busy = false;
      pendingResume?.();
    };
    window.addEventListener('popstate', reset);
    try {
      publishBrowserHistoryGuard('work', {
        id: 'work',
        intercept: () =>
          allow
            ? null
            : busy
              ? {
                  preservePendingResume: true,
                  onRestoring: finish === 'during' ? saved : undefined,
                  onRestored: blockedRestored,
                }
              : { onRestored: firstRestored },
      });
      window.history.back();
      await vi.waitFor(() => expect(firstRestored).toHaveBeenCalledOnce());
      expect(path()).toBe('/products/draft');
      window.history.back();
      await vi.waitFor(() => expect(blockedRestored).toHaveBeenCalledOnce());
      if (finish === 'after') {
        expect(path()).toBe('/products/draft');
        expect(reset).not.toHaveBeenCalled();
        saved();
      }
      await vi.waitFor(() => expect(reset).toHaveBeenCalledOnce());
      expect(path()).toBe('/cabinet');
      window.history.forward();
      await vi.waitFor(() => expect(path()).toBe('/products/draft'));
      expect(window.history.length).toBe(length);
    } finally {
      window.removeEventListener('popstate', reset);
    }
  },
);

it('retires old replay intent on newer traversal, preserving same-entry draft updates', async () => {
  window.history.replaceState({ id: 'cabinet' }, '', '/cabinet');
  window.history.pushState({ id: 'profile' }, '', '/profile');
  window.history.pushState({ id: 'draft' }, '', '/products/new');
  const resumptions: Array<() => void> = [];
  let allow = false;
  publishBrowserHistoryGuard('work', {
    id: 'work',
    intercept: () =>
      allow ? null : { onRestored: (resume) => resumptions.push(resume) },
  });
  const go = vi.spyOn(window.history, 'go');
  try {
    window.history.back();
    await vi.waitFor(() => expect(resumptions).toHaveLength(1));
    window.history.go(-2);
    await vi.waitFor(() => expect(resumptions).toHaveLength(2));
    // Saving a previously-unsaved draft may attach its ID without changing
    // this history entry; that must not revoke the latest replay.
    window.history.replaceState(
      { id: 'draft' },
      '',
      '/products/new?draftId=existing',
    );
    go.mockClear();
    allow = true;
    resumptions[0]();
    expect(go).not.toHaveBeenCalled();
    resumptions[1]();
    resumptions[1]();
    expect(go).toHaveBeenCalledExactlyOnceWith(-2);
    await vi.waitFor(() => expect(path()).toBe('/cabinet'));
  } finally {
    go.mockRestore();
  }
});

it('gives the focused auth overlay authority rather than acting on the underlying draft', async () => {
  begin();
  const work = vi.fn(() => ({}));
  const auth = vi.fn(() => null);
  publishBrowserHistoryGuard('work', { id: 'work', intercept: work });
  publishBrowserHistoryGuard('auth', { id: 'overlay', intercept: auth });
  window.history.back();
  await vi.waitFor(() => expect(auth).toHaveBeenCalledOnce());
  expect(work).not.toHaveBeenCalled();
  expect(path()).toBe('/cabinet');
});

it('cannot replay a preserved work traversal after the auth overlay supersedes it', async () => {
  begin();
  let resumeWork: (() => void) | undefined;
  let allowWork = false;
  const workRestored = vi.fn((resume: () => void) => {
    resumeWork = resume;
  });
  const blockedRestored = vi.fn();
  const authRestored = vi.fn();
  publishBrowserHistoryGuard('work', {
    id: 'work',
    intercept: () =>
      allowWork
        ? null
        : resumeWork
          ? { preservePendingResume: true, onRestored: blockedRestored }
          : { onRestored: workRestored },
  });
  window.history.back();
  await vi.waitFor(() => expect(workRestored).toHaveBeenCalledOnce());
  window.history.back();
  await vi.waitFor(() => expect(blockedRestored).toHaveBeenCalledOnce());
  publishBrowserHistoryGuard('auth', {
    id: 'overlay',
    intercept: () => ({ onRestored: authRestored }),
  });
  window.history.back();
  await vi.waitFor(() => expect(authRestored).toHaveBeenCalledOnce());
  clearBrowserHistoryGuard('auth', 'overlay');
  allowWork = true;
  const go = vi.spyOn(window.history, 'go');
  try {
    resumeWork?.();
    expect(go).not.toHaveBeenCalled();
    expect(path()).toBe('/products/draft');
  } finally {
    go.mockRestore();
  }
});

it('does not treat a native window alias as a browser with History and DOM events', () => {
  vi.stubGlobal('window', {});
  try {
    expect(hasBrowserHistory()).toBe(false);
    expect(() => ensureBrowserHistoryGuard()).not.toThrow();
  } finally {
    vi.unstubAllGlobals();
  }
});
