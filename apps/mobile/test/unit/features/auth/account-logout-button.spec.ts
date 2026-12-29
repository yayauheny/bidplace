/**
 * @vitest-environment jsdom
 */
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ApiClientError } from '@bidplace/api-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { flush } from '../../../support/dom';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const harness = vi.hoisted(() => ({
  isAuthenticated: true,
  pathname: '/cabinet',
  logout: vi.fn<() => Promise<void>>(),
  replace: vi.fn(),
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
  View: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
}));

vi.mock('../../../../src/components/ui', () => ({
  SecondaryButton: ({
    label,
    onPress,
    disabled,
  }: {
    label: string;
    onPress: () => void;
    disabled?: boolean;
  }) =>
    createElement(
      'button',
      {
        type: 'button',
        disabled: Boolean(disabled),
        onClick: () => {
          if (!disabled) onPress();
        },
      },
      label,
    ),
}));

vi.mock('../../../../src/providers/auth-provider', () => ({
  useAuth: () => ({
    isAuthenticated: harness.isAuthenticated,
    // AuthProvider calls the navigation callback immediately before retirement,
    // not after its session update has unmounted the initiating screen.
    logout: async (beforeRetirement: () => void) => {
      try {
        await harness.logout();
      } catch (error) {
        if (
          !(
            typeof error === 'object' &&
            error !== null &&
            'name' in error &&
            error.name === 'AbortError'
          )
        )
          beforeRetirement();
        throw error;
      }
      beforeRetirement();
    },
    user: harness.isAuthenticated ? { email: 'author@example.com' } : null,
  }),
}));

vi.mock('expo-router', () => ({
  useRouter: () => ({ replace: harness.replace }),
  usePathname: () => harness.pathname,
}));

import { AccountLogoutButton } from '../../../../src/features/auth/AccountLogoutButton';

function mount(node: ReactNode) {
  const container = document.createElement('div');
  document.body.append(container);
  const root: Root = createRoot(container);
  act(() => {
    root.render(node);
  });
  return {
    container,
    rerender(node: ReactNode) {
      act(() => {
        root.render(node);
      });
    },
    unmount() {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

function click(container: ParentNode, label: string) {
  const target = [...container.querySelectorAll('button')].find(
    (button) => button.textContent === label,
  );
  if (!target) throw new Error(`Missing button ${label}`);
  act(() => {
    target.click();
  });
}

afterEach(() => {
  document.body.replaceChildren();
  harness.isAuthenticated = true;
  harness.pathname = '/cabinet';
  harness.logout.mockReset();
  harness.replace.mockReset();
  vi.restoreAllMocks();
});

describe('AccountLogoutButton', () => {
  it('renders nothing for a guest', () => {
    harness.isAuthenticated = false;
    const view = mount(createElement(AccountLogoutButton));
    expect(view.container.querySelector('button')).toBeNull();
    view.unmount();
  });

  it('calls logout once and replaces home after success', async () => {
    harness.logout.mockResolvedValue(undefined);
    const view = mount(createElement(AccountLogoutButton));
    click(view.container, 'Выйти');
    await flush();
    expect(harness.logout).toHaveBeenCalledTimes(1);
    expect(harness.replace).toHaveBeenCalledWith('/');
    view.unmount();
  });

  it('ignores a second press while logout is pending', async () => {
    let finish: () => void = () => undefined;
    harness.logout.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const view = mount(createElement(AccountLogoutButton));
    click(view.container, 'Выйти');
    click(view.container, 'Выйти');
    expect(harness.logout).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish();
    });
    await flush();
    expect(harness.logout).toHaveBeenCalledTimes(1);
    expect(harness.replace).toHaveBeenCalledTimes(1);
    expect(harness.replace).toHaveBeenCalledWith('/');
    view.unmount();
  });

  it('replaces home after a rejected server logout without an unhandled rejection', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    harness.logout.mockRejectedValue(
      new ApiClientError('offline', { kind: 'network', status: 0 }),
    );
    const view = mount(createElement(AccountLogoutButton));
    click(view.container, 'Выйти');
    await flush();
    await flush();
    expect(harness.logout).toHaveBeenCalledTimes(1);
    expect(harness.replace).toHaveBeenCalledWith('/');
    expect(info).toHaveBeenCalledWith(
      '[infrastructure-error]',
      expect.objectContaining({ surface: 'account-logout', kind: 'network' }),
    );
    expect(unhandled).toEqual([]);
    process.off('unhandledRejection', onUnhandled);
    view.unmount();
  });

  it('releases the account button after an aborted logout and allows the current one', async () => {
    harness.logout
      .mockRejectedValueOnce(
        new DOMException('The operation was aborted', 'AbortError'),
      )
      .mockResolvedValueOnce(undefined);
    const view = mount(createElement(AccountLogoutButton));
    click(view.container, 'Выйти');
    click(view.container, 'Выйти');
    await flush();
    expect(harness.logout).toHaveBeenCalledTimes(1);
    expect(harness.replace).not.toHaveBeenCalled();
    const button = view.container.querySelector('button');
    expect(button).not.toBeNull();
    expect(button?.hasAttribute('disabled')).toBe(false);
    click(view.container, 'Выйти');
    await flush();
    expect(harness.logout).toHaveBeenCalledTimes(2);
    expect(harness.replace).toHaveBeenCalledTimes(1);
    expect(harness.replace).toHaveBeenCalledWith('/');
    view.unmount();
  });

  it('does not leave home after the account screen route changes', async () => {
    let finish: () => void = () => undefined;
    harness.logout.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const view = mount(createElement(AccountLogoutButton));
    click(view.container, 'Выйти');
    harness.pathname = '/works/example';
    view.rerender(createElement(AccountLogoutButton));
    await act(async () => {
      finish();
    });
    await flush();
    expect(harness.replace).not.toHaveBeenCalled();
    view.unmount();
  });

  it('does not leave home after the account screen unmounts', async () => {
    let finish: () => void = () => undefined;
    harness.logout.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const errors = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const view = mount(createElement(AccountLogoutButton));
    click(view.container, 'Выйти');
    view.unmount();
    await act(async () => {
      finish();
    });
    await flush();
    expect(harness.replace).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });
});
